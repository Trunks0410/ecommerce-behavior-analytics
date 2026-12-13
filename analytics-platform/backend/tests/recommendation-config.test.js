import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  RecommendationConfigService,
  DEFAULT_RECOMMENDATION_CONFIG,
} from "../src/modules/recommendation/recommendationConfig.service.js";

test("RecommendationConfigService: tùy chỉnh trọng số purchase, chuẩn hóa blendWeights, lưu đĩa và khôi phục mặc định", () => {
  const tmpFile = path.join(os.tmpdir(), `rec_config_test_${Date.now()}.json`);
  try {
    const svc = new RecommendationConfigService({ persist: true, configFilePath: tmpFile });
    assert.equal(svc.getEventWeight("purchase"), 5.0);

    // Giảm trọng số purchase xuống 1.2 và đổi tỷ lệ trộn
    const updated = svc.updateConfig({
      eventWeights: { purchase: 1.2, add_to_cart: 4.0 },
      blendWeights: { cosine: 2, gnn: 1, coPurchase: 1 },
      emaGamma: 0.45,
      timeDecayLambda: 0.05,
    });

    assert.equal(updated.eventWeights.purchase, 1.2);
    assert.equal(updated.eventWeights.add_to_cart, 4.0);
    assert.equal(updated.eventWeights.view_item, 1.0);
    assert.equal(updated.emaGamma, 0.45);
    assert.equal(updated.timeDecayLambda, 0.05);
    // blendWeights (1, 1, 1) sau clamp [0,1] -> 1/3 mỗi tín hiệu
    const sum = updated.blendWeights.cosine + updated.blendWeights.gnn + updated.blendWeights.coPurchase;
    assert.ok(Math.abs(sum - 1) < 0.01);

    // Nạp lại từ đĩa phải giữ đúng giá trị đã lưu
    const reloaded = new RecommendationConfigService({ persist: true, configFilePath: tmpFile });
    assert.equal(reloaded.getEventWeight("purchase"), 1.2);
    assert.equal(reloaded.getConfig().emaGamma, 0.45);

    // Khôi phục mặc định
    const reset = reloaded.resetToDefaults();
    assert.equal(reset.eventWeights.purchase, DEFAULT_RECOMMENDATION_CONFIG.eventWeights.purchase);
    assert.equal(reset.emaGamma, DEFAULT_RECOMMENDATION_CONFIG.emaGamma);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
