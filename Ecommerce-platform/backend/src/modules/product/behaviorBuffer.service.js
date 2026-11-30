import db from "../../database/models/index.js";
import vectorSearchService from "./vectorSearch.service.js";
import { getRedisClient } from "../../core/cache/redis.js";

const VALID_EVENT_TYPES = new Set(["view_item", "click_item", "wishlist", "add_to_cart", "purchase"]);
const DEFAULT_FLUSH_MS = Number(process.env.BEHAVIOR_BUFFER_FLUSH_MS) || 5 * 60 * 1000;
const MAX_RECENT_GLOBAL_EVENTS = 100;

/**
 * Buffer hành vi 5 phút theo phiên (Event-driven RAM Buffer + Redis ZADD tùy chọn + Streaming EMA).
 * - Khi có sự kiện đầu tiên vào buffer rỗng -> đặt timer flush sau 5 phút.
 * - Khi flush: gộp số lượt xem/click ghi batch vào MySQL (1 lần/5 phút thay vì từng request),
 *   đồng thời gửi batch sang analyze-server để cập nhật Streaming EMA V_user.
 * - Khi gọi /products/recommendations: đọc trực tiếp buffer RAM hiện tại để gợi ý cập nhật tức thì.
 */
class BehaviorBufferService {
  constructor(options = {}) {
    this.flushIntervalMs = Number(options.flushIntervalMs) || DEFAULT_FLUSH_MS;
    this.buffers = new Map(); // key -> { userId, sessionId, events: [], viewCounts: Map, clickCounts: Map, timer }
    this.recentGlobalEvents = []; // Ring buffer cho Live Analytics Dashboard
    this.stats = {
      bufferedTotal: 0,
      flushedBatches: 0,
      flushedEvents: 0,
    };
    this.dbAdapter = options.dbAdapter || null;
    this.emaUpdater = options.emaUpdater || null;
  }

  getBufferKey(userId, sessionId) {
    if (userId) return `user:${userId}`;
    return `guest:${sessionId || "anonymous"}`;
  }

  recordEvent({ userId = null, sessionId = null, productId, eventType = "view_item", timestamp = Date.now(), meta = {} }) {
    const pid = Number(productId);
    if (!Number.isFinite(pid) || pid <= 0) return null;

    const normalizedType = VALID_EVENT_TYPES.has(eventType) ? eventType : "view_item";
    const ts = Number(timestamp) > 0 ? Number(timestamp) : Date.now();
    const key = this.getBufferKey(userId, sessionId);

    let bucket = this.buffers.get(key);
    const wasEmpty = !bucket || bucket.events.length === 0;

    if (!bucket) {
      bucket = {
        key,
        userId: userId ? Number(userId) : null,
        sessionId: sessionId || null,
        events: [],
        viewCounts: new Map(),
        clickCounts: new Map(),
        timer: null,
      };
      this.buffers.set(key, bucket);
    }

    const eventRecord = {
      productId: pid,
      eventType: normalizedType,
      timestamp: ts,
      userId: bucket.userId,
      sessionId: bucket.sessionId,
      ...meta,
    };

    bucket.events.push(eventRecord);
    if (bucket.events.length > 50) {
      bucket.events = bucket.events.slice(-50);
    }

    if (normalizedType === "view_item") {
      bucket.viewCounts.set(pid, (bucket.viewCounts.get(pid) || 0) + 1);
    } else if (normalizedType === "click_item") {
      bucket.clickCounts.set(pid, (bucket.clickCounts.get(pid) || 0) + 1);
    }

    this.stats.bufferedTotal++;

    // Lưu vào ring buffer toàn cục cho Analytics Dashboard
    this.recentGlobalEvents.unshift({
      id: `live-${ts}-${pid}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date(ts).toISOString(),
      userId: bucket.userId ? `user_${bucket.userId}` : `guest_${(bucket.sessionId || "anon").slice(0, 8)}`,
      eventType: normalizedType,
      productId: pid,
      productName: meta?.productName || `Product #${pid}`,
      value: Number(meta?.price) || 0,
      device: meta?.device || "Desktop",
      location: meta?.location || "Vietnam",
    });
    if (this.recentGlobalEvents.length > MAX_RECENT_GLOBAL_EVENTS) {
      this.recentGlobalEvents.length = MAX_RECENT_GLOBAL_EVENTS;
    }

    // Lưu Redis Sorted Set (ZADD) nếu Redis đang bật (20 tương tác gần nhất)
    this.pushToRedisSortedSet(bucket.userId, eventRecord).catch(() => {});

    // Event-driven 5-minute trigger: chỉ đặt timer khi buffer vừa chuyển từ rỗng sang có dữ liệu
    if (wasEmpty && !bucket.timer) {
      bucket.timer = setTimeout(() => {
        this.flushBuffer(key).catch((err) => {
          console.warn(`⚠️ [BEHAVIOR BUFFER] Auto-flush failed for ${key}:`, err.message);
        });
      }, this.flushIntervalMs);
      bucket.timer.unref?.();
    }

    return eventRecord;
  }

