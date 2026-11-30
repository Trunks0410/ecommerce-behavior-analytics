import test from "node:test";
import assert from "node:assert/strict";
import { GnnService } from "../src/modules/search/gnn.service.js";
import vectorSearchEngine from "../src/modules/search/vectorSearch.service.js";
import { trainSyncGnn, getGnnInsights } from "../src/modules/search/search.controller.js";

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

test("GNN: LightGCN 2-layer propagation + Inductive Cold-Start + Fraud Cluster Detection", () => {
  const gnn = new GnnService();
  const edges = [];

  // Normal users with distinct interests
  for (let u = 1; u <= 15; u++) {
    const base = (u % 5) * 100 + 1;
    edges.push({ userId: u, productId: base, eventType: "purchase" });
    edges.push({ userId: u, productId: base + 1, eventType: "add_to_cart" });
    edges.push({ userId: u, productId: base + 2, eventType: "view_item" });
    edges.push({ userId: u, productId: base + (u % 7) + 3, eventType: "view_item" });
  }

  // Planted spam/seeding fraud cluster: 5 accounts targeting the exact same 5 items
  const targetItems = [1379, 1380, 1381, 1382, 1383];
  for (let uid = 901; uid <= 905; uid++) {
    for (const pid of targetItems) {
      edges.push({ userId: uid, productId: pid, eventType: "purchase" });
    }
  }

  const res = gnn.trainLightGcnInMemory(edges, {
    embedDim: 64,
    layers: 2,
    persist: false,
    source: "unit_test",
  });

  assert.equal(res.trained, true);
  assert.equal(gnn.ready, true);
  assert.equal(res.metrics.numUsers, 20);
  assert.ok(res.fraudClusters.length >= 1, "Should detect planted fraud cluster");

  const fraudCluster = res.fraudClusters.find((c) => c.userIds.includes(901));
  assert.ok(fraudCluster, "Cluster should contain planted spam user 901");
  assert.equal(fraudCluster.memberCount, 5);
  assert.ok(fraudCluster.avgGnnSimilarity >= 0.9);
  assert.ok(fraudCluster.avgItemJaccard >= 0.9);
  assert.equal(fraudCluster.riskLevel, "HIGH");

  // Inductive Cold-Start: brand new user 99999 not in training graph
  const coldStartVec = gnn.getLiveUserVector(99999, [
    { productId: 1379, eventType: "click_item" },
    { productId: 1380, eventType: "add_to_cart" },
  ]);
  assert.ok(coldStartVec instanceof Float32Array);
  assert.equal(coldStartVec.length, 64);

  // Related co-clustered item 1381 should score higher than unrelated item 201
  const scoreRelated = gnn.scoreItem(coldStartVec, 1381);
  const scoreUnrelated = gnn.scoreItem(coldStartVec, 201);
  assert.ok(scoreRelated > scoreUnrelated, `Expected ${scoreRelated} > ${scoreUnrelated}`);
});

test("GNN Controller: /gnn-train-sync integrates with vectorSearchEngine Stage 2 & /gnn-insights", () => {
  vectorSearchEngine.init();
  const edges = [];
  const targets = [1379, 1380, 1381, 1382, 1383];
  for (let uid = 501; uid <= 504; uid++) {
    for (const pid of targets) {
      edges.push({ userId: uid, productId: pid, eventType: "purchase" });
    }
  }

  const trainRes = createMockRes();
  trainSyncGnn({ body: { edges, persist: false, layers: 2, embedDim: 64 } }, trainRes);
  assert.equal(trainRes.statusCode, 200);
  assert.equal(trainRes.body.trained, true);

  const insightsRes = createMockRes();
  getGnnInsights({}, insightsRes);
  assert.equal(insightsRes.statusCode, 200);
  assert.equal(insightsRes.body.data.ready, true);
  assert.ok(insightsRes.body.data.fraudClusters.length >= 1);

  const recs = vectorSearchEngine.recommendWithBehaviorPipeline(
    [{ productId: 1379, eventType: "view_item", timestamp: Date.now() }],
    10,
    { userId: 501 }
  );
  assert.equal(recs.length, 10);
  assert.ok(typeof recs[0].gnnScore === "number");
});
