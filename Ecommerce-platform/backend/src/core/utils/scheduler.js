import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import cron from "node-cron";
import orderService from "../../modules/order/order.service.js";
import {
  syncPendingGhnShipments,
  retryFailedWebhooks,
} from "../../modules/shipment/shipment.controller.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_STATE_PATH = path.resolve(__dirname, "../../../data/cron_scheduler_state.json");

const VALID_RECORD_STATUSES = new Set(["all", "failed_only", "success_only"]);
const VALID_RETENTION_SCOPES = new Set(["global", "per_job"]);

const DEFAULT_HISTORY_CONFIG = {
  maxHistory: 20,
  recordStatuses: "all", // 'all' | 'failed_only' | 'success_only'
  retentionScope: "global", // 'global' | 'per_job'
};

function summarizeResult(jobId, result) {
  if (result == null) return "Hoàn tất tác vụ.";
  if (typeof result === "string") return result;

  if (jobId === "co_purchase_sync") {
    const src = result.sourceCount ?? result.syncResult?.sourceCount ?? 0;
    const pairs = result.pairCount ?? result.syncResult?.pairCount ?? 0;
    return `Đã đồng bộ ${src} sản phẩm gốc, ${pairs} cặp mua kèm.`;
  }

  if (jobId === "gnn_graph_sync") {
    const m = result.metrics || result;
    const users = m.numUsers ?? result.userCount ?? 0;
    const items = m.numItems ?? result.itemCount ?? 0;
    const edges = m.numEdges ?? result.edgeCount ?? 0;
    const clusters = m.fraudClusterCount ?? result.fraudClusters?.length ?? 0;
    return `Đã đồng bộ GNN: ${users} user, ${items} sản phẩm, ${edges} cạnh, ${clusters} cụm nghi vấn.`;
  }

  if (jobId === "auto_complete_orders") {
    const completed = result.completedCount ?? result.updatedCount ?? result.count;
    if (typeof completed === "number") {
      return `Đã kiểm tra đơn giao xong (${completed} đơn tự động hoàn tất).`;
    }
    return "Đã kiểm tra và cập nhật trạng thái đơn hàng đã giao.";
  }

  try {
    const compact = JSON.stringify(result);
    return compact.length > 180 ? `${compact.slice(0, 177)}...` : compact;
  } catch {
    return "Hoàn tất tác vụ.";
  }
}

export class CronSchedulerManager {
  constructor(options = {}) {
    this.stateFilePath = options.stateFilePath ?? DEFAULT_STATE_PATH;
    this.persist = options.persist !== false;
    this.timezone = options.timezone || "Asia/Ho_Chi_Minh";
    this.started = false;

    this.historyConfig = { ...DEFAULT_HISTORY_CONFIG };
    this.history = [];
    this.tasks = new Map();
    this.runningJobs = new Set();

    const defaultDefinitions = options.jobDefinitions || [
      {
        id: "auto_complete_orders",
        name: "Tự động hoàn tất đơn đã giao",
        description:
          "Kiểm tra các đơn hàng ở trạng thái đã giao quá hạn khiếu nại để chuyển sang hoàn tất và ghi nhận doanh thu.",
        category: "operations",
        cronExpression: "*/5 * * * *",
        enabled: true,
        handler: async () => {
          const res = await orderService.autoCompleteDeliveredOrders();
          await syncPendingGhnShipments().catch((err) => {
            console.error("Periodic shipment sync failed:", err.message);
          });
          await retryFailedWebhooks().catch((err) => {
            console.error("Webhook retry job failed:", err.message);
          });
          return res;
        },
      },
    ];

    this.jobs = new Map();
    for (const def of defaultDefinitions) {
      this.jobs.set(def.id, {
        id: def.id,
        name: def.name,
        description: def.description,
        category: def.category || "general",
        cronExpression: def.cronExpression,
        defaultCronExpression: def.cronExpression,
        enabled: def.enabled !== false,
        handler: def.handler,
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
          if (typeof saved.cronExpression === "string" && cron.validate(saved.cronExpression)) {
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
      console.warn(`⚠️ [CRON SCHEDULER] Không thể nạp trạng thái cron từ đĩa: ${err.message}`);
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
      console.warn(`⚠️ [CRON SCHEDULER] Không thể lưu trạng thái cron ra đĩa: ${err.message}`);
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
    if (this.historyConfig.recordStatuses === "failed_only") {
      return entry.status === "failed";
    }
    if (this.historyConfig.recordStatuses === "success_only") {
      return entry.status === "success";
    }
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

  scheduleJob(jobId) {
    this.unscheduleJob(jobId);
    const job = this.jobs.get(jobId);
    if (!job || !job.enabled) return;

    const task = cron.schedule(
      job.cronExpression,
      () => {
        this.runJob(jobId, { trigger: "auto", triggeredBy: "system-cron" }).catch((err) => {
          console.error(`❌ [CRON] Job ${jobId} failed:`, err.message);
        });
      },
      { timezone: this.timezone }
    );

    this.tasks.set(jobId, task);
  }

  unscheduleJob(jobId) {
    const existing = this.tasks.get(jobId);
    if (existing) {
      try {
        existing.stop();
        existing.destroy?.();
      } catch {
        // ignore stop errors
      }
      this.tasks.delete(jobId);
    }
  }

  startAll() {
    if (this.started) return;
    this.started = true;
    console.log("⏰ [CRON SCHEDULER] Starting managed background cron jobs...");
    for (const [jobId, job] of this.jobs.entries()) {
      if (job.enabled) {
        this.scheduleJob(jobId);
      }
    }
  }

  stopAll() {
    for (const jobId of Array.from(this.tasks.keys())) {
      this.unscheduleJob(jobId);
    }
    this.started = false;
  }

  updateJobConfig(jobId, { enabled, cronExpression } = {}) {
    const job = this.jobs.get(jobId);
    if (!job) {
      const err = new Error(`Không tìm thấy tác vụ cron: ${jobId}`);
      err.statusCode = 404;
      throw err;
    }

    if (cronExpression !== undefined) {
      const trimmed = String(cronExpression).trim();
      if (!trimmed || !cron.validate(trimmed)) {
        const err = new Error(
          `Biểu thức cron không hợp lệ: "${cronExpression}". Ví dụ hợp lệ: "*/5 * * * *" hoặc "0 2 * * *".`
        );
        err.statusCode = 400;
        throw err;
      }
      job.cronExpression = trimmed;
    }

    if (typeof enabled === "boolean") {
      job.enabled = enabled;
    }

    if (this.started) {
      if (job.enabled) {
        this.scheduleJob(jobId);
      } else {
        this.unscheduleJob(jobId);
      }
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

  async runJob(jobId, { trigger = "manual", triggeredBy = "admin" } = {}) {
    const job = this.jobs.get(jobId);
    if (!job) {
      const err = new Error(`Không tìm thấy tác vụ cron: ${jobId}`);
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
    const runId = `${jobId}_${startMs}_${Math.random().toString(36).slice(2, 7)}`;

    job.lastStatus = "running";
    job.lastTrigger = trigger;
    job.lastRunAt = startedAt.toISOString();

    let status = "success";
    let summary = null;
    let errorMessage = null;

    try {
      const result = await job.handler();
      summary = summarizeResult(jobId, result);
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
      isScheduled: this.tasks.has(job.id),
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
    if (jobId) {
      filteredHistory = filteredHistory.filter((h) => h.jobId === jobId);
    }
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

const cronSchedulerManager = new CronSchedulerManager();

export const startCronJobs = () => {
  cronSchedulerManager.startAll();
};

export default cronSchedulerManager;
