import crypto from "node:crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import axios from "axios";
import vectorSearchEngine from "../search/vectorSearch.service.js";
import gnnService from "../gnn/gnn.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_STATE_PATH = path.resolve(__dirname, "../../../vector-data/analytics_cron_state.json");

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const VALID_RECORD_STATUSES = new Set(["all", "failed_only", "success_only"]);
const VALID_RETENTION_SCOPES = new Set(["global", "per_job"]);

const DEFAULT_HISTORY_CONFIG = {
  maxHistory: 20,
  recordStatuses: "all",
  retentionScope: "global",
};

const getMainBackendUrl = () =>
  (process.env.MAIN_BACKEND_URL || "http://localhost:8080").replace(/\/+$/, "");

const getInternalSyncKey = () =>
  process.env.INTERNAL_ANALYTICS_KEY || "meemart-internal-sync-dev";

/**
 * Phân tích 1 trường trong biểu thức cron 5 trường (hỗ trợ *, *\/n, a, a-b, a-b/n, danh sách phẩy).
 */
function parseCronField(field, min, max, { normalizeDow = false } = {}) {
  const trimmed = String(field || "").trim();
  if (!trimmed) return null;

  const values = new Set();
  const segments = trimmed.split(",");

  for (const seg of segments) {
    if (!seg) return null;
    const stepParts = seg.split("/");
    if (stepParts.length > 2) return null;

    const rangePart = stepParts[0];
    const step = stepParts.length === 2 ? Number(stepParts[1]) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start;
    let end;
    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2) return null;
      start = Number(bounds[0]);
      end = Number(bounds[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) return null;
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single)) return null;
      start = single;
      end = stepParts.length === 2 ? max : single;
    }

    const upperBound = normalizeDow ? 7 : max;
    if (start < min || end > upperBound) return null;

    for (let v = start; v <= end; v += step) {
      values.add(normalizeDow ? v % 7 : v);
    }
  }

  return values.size > 0 ? values : null;
}

export function parseCronExpression(expr) {
  const parts = String(expr || "").trim().split(/\s+/);
  if (parts.length !== 5) return null;

  const minutes = parseCronField(parts[0], 0, 59);
  const hours = parseCronField(parts[1], 0, 23);
  const daysOfMonth = parseCronField(parts[2], 1, 31);
  const months = parseCronField(parts[3], 1, 12);
  const daysOfWeek = parseCronField(parts[4], 0, 6, { normalizeDow: true });

  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeek) return null;
  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function validateCronExpression(expr) {
  return Boolean(parseCronExpression(expr));
}

export function matchesCronDate(expr, date = new Date()) {
  const parsed = parseCronExpression(expr);
  if (!parsed) return false;

  // Chuyển sang UTC+7 (Asia/Ho_Chi_Minh)
  const vn = new Date(date.getTime() + VN_OFFSET_MS);
  const minute = vn.getUTCMinutes();
  const hour = vn.getUTCHours();
  const dom = vn.getUTCDate();
  const month = vn.getUTCMonth() + 1;
  const dow = vn.getUTCDay();

  return (
    parsed.minutes.has(minute) &&
    parsed.hours.has(hour) &&
    parsed.daysOfMonth.has(dom) &&
    parsed.months.has(month) &&
    parsed.daysOfWeek.has(dow)
  );
}

async function fetchChangeFingerprint(sinceIso = null, authHeader = null) {
  const headers = { "x-internal-key": getInternalSyncKey() };
  if (authHeader) headers.Authorization = authHeader;
  const params = sinceIso ? { since: sinceIso } : {};

  try {
    const response = await axios.get(`${getMainBackendUrl()}/analytics/export/change-fingerprint`, {
      params,
      headers,
      timeout: 8000,
    });
    return response.data?.data || null;
  } catch (err) {
    const reason = err.response?.data?.message || err.message || "Lỗi kết nối";
    throw new Error(
      `Không thể kiểm tra thay đổi dữ liệu từ Ecommerce Backend (${reason}) — giữ nguyên snapshot hiện có`
    );
  }
}