  recordBatch(events = [], context = {}) {
    if (!Array.isArray(events) || events.length === 0) return [];
    const recorded = [];
    for (const evt of events.slice(0, 50)) {
      const rec = this.recordEvent({
        userId: context.userId ?? evt.userId ?? null,
        sessionId: context.sessionId ?? evt.sessionId ?? null,
        productId: evt.productId ?? evt.product_id,
        eventType: evt.eventType ?? evt.event_type ?? "view_item",
        timestamp: evt.timestamp,
        meta: evt.meta || {},
      });
      if (rec) recorded.push(rec);
    }
    return recorded;
  }

  async pushToRedisSortedSet(userId, eventRecord) {
    if (!userId) return;
    const client = getRedisClient();
    if (!client || !client.isOpen) return;
    const redisKey = `rec:user:${userId}:interactions`;
    const member = JSON.stringify({
      productId: eventRecord.productId,
      eventType: eventRecord.eventType,
      timestamp: eventRecord.timestamp,
    });
    await client.zAdd(redisKey, [{ score: eventRecord.timestamp, value: member }]);
    await client.zRemRangeByRank(redisKey, 0, -21);
    await client.expire(redisKey, 7 * 24 * 3600);
  }

  getBufferedInteractions(userId, sessionId = null) {
    const key = this.getBufferKey(userId, sessionId);
    const bucket = this.buffers.get(key);
    if (!bucket || bucket.events.length === 0) return [];
    return bucket.events.map((e) => ({
      productId: e.productId,
      eventType: e.eventType,
      timestamp: e.timestamp,
    }));
  }

  getViewedOftenProductIds(userId, sessionId = null, minViews = 3) {
    const key = this.getBufferKey(userId, sessionId);
    const bucket = this.buffers.get(key);
    if (!bucket) return [];
    const result = [];
    for (const [pid, count] of bucket.viewCounts.entries()) {
      if (count >= minViews) result.push(pid);
    }
    return result;
  }

  getRecentGlobalEvents(limit = 20) {
    return this.recentGlobalEvents.slice(0, Math.max(1, Number(limit) || 20));
  }

  getStats() {
    let pendingEvents = 0;
    for (const bucket of this.buffers.values()) {
      pendingEvents += bucket.events.length;
    }
    return {
      ...this.stats,
      activeBuckets: this.buffers.size,
      pendingEvents,
    };
  }

  async flushBuffer(key) {
    const bucket = this.buffers.get(key);
    if (!bucket) return { flushed: 0 };

    if (bucket.timer) {
      clearTimeout(bucket.timer);
      bucket.timer = null;
    }

    if (bucket.events.length === 0) {
      this.buffers.delete(key);
      return { flushed: 0 };
    }

    // Snapshot & clear ngay lập tức để sự kiện mới không bị mất trong lúc await DB/HTTP
    const eventsToFlush = bucket.events;
    const viewCounts = new Map(bucket.viewCounts);
    const userId = bucket.userId;
    bucket.events = [];
    bucket.viewCounts.clear();
    bucket.clickCounts.clear();
    this.buffers.delete(key);

    // 1. Batch-update view_count & user_viewed_products vào MySQL
    if (this.dbAdapter) {
      await this.dbAdapter.flush({ userId, viewCounts, events: eventsToFlush });
    } else {
      for (const [productId, count] of viewCounts.entries()) {
        await db.Product.increment("view_count", { by: count, where: { id: productId } }).catch(() => {});
      }

      if (userId) {
        const latestViewedByProduct = new Map();
        for (const evt of eventsToFlush) {
          if (evt.eventType === "view_item" || evt.eventType === "click_item") {
            const prev = latestViewedByProduct.get(evt.productId) || 0;
            if (evt.timestamp >= prev) latestViewedByProduct.set(evt.productId, evt.timestamp);
          }
        }

        for (const [productId, ts] of latestViewedByProduct.entries()) {
          try {
            const [viewed, created] = await db.UserViewedProduct.findOrCreate({
              where: { user_id: userId, product_id: productId },
              defaults: { viewed_at: new Date(ts) },
            });
            if (!created) {
              await viewed.update({ viewed_at: new Date(ts) });
            }
          } catch {
            // ignore non-critical view history failure
          }
        }
      }
    }

    // 2. Gửi batch sang analyze-server cập nhật Streaming EMA V_user
    if (userId) {
      const updater =
        this.emaUpdater ||
        ((uid, evts) => vectorSearchService.updateUserEma(uid, evts));
      await updater(userId, eventsToFlush).catch(() => {});
    }

    this.stats.flushedBatches++;
    this.stats.flushedEvents += eventsToFlush.length;
    return { flushed: eventsToFlush.length, uniqueViewedProducts: viewCounts.size };
  }

  async flushAll() {
    const keys = Array.from(this.buffers.keys());
    let totalFlushed = 0;
    for (const key of keys) {
      const res = await this.flushBuffer(key);
      totalFlushed += res.flushed;
    }
    return { flushedBatches: keys.length, totalFlushed };
  }
}

export { BehaviorBufferService };
const behaviorBufferService = new BehaviorBufferService();
export default behaviorBufferService;
