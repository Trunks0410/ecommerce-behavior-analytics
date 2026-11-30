import test from "node:test";
import assert from "node:assert/strict";
import vectorSearchEngine from "../src/modules/search/vectorSearch.service.js";
import {
  syncCoPurchase,
  updateUserEma,
  getRecommendations,
} from "../src/modules/search/search.controller.js";

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test("Mục 2.4: idToIndex & indexToId map real product_id safely and skip unknown IDs", () => {
  vectorSearchEngine.init();
  assert.equal(vectorSearchEngine.getRowIndex(1), 0);
  assert.equal(vectorSearchEngine.getProductId(0), 1);
  assert.equal(vectorSearchEngine.getRowIndex(999999), -1);
  assert.equal(vectorSearchEngine.getMetadataById(999999), null);

  // Verify non-contiguous product_id mapping works cleanly
  const origId = vectorSearchEngine.indexToId[0];
  vectorSearchEngine.idToIndex.delete(origId);
  vectorSearchEngine.idToIndex.set(88888, 0);
  vectorSearchEngine.indexToId[0] = 88888;
  try {
    assert.equal(vectorSearchEngine.getRowIndex(88888), 0);
    assert.equal(vectorSearchEngine.getProductId(0), 88888);
    assert.ok(vectorSearchEngine.getMetadataById(88888)?.title);
  } finally {
    vectorSearchEngine.idToIndex.delete(88888);
    vectorSearchEngine.idToIndex.set(origId, 0);
    vectorSearchEngine.indexToId[0] = origId;
  }
});

test("GĐ 3: syncCoPurchaseMatrix & /co-purchase-sync boost co-purchased product into Top-4", () => {
  vectorSearchEngine.init();
  const prevMap = vectorSearchEngine.coPurchaseMap;
  try {
    const anchorId = 1379;
    // Lấy một sản phẩm đứng ngoài Top-10 theo cosine thuần nhưng nằm trong Top-50
    const baseline = vectorSearchEngine.recommendWithBehaviorPipeline(
      [{ productId: anchorId, eventType: "purchase", timestamp: Date.now() }],
      40,
      { purchasedIds: [anchorId], filterMode: "hard" }
    );
    assert.ok(baseline.length >= 25);
    const boostedTarget = baseline[20].id;

    const res = createMockRes();
    syncCoPurchase(
      {
        body: {
          persist: false,
          matrix: {
            [anchorId]: { [boostedTarget]: 1.0 },
          },
        },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.pairCount, 1);

    const reranked = vectorSearchEngine.recommendWithBehaviorPipeline(
      [{ productId: anchorId, eventType: "purchase", timestamp: Date.now() }],
      10,
      { purchasedIds: [anchorId], filterMode: "hard" }
    );
    const top4Ids = reranked.slice(0, 4).map((r) => r.id);
    assert.ok(
      top4Ids.includes(boostedTarget),
      `Expected co-purchased product ${boostedTarget} in Top-4, got ${JSON.stringify(top4Ids)}`
    );
  } finally {
    vectorSearchEngine.coPurchaseMap = prevMap;
  }
});

test("Ưu tiên 1: Streaming EMA V_user updates and serves recommendations even with empty live interactions", () => {
  vectorSearchEngine.init();
  const testUserId = "test-ema-user-99";
  vectorSearchEngine.clearUserEmaVector(testUserId);

  try {
    const res1 = createMockRes();
    updateUserEma(
      {
        body: {
          userId: testUserId,
          interactions: [
            { productId: 1379, eventType: "view_item", timestamp: Date.now() },
            { productId: 1379, eventType: "click_item", timestamp: Date.now() },
          ],
        },
      },
      res1
    );
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.updated, true);
    assert.equal(res1.body.hasPrevious, false);
    assert.equal(res1.body.dimension, vectorSearchEngine.vectorDim);

    // Second EMA update blends with previous vector
    const res2 = createMockRes();
    updateUserEma(
      {
        body: {
          userId: testUserId,
          interactions: [{ productId: 1380, eventType: "add_to_cart", timestamp: Date.now() }],
          gamma: 0.4,
        },
      },
      res2
    );
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.hasPrevious, true);

    // Recommend using ONLY cached EMA vector (interactions = [])
    const recRes = createMockRes();
    getRecommendations(
      {
        body: {
          userId: testUserId,
          interactions: [],
          limit: 6,
        },
        query: {},
      },
      recRes
    );
    assert.equal(recRes.statusCode, 200);
    assert.equal(recRes.body.productIds.length, 6);
  } finally {
    vectorSearchEngine.clearUserEmaVector(testUserId);
  }
});

test("Phần II: mode='projection' fetches 2048d vector from PROJECTION_SERVICE_URL", async (t) => {
  vectorSearchEngine.init();
  const prevUrl = process.env.PROJECTION_SERVICE_URL;
  process.env.PROJECTION_SERVICE_URL = "http://mock-projection.local:8001";

  // Copy real vector of product #1379 as simulated projected output
  const rowOffset = vectorSearchEngine.getRowIndex(1379) * vectorSearchEngine.vectorDim;
  const mockVec = Array.from(
    vectorSearchEngine.vectors.slice(rowOffset, rowOffset + vectorSearchEngine.vectorDim)
  );

  t.mock.method(globalThis, "fetch", async (url) => {
    assert.match(String(url), /mock-projection\.local:8001\/embed$/);
    return {
      ok: true,
      status: 200,
      json: async () => ({ vector: mockVec, dim: mockVec.length }),
    };
  });

  try {
    const results = await vectorSearchEngine.search("truy vấn lạ không có từ điển", 5, {
      mode: "projection",
      rerank: false,
    });
    assert.equal(results.length, 5);
    assert.equal(results[0].id, 1379);
  } finally {
    if (prevUrl === undefined) delete process.env.PROJECTION_SERVICE_URL;
    else process.env.PROJECTION_SERVICE_URL = prevUrl;
  }
});