async function checkCoPurchaseChange({ since, authHeader }) {
  const fp = await fetchChangeFingerprint(since, authHeader);
  const newOrders = Number(fp?.coPurchase?.newOrdersCount || 0);
  return {
    deltaCount: newOrders,
    nextWatermark: fp?.coPurchase?.latestOrderAt || fp?.checkedAt || new Date().toISOString(),
    detail: `${newOrders} đơn hàng mới`,
  };
}

async function checkGnnChange({ since, authHeader }) {
  const fp = await fetchChangeFingerprint(since, authHeader);
  const newInteractions = Number(fp?.gnn?.totalNewInteractions || 0);
  const newUsers = Number(fp?.gnn?.newUsersCount || 0);
  const deltaCount = newInteractions + newUsers;
  return {
    deltaCount,
    nextWatermark: fp?.gnn?.latestActivityAt || fp?.checkedAt || new Date().toISOString(),
    detail: `${newInteractions} tương tác mới, ${newUsers} tài khoản mới`,
  };
}

async function pullCoPurchaseAndSync(authHeader = null) {
  const headers = { "x-internal-key": getInternalSyncKey() };
  if (authHeader) headers.Authorization = authHeader;

  let response;
  try {
    response = await axios.get(`${getMainBackendUrl()}/analytics/export/co-purchase-matrix`, {
      params: { lookbackDays: 90 },
      headers,
      timeout: 15000,
    });
  } catch (err) {
    const reason = err.response?.data?.message || err.message || "Lỗi kết nối";
    throw new Error(
      `Không thể kéo dữ liệu mua kèm từ Ecommerce Backend (${reason}) — giữ nguyên snapshot hiện có`
    );
  }

  const payload = response.data?.data || {};
  const matrix = payload.matrix || {};
  if (!vectorSearchEngine.ready) {
    vectorSearchEngine.init();
  }
  const syncRes = vectorSearchEngine.syncCoPurchaseMatrix(matrix, { persist: true });
  return {
    summary: `Đã đồng bộ ${syncRes.sourceCount} sản phẩm gốc, ${syncRes.pairCount} cặp mua kèm (từ ${payload.orderItemsProcessed || 0} dòng đơn).`,
    ...syncRes,
  };
}

async function pullGnnEdgesAndTrain(authHeader = null) {
  const headers = { "x-internal-key": getInternalSyncKey() };
  if (authHeader) headers.Authorization = authHeader;

  let response;
  try {
    response = await axios.get(`${getMainBackendUrl()}/analytics/export/gnn-edges`, {
      params: { lookbackDays: 90 },
      headers,
      timeout: 20000,
    });
  } catch (err) {
    const reason = err.response?.data?.message || err.message || "Lỗi kết nối";
    throw new Error(
      `Không thể kéo dữ liệu đồ thị từ Ecommerce Backend (${reason}) — giữ nguyên snapshot GNN hiện có`
    );
  }

  const payload = response.data?.data || {};
  const edges = payload.edges || [];
  if (edges.length === 0) {
    return {
      summary: "Không có cạnh tương tác mới trong 90 ngày gần nhất — giữ nguyên mô hình hiện tại.",
      edgeCount: 0,
    };
  }

  if (!vectorSearchEngine.ready) {
    vectorSearchEngine.init();
  }

  const result = gnnService.trainLightGcnInMemory(edges, {
    layers: 2,
    embedDim: 64,
    persist: true,
    source: "analytics_pull_cron",
    getItemBaseVector: (pid) => {
      const idx = vectorSearchEngine.getRowIndex(pid);
      if (idx < 0 || !vectorSearchEngine.vectors) return null;
      const offset = idx * vectorSearchEngine.vectorDim;
      return vectorSearchEngine.vectors.subarray(offset, offset + vectorSearchEngine.vectorDim);
    },
  });

  const m = result.metrics || {};
  return {
    summary: `Đã huấn luyện GNN: ${m.numUsers || 0} user, ${m.numItems || 0} sản phẩm, ${m.numEdges || edges.length} cạnh, ${m.fraudClusterCount || 0} cụm nghi vấn.`,
    metrics: m,
    fraudClusters: result.fraudClusters || [],
  };
}

