import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AnalyticsSchedulerManager,
  validateCronExpression,
  matchesCronDate,
} from "../src/modules/analytics/scheduler.service.js";

test("Cron parser: kiểm tra biểu thức hợp lệ và khớp thời gian theo múi giờ UTC+7", () => {
  assert.equal(validateCronExpression("*/5 * * * *"), true);
  assert.equal(validateCronExpression("30 2 * * 1,3,5"), true);
  assert.equal(validateCronExpression("0 10 15 * *"), true);
  assert.equal(validateCronExpression("invalid cron"), false);
  assert.equal(validateCronExpression("60 2 * * *"), false);

  // 2026-12-07 là Thứ 2 (dow=1): 02:30 UTC+7 = 2026-12-06T19:30:00Z
  const mon0230Vn = new Date("2026-12-06T19:30:00.000Z");
  assert.equal(matchesCronDate("30 2 * * 1,3,5", mon0230Vn), true);
  assert.equal(matchesCronDate("30 2 * * 2,4", mon0230Vn), false);
  assert.equal(matchesCronDate("*/15 * * * *", mon0230Vn), true);
});

test("AnalyticsSchedulerManager: chạy độc lập, cô lập lỗi khi nguồn sập và cắt tỉa lịch sử", async () => {
  const tmpFile = path.join(os.tmpdir(), `analytics_cron_test_${Date.now()}.json`);
  let failNext = false;

  try {
    const mgr = new AnalyticsSchedulerManager({
      persist: true,
      stateFilePath: tmpFile,
      jobDefinitions: [
        {
          id: "co_purchase_sync",
          name: "Co-Purchase Sync",
          description: "Pull co-purchase matrix",
          category: "recommendation",
          cronExpression: "0 2 * * *",
          enabled: true,
          handler: async () => {
            if (failNext) {
              failNext = false;
              throw new Error("Không thể kết nối Ecommerce Backend (:8080)");
            }
            return { summary: "Đồng bộ 10 sản phẩm gốc." };
          },
        },
        {
          id: "gnn_graph_sync",
          name: "GNN Graph Sync",
          description: "Pull edges and train",
          category: "ai_graph",
          cronExpression: "30 2 * * *",
          enabled: false,
          handler: async () => ({ summary: "Huấn luyện GNN xong." }),
        },
      ],
    });

    // Bật/tắt & đổi lịch
    const updated = mgr.updateJobConfig("gnn_graph_sync", {
      enabled: true,
      cronExpression: "45 3 * * 1,3,5",
    });
    assert.equal(updated.enabled, true);
    assert.equal(updated.cronExpression, "45 3 * * 1,3,5");

    // Chạy thành công & mô phỏng lỗi khi :8080 sập
    await mgr.runJob("co_purchase_sync", { trigger: "manual" });
    failNext = true;
    const failedRun = await mgr.runJob("co_purchase_sync", { trigger: "manual" });
    assert.equal(failedRun.run.status, "failed");
    assert.match(failedRun.run.error, /8080/);

    await mgr.runJob("gnn_graph_sync", { trigger: "manual" });

    // Cấu hình chỉ giữ 2 bản ghi gần nhất
    mgr.updateHistoryConfig({ maxHistory: 2, recordStatuses: "all", retentionScope: "global" });
    assert.equal(mgr.getSnapshot().history.length, 2);

    // Chuyển sang chỉ giữ lỗi
    mgr.updateHistoryConfig({ maxHistory: 10, recordStatuses: "failed_only" });
    const failedSnap = mgr.getSnapshot();
    assert.equal(failedSnap.history.length, 1);
    assert.equal(failedSnap.history[0].status, "failed");

    // Kiểm tra lưu & nạp lại từ đĩa
    const reloaded = new AnalyticsSchedulerManager({
      persist: true,
      stateFilePath: tmpFile,
      jobDefinitions: [
        { id: "co_purchase_sync", name: "Co-Purchase Sync", description: "", cronExpression: "0 2 * * *", handler: async () => ({}) },
        { id: "gnn_graph_sync", name: "GNN Graph Sync", description: "", cronExpression: "30 2 * * *", handler: async () => ({}) },
      ],
    });
    const rSnap = reloaded.getSnapshot();
    assert.equal(rSnap.historyConfig.recordStatuses, "failed_only");
    assert.equal(rSnap.history.length, 1);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test("AnalyticsSchedulerManager: bỏ qua khi không đủ dữ liệu mới (skipped) và hỗ trợ ép chạy lại (force)", async () => {
  let handlerCalls = 0;
  let simulatedDelta = 0;

  const mgr = new AnalyticsSchedulerManager({
    persist: false,
    jobDefinitions: [
      {
        id: "gnn_graph_sync",
        name: "GNN Graph Sync",
        description: "Test delta check",
        category: "ai_graph",
        cronExpression: "30 2 * * *",
        enabled: true,
        skipIfNoChange: true,
        minNewEvents: 5,
        changeChecker: async () => ({
          deltaCount: simulatedDelta,
          nextWatermark: "2026-12-07T16:00:00.000Z",
          detail: `${simulatedDelta} tương tác mới`,
        }),
        handler: async () => {
          handlerCalls += 1;
          return { summary: `Đã huấn luyện lần #${handlerCalls}` };
        },
      },
    ],
  });

  // Lần đầu chưa có lastSyncedAt -> chạy bình thường và lưu watermark
  const first = await mgr.runJob("gnn_graph_sync", { trigger: "auto" });
  assert.equal(first.run.status, "success");
  assert.equal(handlerCalls, 1);
  assert.equal(first.job.lastSyncedAt, "2026-12-07T16:00:00.000Z");

  // Lần 2: chỉ có 2 tương tác mới (< ngưỡng 5) -> phải bỏ qua (skipped), không gọi handler
  simulatedDelta = 2;
  const second = await mgr.runJob("gnn_graph_sync", { trigger: "auto" });
  assert.equal(second.run.status, "skipped");
  assert.equal(handlerCalls, 1);

  // Lần 3: ép chạy lại (force: true) -> bất chấp delta = 2 vẫn chạy
  const forced = await mgr.runJob("gnn_graph_sync", { trigger: "manual", force: true });
  assert.equal(forced.run.status, "success");
  assert.equal(handlerCalls, 2);

  // Lần 4: có 7 tương tác mới (>= ngưỡng 5) -> chạy bình thường
  simulatedDelta = 7;
  const fourth = await mgr.runJob("gnn_graph_sync", { trigger: "auto" });
  assert.equal(fourth.run.status, "success");
  assert.equal(handlerCalls, 3);
});
