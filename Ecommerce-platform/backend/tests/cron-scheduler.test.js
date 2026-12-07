import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CronSchedulerManager } from "../src/core/utils/scheduler.js";

function createTestManager(extraOptions = {}) {
  let okCount = 0;
  let failNext = false;

  const manager = new CronSchedulerManager({
    persist: false,
    jobDefinitions: [
      {
        id: "job_alpha",
        name: "Alpha Sync",
        description: "Test job alpha",
        category: "recommendation",
        cronExpression: "0 2 * * *",
        enabled: true,
        handler: async () => {
          okCount += 1;
          if (failNext) {
            failNext = false;
            throw new Error("Simulated alpha failure");
          }
          return { sourceCount: 10, pairCount: okCount * 5 };
        },
      },
      {
        id: "job_beta",
        name: "Beta Graph",
        description: "Test job beta",
        category: "ai_graph",
        cronExpression: "30 2 * * *",
        enabled: false,
        handler: async () => ({ numUsers: 4, numItems: 20, numEdges: 45, fraudClusterCount: 1 }),
      },
    ],
    ...extraOptions,
  });

  return {
    manager,
    triggerFailNext: () => {
      failNext = true;
    },
  };
}

test("CronSchedulerManager: bật/tắt tự động và kiểm tra hợp lệ biểu thức cron", () => {
  const { manager } = createTestManager();

  const updated = manager.updateJobConfig("job_alpha", {
    enabled: false,
    cronExpression: "*/15 * * * *",
  });
  assert.equal(updated.enabled, false);
  assert.equal(updated.cronExpression, "*/15 * * * *");

  assert.throws(
    () => manager.updateJobConfig("job_alpha", { cronExpression: "invalid cron" }),
    (err) => err.statusCode === 400
  );

  assert.throws(
    () => manager.updateJobConfig("unknown_job", { enabled: true }),
    (err) => err.statusCode === 404
  );
});

test("CronSchedulerManager: manual run ghi nhận thành công, thất bại và cắt tỉa theo maxHistory (5 lần)", async () => {
  const { manager, triggerFailNext } = createTestManager();

  for (let i = 0; i < 6; i++) {
    if (i === 2 || i === 4) triggerFailNext();
    await manager.runJob("job_alpha", { trigger: "manual", triggeredBy: "admin@test.com" });
  }

  let snap = manager.getSnapshot();
  assert.equal(snap.history.length, 6);
  assert.equal(snap.history.filter((h) => h.status === "failed").length, 2);
  assert.equal(snap.history.filter((h) => h.status === "success").length, 4);

  // Cấu hình chỉ giữ lại 5 lần chạy gần nhất
  manager.updateHistoryConfig({ maxHistory: 5, recordStatuses: "all", retentionScope: "global" });
  snap = manager.getSnapshot();
  assert.equal(snap.history.length, 5);

  // Chuyển sang chỉ giữ lần thất bại
  manager.updateHistoryConfig({ maxHistory: 10, recordStatuses: "failed_only" });
  snap = manager.getSnapshot();
  assert.equal(snap.history.every((h) => h.status === "failed"), true);
  assert.equal(snap.history.length, 2);
});

test("CronSchedulerManager: phạm vi per_job, xóa lịch sử theo bộ lọc và lưu/nạp file cấu hình", async () => {
  const tmpFile = path.join(os.tmpdir(), `cron_state_test_${Date.now()}.json`);
  try {
    const { manager } = createTestManager({ persist: true, stateFilePath: tmpFile });
    manager.updateHistoryConfig({ maxHistory: 2, recordStatuses: "all", retentionScope: "per_job" });

    await manager.runJob("job_alpha", { trigger: "manual" });
    await manager.runJob("job_alpha", { trigger: "manual" });
    await manager.runJob("job_alpha", { trigger: "manual" });
    await manager.runJob("job_beta", { trigger: "manual" });
    await manager.runJob("job_beta", { trigger: "manual" });

    const snap = manager.getSnapshot();
    assert.equal(snap.history.filter((h) => h.jobId === "job_alpha").length, 2);
    assert.equal(snap.history.filter((h) => h.jobId === "job_beta").length, 2);

    // Kiểm tra đọc lại từ file đã lưu
    const reloaded = createTestManager({ persist: true, stateFilePath: tmpFile }).manager;
    const reloadedSnap = reloaded.getSnapshot();
    assert.equal(reloadedSnap.historyConfig.maxHistory, 2);
    assert.equal(reloadedSnap.historyConfig.retentionScope, "per_job");
    assert.equal(reloadedSnap.history.length, 4);

    // Xóa riêng lịch sử của job_beta
    const cleared = reloaded.clearHistory({ jobId: "job_beta" });
    assert.equal(cleared.removed, 2);
    assert.equal(cleared.remaining, 2);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