export class AnalyticsSchedulerManager {
  constructor(options = {}) {
    this.stateFilePath = options.stateFilePath ?? DEFAULT_STATE_PATH;
    this.persist = options.persist !== false;
    this.timezone = options.timezone || "Asia/Ho_Chi_Minh";
    this.started = false;
    this.tickTimer = null;
    this.lastTickMinuteKey = null;

    this.historyConfig = { ...DEFAULT_HISTORY_CONFIG };
    this.history = [];
    this.runningJobs = new Set();

    const defaultDefinitions = options.jobDefinitions || [
      {
        id: "co_purchase_sync",
        name: "Cập nhật gợi ý sản phẩm mua kèm",
        description:
          "Tổng hợp dữ liệu đơn hàng 90 ngày gần nhất để làm mới danh sách sản phẩm thường được mua cùng nhau.",
        category: "recommendation",
        cronExpression: "0 2 * * *",
        enabled: true,
        skipIfNoChange: true,
        minNewEvents: 1,
        changeChecker: checkCoPurchaseChange,
        handler: ({ authHeader }) => pullCoPurchaseAndSync(authHeader),
      },
      {
        id: "gnn_graph_sync",
        name: "Cập nhật mô hình gợi ý & Rà soát gian lận",
        description:
          "Tổng hợp hành vi tương tác 90 ngày gần nhất để cập nhật gợi ý cá nhân hóa và phát hiện cụm tài khoản bất thường.",
        category: "ai_graph",
        cronExpression: "30 2 * * *",
        enabled: true,
        skipIfNoChange: true,
        minNewEvents: 1,
        changeChecker: checkGnnChange,
        handler: ({ authHeader }) => pullGnnEdgesAndTrain(authHeader),
      },
    ];

    this.jobs = new Map();
    for (const def of defaultDefinitions) {
      this.jobs.set(def.id, {
        id: def.id,
        name: def.name,
        description: def.description,
        category: def.category || "analytics",
        cronExpression: def.cronExpression,
        defaultCronExpression: def.cronExpression,
        enabled: def.enabled !== false,
        skipIfNoChange: def.skipIfNoChange !== false,
        minNewEvents: Math.max(1, Number(def.minNewEvents) || 1),
        changeChecker: def.changeChecker || null,
        handler: def.handler,
        lastSyncedAt: null,
        lastRunAt: null,
        lastStatus: "idle",
        lastDurationMs: null,
        lastTrigger: null,
        lastSummary: null,
        lastError: null,
      });
    }

    if (this.persist) {
      this.loadState();
    }
  }

