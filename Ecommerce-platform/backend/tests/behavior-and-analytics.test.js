import test from "node:test";
import assert from "node:assert/strict";
import { BehaviorBufferService } from "../src/modules/product/behaviorBuffer.service.js";
import { buildCoPurchaseMatrixFromOrders } from "../src/modules/product/coPurchase.service.js";
import { computeRfmSegments, computeChurnDiagnostics, getVietnamHour, calcDeltaPct } from "../src/modules/analytics/analytics.service.js";

test("Ưu tiên 1: BehaviorBufferService buffers events in RAM, serves immediately, and flushes batch to DB + EMA", async () => {
  const dbFlushes = [];
  const emaCalls = [];

  const buffer = new BehaviorBufferService({
    flushIntervalMs: 50,
    dbAdapter: {
      async flush(payload) {
        dbFlushes.push(payload);
      },
    },
    emaUpdater: async (userId, events) => {
      emaCalls.push({ userId, count: events.length });
    },
  });

  buffer.recordEvent({ userId: 7, productId: 101, eventType: "view_item", timestamp: 1000 });
  buffer.recordEvent({ userId: 7, productId: 101, eventType: "view_item", timestamp: 2000 });
  buffer.recordEvent({ userId: 7, productId: 101, eventType: "view_item", timestamp: 3000 });
  buffer.recordEvent({ userId: 7, productId: 202, eventType: "click_item", timestamp: 4000 });

  // Immediately readable before 5-min flush
  const live = buffer.getBufferedInteractions(7);
  assert.equal(live.length, 4);
  assert.deepEqual(buffer.getViewedOftenProductIds(7, null, 3), [101]);
  assert.equal(dbFlushes.length, 0);

  // Wait for auto-flush timer
  await new Promise((r) => setTimeout(r, 90));

  assert.equal(dbFlushes.length, 1);
  assert.equal(dbFlushes[0].userId, 7);
  assert.equal(dbFlushes[0].viewCounts.get(101), 3);
  assert.equal(emaCalls.length, 1);
  assert.equal(emaCalls[0].count, 4);
  assert.equal(buffer.getBufferedInteractions(7).length, 0);
});

test("GĐ 3: buildCoPurchaseMatrixFromOrders computes normalized [0,1] scores from same order & 7-day user window", () => {
  const now = Date.now();
  const oneDay = 24 * 60 * 60 * 1000;
  const rows = [
    // Order 1: products 10, 20, 30
    { parentOrderId: 1, userId: 1, productId: 10, createdAt: now - 3 * oneDay },
    { parentOrderId: 1, userId: 1, productId: 20, createdAt: now - 3 * oneDay },
    { parentOrderId: 1, userId: 1, productId: 30, createdAt: now - 3 * oneDay },
    // Order 2: products 10, 20 again -> (10,20) has higher score than (10,30)
    { parentOrderId: 2, userId: 2, productId: 10, createdAt: now - 2 * oneDay },
    { parentOrderId: 2, userId: 2, productId: 20, createdAt: now - 2 * oneDay },
    // Order 3: same user 1 within 7 days buys 40 -> 0.5 weight with 10/20/30
    { parentOrderId: 3, userId: 1, productId: 40, createdAt: now - 1 * oneDay },
    // Order 4: same user 1 but 20 days earlier -> outside 7-day window
    { parentOrderId: 4, userId: 1, productId: 50, createdAt: now - 25 * oneDay },
  ];

  const matrix = buildCoPurchaseMatrixFromOrders(rows, 20);
  assert.equal(matrix[10][20], 1);
  assert.ok(matrix[10][30] > 0 && matrix[10][30] < 1);
  assert.ok(matrix[10][40] > 0 && matrix[10][40] < matrix[10][30]);
  assert.equal(matrix[10][50], undefined);
});