  loadState() {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.stateFilePath, "utf-8"));

      if (raw.historyConfig && typeof raw.historyConfig === "object") {
        this.historyConfig = this.normalizeHistoryConfig(raw.historyConfig);
      }

      if (raw.jobs && typeof raw.jobs === "object") {
        for (const [jobId, saved] of Object.entries(raw.jobs)) {
          const job = this.jobs.get(jobId);
          if (!job || !saved) continue;
          if (typeof saved.enabled === "boolean") job.enabled = saved.enabled;
          if (typeof saved.skipIfNoChange === "boolean") job.skipIfNoChange = saved.skipIfNoChange;
          if (typeof saved.minNewEvents === "number" && saved.minNewEvents >= 1) {
            job.minNewEvents = Math.min(10000, Math.round(saved.minNewEvents));
          }
          if (saved.lastSyncedAt) job.lastSyncedAt = saved.lastSyncedAt;
          if (typeof saved.cronExpression === "string" && validateCronExpression(saved.cronExpression)) {
            job.cronExpression = saved.cronExpression;
          }
          if (saved.lastRunAt) job.lastRunAt = saved.lastRunAt;
          if (saved.lastStatus && saved.lastStatus !== "running") job.lastStatus = saved.lastStatus;
          if (typeof saved.lastDurationMs === "number") job.lastDurationMs = saved.lastDurationMs;
          if (saved.lastTrigger) job.lastTrigger = saved.lastTrigger;
          if (saved.lastSummary) job.lastSummary = saved.lastSummary;
          if (saved.lastError) job.lastError = saved.lastError;
        }
      }

      if (Array.isArray(raw.history)) {
        this.history = raw.history.filter((entry) => entry && entry.id && entry.jobId);
        this.pruneHistory();
      }
    } catch (err) {
      console.warn(`⚠️ [ANALYTICS SCHEDULER] Không thể nạp trạng thái từ đĩa: ${err.message}`);
    }
  }

  saveState() {
    if (!this.persist) return;
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

      const jobsPayload = {};
      for (const [id, job] of this.jobs.entries()) {
        jobsPayload[id] = {
          enabled: job.enabled,
          cronExpression: job.cronExpression,
          skipIfNoChange: job.skipIfNoChange,
          minNewEvents: job.minNewEvents,
          lastSyncedAt: job.lastSyncedAt,
          lastRunAt: job.lastRunAt,
          lastStatus: job.lastStatus === "running" ? "idle" : job.lastStatus,
          lastDurationMs: job.lastDurationMs,
          lastTrigger: job.lastTrigger,
          lastSummary: job.lastSummary,
          lastError: job.lastError,
        };
      }

      fs.writeFileSync(
        this.stateFilePath,
        JSON.stringify(
          {
            updatedAt: new Date().toISOString(),
            historyConfig: this.historyConfig,
            jobs: jobsPayload,
            history: this.history,
          },
          null,
          2
        ),
        "utf-8"
      );
    } catch (err) {
      console.warn(`⚠️ [ANALYTICS SCHEDULER] Không thể lưu trạng thái ra đĩa: ${err.message}`);
    }
  }

  normalizeHistoryConfig(input = {}) {
    const rawMax = Number(input.maxHistory);
    const maxHistory = Number.isFinite(rawMax)
      ? Math.min(200, Math.max(1, Math.round(rawMax)))
      : this.historyConfig.maxHistory;

    const recordStatuses = VALID_RECORD_STATUSES.has(input.recordStatuses)
      ? input.recordStatuses
      : this.historyConfig.recordStatuses;

    const retentionScope = VALID_RETENTION_SCOPES.has(input.retentionScope)
      ? input.retentionScope
      : this.historyConfig.retentionScope;

    return { maxHistory, recordStatuses, retentionScope };
  }

  shouldKeepEntryByStatus(entry) {
    if (this.historyConfig.recordStatuses === "failed_only") return entry.status === "failed";
    if (this.historyConfig.recordStatuses === "success_only") return entry.status === "success";
    return true;
  }

  pruneHistory() {
    const filtered = this.history.filter((entry) => this.shouldKeepEntryByStatus(entry));
    const maxN = this.historyConfig.maxHistory;

    if (this.historyConfig.retentionScope === "per_job") {
      const counts = new Map();
      const kept = [];
      for (const entry of filtered) {
        const cur = counts.get(entry.jobId) || 0;
        if (cur < maxN) {
          kept.push(entry);
          counts.set(entry.jobId, cur + 1);
        }
      }
      this.history = kept;
    } else {
      this.history = filtered.slice(0, maxN);
    }
  }

  tick(now = new Date()) {
    const minuteKey = Math.floor(now.getTime() / 60000);
    if (minuteKey === this.lastTickMinuteKey) return;
    this.lastTickMinuteKey = minuteKey;

    for (const job of this.jobs.values()) {
      if (!job.enabled || this.runningJobs.has(job.id)) continue;
      if (matchesCronDate(job.cronExpression, now)) {
        this.runJob(job.id, { trigger: "auto", triggeredBy: "analytics-cron" }).catch((err) => {
          console.error(`❌ [ANALYTICS CRON] Job ${job.id} error:`, err.message);
        });
      }
    }
  }

  startAll() {
    if (this.started) return;
    this.started = true;
    console.log("⏰ [ANALYTICS SCHEDULER] Đang chạy bộ lập lịch độc lập trên :8088 (UTC+7)...");
    this.tickTimer = setInterval(() => this.tick(new Date()), 15000);
    this.tickTimer.unref?.();
  }

  stopAll() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.started = false;
  }

  updateJobConfig(jobId, { enabled, cronExpression, skipIfNoChange, minNewEvents } = {}) {
    const job = this.jobs.get(jobId);
    if (!job) {
      const err = new Error(`Không tìm thấy tác vụ: ${jobId}`);
      err.statusCode = 404;
      throw err;
    }

    if (cronExpression !== undefined) {
      const trimmed = String(cronExpression).trim();
      if (!trimmed || !validateCronExpression(trimmed)) {
        const err = new Error(
          `Biểu thức cron không hợp lệ: "${cronExpression}". Ví dụ hợp lệ: "0 2 * * *" hoặc "30 2 * * 1,3,5".`
        );
        err.statusCode = 400;
        throw err;
      }
      job.cronExpression = trimmed;
    }

    if (typeof enabled === "boolean") {
      job.enabled = enabled;
    }

    if (typeof skipIfNoChange === "boolean") {
      job.skipIfNoChange = skipIfNoChange;
    }

    if (minNewEvents !== undefined) {
      const parsedMin = Number(minNewEvents);
      if (!Number.isFinite(parsedMin) || parsedMin < 1 || parsedMin > 10000) {
        const err = new Error("Ngưỡng thay đổi tối thiểu phải nằm trong khoảng 1 – 10.000.");
        err.statusCode = 400;
        throw err;
      }
      job.minNewEvents = Math.round(parsedMin);
    }

    this.saveState();
    return this.serializeJob(job);
  }

  updateHistoryConfig(nextConfig = {}) {
    this.historyConfig = this.normalizeHistoryConfig(nextConfig);
    this.pruneHistory();
    this.saveState();
    return {
      historyConfig: { ...this.historyConfig },
      remainingHistoryCount: this.history.length,
    };
  }

  clearHistory({ jobId = null, status = null } = {}) {
    const before = this.history.length;
    this.history = this.history.filter((entry) => {
      const matchJob = !jobId || entry.jobId === jobId;
      const matchStatus = !status || entry.status === status;
      return !(matchJob && matchStatus);
    });
    const removed = before - this.history.length;
    this.saveState();
    return { removed, remaining: this.history.length };
  }

  async runJob(jobId, { trigger = "manual", triggeredBy = "admin", authHeader = null, force = false } = {}) {
    const job = this.jobs.get(jobId);
    if (!job) {
      const err = new Error(`Không tìm thấy tác vụ: ${jobId}`);
      err.statusCode = 404;
      throw err;
    }

    if (this.runningJobs.has(jobId)) {
      const err = new Error(`Tác vụ "${job.name}" đang chạy, vui lòng chờ hoàn tất.`);
      err.statusCode = 409;
      throw err;
    }

    this.runningJobs.add(jobId);
    const startedAt = new Date();
    const startMs = Date.now();
    const runId = `${jobId}_${startMs}_${crypto.randomBytes(4).toString("hex")}`;

    job.lastStatus = "running";
    job.lastTrigger = trigger;
    job.lastRunAt = startedAt.toISOString();

    let status = "success";
    let summary = "Hoàn tất tác vụ.";
    let errorMessage = null;
    let nextWatermark = null;

    try {
      // Pre-flight change detection: chỉ chạy tính toán nặng khi có dữ liệu mới đạt ngưỡng
      let shouldSkip = false;
      if (!force && job.skipIfNoChange && job.changeChecker && job.lastSyncedAt) {
        const change = await job.changeChecker({
          since: job.lastSyncedAt,
          authHeader,
        });
        nextWatermark = change?.nextWatermark || null;
        const delta = Number(change?.deltaCount || 0);
        if (delta < job.minNewEvents) {
          shouldSkip = true;
          status = "skipped";
          summary = `Bỏ qua: ghi nhận ${change?.detail || `${delta} thay đổi`} (chưa đạt ngưỡng tối thiểu ${job.minNewEvents}).`;
        }
      } else if (job.changeChecker) {
        // Lấy mốc watermark mới nhất nếu có (bỏ qua nếu không cần thiết cho lần chạy ép)
        try {
          const change = await job.changeChecker({ since: job.lastSyncedAt, authHeader });
          nextWatermark = change?.nextWatermark || null;
        } catch {
          // sẽ để handler chính xử lý lỗi kết nối
        }
      }

      if (!shouldSkip) {
        const result = await job.handler({ trigger, triggeredBy, authHeader });
        if (result?.summary) summary = result.summary;
        job.lastSyncedAt = nextWatermark || new Date().toISOString();
      }
    } catch (err) {
      status = "failed";
      errorMessage = err?.message || "Lỗi không xác định khi thực thi tác vụ";
      summary = `Thất bại: ${errorMessage}`;
    } finally {
      this.runningJobs.delete(jobId);
    }

    const finishedAt = new Date();
    const durationMs = Math.max(1, Date.now() - startMs);

    job.lastStatus = status;
    job.lastDurationMs = durationMs;
    job.lastSummary = summary;
    job.lastError = errorMessage;

    const entry = {
      id: runId,
      jobId: job.id,
      jobName: job.name,
      trigger,
      triggeredBy,
      status,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs,
      summary,
      error: errorMessage,
    };

    this.history.unshift(entry);
    this.pruneHistory();
    this.saveState();

    return {
      run: entry,
      job: this.serializeJob(job),
    };
  }

  serializeJob(job) {
    return {
      id: job.id,
      name: job.name,
      description: job.description,
      category: job.category,
      cronExpression: job.cronExpression,
      defaultCronExpression: job.defaultCronExpression,
      enabled: job.enabled,
      skipIfNoChange: job.skipIfNoChange,
      minNewEvents: job.minNewEvents,
      lastSyncedAt: job.lastSyncedAt,
      isScheduled: this.started && job.enabled,
      isRunning: this.runningJobs.has(job.id),
      lastRunAt: job.lastRunAt,
      lastStatus: this.runningJobs.has(job.id) ? "running" : job.lastStatus,
      lastDurationMs: job.lastDurationMs,
      lastTrigger: job.lastTrigger,
      lastSummary: job.lastSummary,
      lastError: job.lastError,
    };
  }

  getSnapshot({ jobId = null, status = null } = {}) {
    const jobs = Array.from(this.jobs.values()).map((j) => this.serializeJob(j));
    let filteredHistory = this.history;
    if (jobId) filteredHistory = filteredHistory.filter((h) => h.jobId === jobId);
    if (status && status !== "all") {
      filteredHistory = filteredHistory.filter((h) => h.status === status);
    }

    return {
      schedulerActive: this.started,
      timezone: this.timezone,
      jobs,
      historyConfig: { ...this.historyConfig },
      totalHistoryCount: this.history.length,
      history: filteredHistory,
    };
  }
}

const analyticsScheduler = new AnalyticsSchedulerManager();
export default analyticsScheduler;