test("Ưu tiên 2: computeRfmSegments (R+F+M + Khách mới chưa mua), VN timezone & period delta", () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const orders = [
    // User 1: Champion (3 orders, most recent 2 days ago, high monetary = 1.2M)
    { user_id: 1, total_amount: 500000, created_at: now - 2 * day },
    { user_id: 1, total_amount: 400000, created_at: now - 5 * day },
    { user_id: 1, total_amount: 300000, created_at: now - 10 * day },
    // User 2: At Risk (45 days ago)
    { user_id: 2, total_amount: 200000, created_at: now - 45 * day },
    // User 3: Hibernating (90 days ago)
    { user_id: 3, total_amount: 150000, created_at: now - 90 * day },
  ];

  // User 10 & 11 viewed/added to cart but never purchased -> Khách mới chưa mua
  const segments = computeRfmSegments(orders, now, [1, 10, 11]);
  const byName = Object.fromEntries(segments.map((s) => [s.segment, s]));
  assert.equal(byName["Khách hàng VIP (Champions)"].count, 1);
  assert.equal(byName["Khách hàng VIP (Champions)"].avgOrderValue, 1200000);
  assert.equal(byName["Khách mới chưa mua"].count, 2);
  assert.equal(byName["Có nguy cơ rời bỏ"].count, 1);
  assert.equal(byName["Ngủ đông (>60 ngày)"].count, 1);

  // UTC 13:00 -> Asia/Ho_Chi_Minh 20:00
  assert.equal(getVietnamHour("2026-11-29T13:00:00.000Z"), 20);
  assert.equal(calcDeltaPct(120, 100), 20);
  assert.equal(calcDeltaPct(80, 100), -20);
});

test("Churn Diagnostics: phân loại rời bỏ website và chẩn đoán đúng 7 nhóm nguyên nhân gốc", () => {
  const now = new Date("2026-12-06T10:00:00.000Z").getTime();
  const day = 24 * 3600 * 1000;
  const diag = computeChurnDiagnostics({
    nowMs: now,
    allOrders: [
      { user_id: 1, payment_status: "PAID", created_at: now - 45 * day, user: { email: "u1@test.com" } },
      { user_id: 2, payment_status: "UNPAID", created_at: now - 40 * day, user: { email: "u2@test.com" } },
    ],
    shopOrders: [
      { status: "CANCELLED", created_at: now - 10 * day, parentOrder: { user_id: 1 } },
      { status: "DELIVERED", created_at: now - 20 * day, delivered_at: now - 12 * day, parentOrder: { user_id: 2 } },
    ],
    returnRequests: [
      { user_id: 1, reason: "Sản phẩm không đúng mô tả", status: "PENDING" },
    ],
    lowReviews: [{ user_id: 1, rating: 1 }],
    cartItems: [
      { user_id: 3, added_at: now - 2 * day, variant: { stock_quantity: 0 } },
    ],
    views: [
      { user_id: 2, viewed_at: now - 3 * day },
      { user_id: 4, viewed_at: now - 2 * day },
      { user_id: 4, viewed_at: now - 1 * day },
      { user_id: 4, viewed_at: now - 1 * day },
    ],
    loginLogs: [
      { email_or_phone: "u1@test.com", attempted_at: now - 50 * day },
      { email_or_phone: "u2@test.com", attempted_at: now - 2 * day },
    ],
  });

  assert.equal(diag.summary.leftWebsiteCount, 1); // u1
  assert.equal(diag.summary.activeButStoppedBuyingCount, 1); // u2
  assert.equal(diag.summary.firstPurchaseDropoffCount, 2); // u3 (cart), u4 (browse >= 3)
  assert.equal(diag.topReturnReasons[0].reason, "Sản phẩm không đúng mô tả");

  const byId = Object.fromEntries(diag.causes.map((c) => [c.id, c]));
  assert.equal(byId.cancelled_orders.affectedUsers, 1);
  assert.equal(byId.return_requests.affectedUsers, 1);
  assert.equal(byId.payment_friction.affectedUsers, 1);
  assert.equal(byId.low_rating.affectedUsers, 1);
  assert.equal(byId.slow_delivery.affectedUsers, 1);
  assert.equal(byId.cart_dropoff.affectedUsers, 1);
  assert.equal(byId.browse_no_buy.affectedUsers, 1);
});
