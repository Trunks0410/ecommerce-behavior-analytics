import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import recommendationConfig from "../recommendation/recommendationConfig.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeFloat32(vec) {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

/**
 * GNN Serving Engine (LightGCN + Inductive GraphSAGE + Fraud Cluster Detection) chạy trực tiếp trong RAM Node.js.
 * - Nạp snapshot `gnn_embeddings.json`, `gnn_fraud_clusters.json`, `gnn_metrics.json` (từ PyTorch trainer hoặc Node.js LightGCN).
 * - Hỗ trợ Hot-Reload nguyên tử (atomic swap) không downtime.
 * - Hỗ trợ Inductive Cold-Start: tính tức thì e_u cho user mới từ 1-hop láng giềng sản phẩm.
 */
class GnnService {
  constructor() {
    this.ready = false;
    this.embedDim = 128;
    this.modelName = "FeatureLightGCN-2L + Inductive GraphSAGE";
    this.userVectors = new Map(); // userId -> Float32Array(embedDim)
    this.itemVectors = new Map(); // productId -> Float32Array(embedDim)
    this.fraudClusters = [];
    this.metrics = null;
    this.updatedAt = null;
  }

  getVectorDataDir() {
    const candidates = [
      path.resolve(__dirname, "../../../vector-data"),
      path.resolve(process.cwd(), "vector-data"),
      path.resolve(process.cwd(), "backend/vector-data"),
    ];
    for (const dir of candidates) {
      if (fs.existsSync(dir)) return dir;
    }
    return candidates[0];
  }

  loadFromDisk() {
    const dir = this.getVectorDataDir();
    const embPath = path.join(dir, "gnn_embeddings.json");
    const fraudPath = path.join(dir, "gnn_fraud_clusters.json");
    const metricsPath = path.join(dir, "gnn_metrics.json");

    let loaded = false;
    if (fs.existsSync(embPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(embPath, "utf-8"));
        const nextUserMap = new Map();
        const nextItemMap = new Map();
        const dim = Number(raw.embedDim) || 128;

        const userIds = raw.userIds || [];
        const userVecs = raw.userVectors || [];
        for (let i = 0; i < userIds.length; i++) {
          const v = userVecs[i];
          if (Array.isArray(v) && v.length === dim) {
            nextUserMap.set(Number(userIds[i]), normalizeFloat32(Float32Array.from(v)));
          }
        }

        const itemIds = raw.itemIds || [];
        const itemVecs = raw.itemVectors || [];
        for (let i = 0; i < itemIds.length; i++) {
          const v = itemVecs[i];
          if (Array.isArray(v) && v.length === dim) {
            nextItemMap.set(Number(itemIds[i]), normalizeFloat32(Float32Array.from(v)));
          }
        }

        // Atomic swap
        this.embedDim = dim;
        this.modelName = raw.model || this.modelName;
        this.userVectors = nextUserMap;
        this.itemVectors = nextItemMap;
        this.updatedAt = raw.updatedAt || new Date().toISOString();
        this.ready = nextItemMap.size > 0;
        loaded = this.ready;
      } catch (err) {
        console.warn(`⚠️ [GNN] Không thể nạp gnn_embeddings.json: ${err.message}`);
      }
    }

    if (fs.existsSync(fraudPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fraudPath, "utf-8"));
        this.fraudClusters = Array.isArray(parsed?.clusters) ? parsed.clusters : [];
      } catch {
        // ignore
      }
    }

    if (fs.existsSync(metricsPath)) {
      try {
        this.metrics = JSON.parse(fs.readFileSync(metricsPath, "utf-8"));
      } catch {
        // ignore
      }
    }

    if (loaded) {
      console.log(
        `🕸️ [GNN ENGINE] Đã nạp ${this.userVectors.size} user & ${this.itemVectors.size} item embeddings (${this.embedDim}d), ${this.fraudClusters.length} fraud clusters.`
      );
    }
    return loaded;
  }

  /**
   * Thuật toán LightGCN 2 tầng (D^{-1/2} A D^{-1/2}) + Phát hiện cụm Spam/Seeding chạy trực tiếp trong Node.js.
   * Dùng khi cron job từ ecommerce-server đẩy danh sách cạnh tương tác thật sang analyze-server.
   * @param {Array<{userId: number, productId: number, weight?: number, eventType?: string}>} edges
   * @param {object} options
   */
  trainLightGcnInMemory(edges = [], options = {}) {
    if (!Array.isArray(edges) || edges.length === 0) {
      return { trained: false, reason: "empty_edges" };
    }

    const embedDim = Number(options.embedDim) || 64;
    const layers = Math.max(1, Math.min(3, Number(options.layers) || 2));
    const persist = options.persist !== false;

    // 1. Gộp cạnh trùng (userId, productId)
    const userAdj = new Map(); // uid -> Map<pid, weight>
    const itemAdj = new Map(); // pid -> Map<uid, weight>
    const userDeg = new Map();
    const itemDeg = new Map();

    for (const e of edges) {
      const uid = Number(e?.userId);
      const pid = Number(e?.productId);
      if (!Number.isFinite(uid) || uid <= 0 || !Number.isFinite(pid) || pid <= 0) continue;
      const w = e.eventType
        ? recommendationConfig.getEventWeight(e.eventType, Number(e.weight) || 1.0)
        : Number(e.weight) || 1.0;
      if (w <= 0) continue;

      if (!userAdj.has(uid)) userAdj.set(uid, new Map());
      if (!itemAdj.has(pid)) itemAdj.set(pid, new Map());
      const uMap = userAdj.get(uid);
      const iMap = itemAdj.get(pid);
      uMap.set(pid, (uMap.get(pid) || 0) + w);
      iMap.set(uid, (iMap.get(uid) || 0) + w);
      userDeg.set(uid, (userDeg.get(uid) || 0) + w);
      itemDeg.set(pid, (itemDeg.get(pid) || 0) + w);
    }

    const userIds = Array.from(userAdj.keys()).sort((a, b) => a - b);
    const itemIds = Array.from(itemAdj.keys()).sort((a, b) => a - b);
    if (userIds.length === 0 || itemIds.length === 0) {
      return { trained: false, reason: "no_valid_nodes" };
    }

    // 2. Khởi tạo deterministic embedding (hoặc chiếu từ multimodal item vectors nếu được truyền vào)
    const getInitItemVec = (pid) => {
      if (typeof options.getItemBaseVector === "function") {
        const base = options.getItemBaseVector(pid);
        if (base && base.length >= embedDim) {
          const v = new Float32Array(embedDim);
          const stride = Math.max(1, Math.floor(base.length / embedDim));
          for (let d = 0; d < embedDim; d++) {
            v[d] = base[(d * stride) % base.length];
          }
          return normalizeFloat32(v);
        }
      }
      const v = new Float32Array(embedDim);
      let seed = (pid * 2654435761) >>> 0;
      for (let d = 0; d < embedDim; d++) {
        seed = (1664525 * seed + 1013904223) >>> 0;
        v[d] = (seed / 0xffffffff) * 2 - 1;
      }
      return normalizeFloat32(v);
    };

    let curItem = new Map();
    for (const pid of itemIds) curItem.set(pid, getInitItemVec(pid));

    // User layer 0: weighted mean of neighbor items (feature-initialized)
    let curUser = new Map();
    for (const uid of userIds) {
      const v = new Float32Array(embedDim);
      for (const [pid, w] of userAdj.get(uid).entries()) {
        const iv = curItem.get(pid);
        for (let d = 0; d < embedDim; d++) v[d] += w * iv[d];
      }
      curUser.set(uid, normalizeFloat32(v));
    }

    const accUser = new Map(userIds.map((u) => [u, Float32Array.from(curUser.get(u))]));
    const accItem = new Map(itemIds.map((i) => [i, Float32Array.from(curItem.get(i))]));

    // 3. LightGCN K-layer normalized symmetric propagation
    for (let layer = 0; layer < layers; layer++) {
      const nextUser = new Map();
      const nextItem = new Map();

      for (const uid of userIds) {
        const v = new Float32Array(embedDim);
        const du = Math.sqrt(userDeg.get(uid) || 1);
        for (const [pid, w] of userAdj.get(uid).entries()) {
          const di = Math.sqrt(itemDeg.get(pid) || 1);
          const coeff = w / (du * di);
          const iv = curItem.get(pid);
          for (let d = 0; d < embedDim; d++) v[d] += coeff * iv[d];
        }
        nextUser.set(uid, v);
        const acc = accUser.get(uid);
        for (let d = 0; d < embedDim; d++) acc[d] += v[d];
      }

      for (const pid of itemIds) {
        const v = new Float32Array(embedDim);
        const di = Math.sqrt(itemDeg.get(pid) || 1);
        for (const [uid, w] of itemAdj.get(pid).entries()) {
          const du = Math.sqrt(userDeg.get(uid) || 1);
          const coeff = w / (du * di);
          const uv = curUser.get(uid);
          for (let d = 0; d < embedDim; d++) v[d] += coeff * uv[d];
        }
        nextItem.set(pid, v);
        const acc = accItem.get(pid);
        for (let d = 0; d < embedDim; d++) acc[d] += v[d];
      }

      curUser = nextUser;
      curItem = nextItem;
    }

    const finalUsers = new Map();
    const finalItems = new Map();
    const scale = 1 / (layers + 1);
    for (const uid of userIds) {
      const v = accUser.get(uid);
      for (let d = 0; d < embedDim; d++) v[d] *= scale;
      finalUsers.set(uid, normalizeFloat32(v));
    }
    for (const pid of itemIds) {
      const v = accItem.get(pid);
      for (let d = 0; d < embedDim; d++) v[d] *= scale;
      finalItems.set(pid, normalizeFloat32(v));
    }

    // 4. Phát hiện cụm tài khoản Spam / Seeding trên User Embeddings
    const fraudClusters = this.detectFraudClustersInMemory(userIds, finalUsers, userAdj, {
      simThreshold: Number(options.simThreshold) || 0.90,
      jaccardThreshold: Number(options.jaccardThreshold) || 0.55,
      minClusterSize: Number(options.minClusterSize) || 3,
    });

    const updatedAt = new Date().toISOString();
    const metrics = {
      model: `LightGCN-${layers}L + Inductive GraphSAGE (Online Sync)`,
      source: options.source || "live_sync",
      updatedAt,
      numUsers: userIds.length,
      numItems: itemIds.length,
      numEdges: edges.length,
      embedDim,
      layers,
      fraudClusterCount: fraudClusters.length,
    };

    // Atomic swap in RAM
    this.embedDim = embedDim;
    this.modelName = metrics.model;
    this.userVectors = finalUsers;
    this.itemVectors = finalItems;
    this.fraudClusters = fraudClusters;
    this.metrics = metrics;
    this.updatedAt = updatedAt;
    this.ready = true;

    if (persist) {
      try {
        const dir = this.getVectorDataDir();
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "gnn_embeddings.json"),
          JSON.stringify({
            model: metrics.model,
            embedDim,
            updatedAt,
            userIds,
            userVectors: userIds.map((u) => Array.from(finalUsers.get(u), (x) => Number(x.toFixed(5)))),
            itemIds,
            itemVectors: itemIds.map((i) => Array.from(finalItems.get(i), (x) => Number(x.toFixed(5)))),
          }),
          "utf-8"
        );
        fs.writeFileSync(
          path.join(dir, "gnn_fraud_clusters.json"),
          JSON.stringify({ updatedAt, clusters: fraudClusters }, null, 2),
          "utf-8"
        );
        fs.writeFileSync(
          path.join(dir, "gnn_metrics.json"),
          JSON.stringify(metrics, null, 2),
          "utf-8"
        );
      } catch (err) {
        console.warn(`⚠️ [GNN] Không thể lưu snapshot GNN: ${err.message}`);
      }
    }

    return {
      trained: true,
      metrics,
      fraudClusters,
    };
  }

  detectFraudClustersInMemory(userIds, userVecMap, userAdj, { simThreshold = 0.90, jaccardThreshold = 0.55, minClusterSize = 3 } = {}) {
    const n = userIds.length;
    if (n < minClusterSize) return [];

    const graphAdj = new Map();
    const addEdge = (a, b, sim, jac) => {
      if (!graphAdj.has(a)) graphAdj.set(a, []);
      graphAdj.get(a).push({ to: b, sim, jac });
    };

    for (let i = 0; i < n; i++) {
      const ui = userIds[i];
      const setI = userAdj.get(ui);
      if (!setI || setI.size < 3) continue;
      const vecI = userVecMap.get(ui);

      for (let j = i + 1; j < n; j++) {
        const uj = userIds[j];
        const setJ = userAdj.get(uj);
        if (!setJ || setJ.size < 3) continue;
        const vecJ = userVecMap.get(uj);

        let sim = 0;
        for (let d = 0; d < vecI.length; d++) sim += vecI[d] * vecJ[d];
        if (sim < simThreshold) continue;

        let inter = 0;
        for (const pid of setI.keys()) {
          if (setJ.has(pid)) inter++;
        }
        const union = setI.size + setJ.size - inter;
        const jac = union > 0 ? inter / union : 0;
        if (jac >= jaccardThreshold) {
          addEdge(ui, uj, sim, jac);
          addEdge(uj, ui, sim, jac);
        }
      }
    }

    const visited = new Set();
    const clusters = [];
    let cid = 1;

    for (const startUid of graphAdj.keys()) {
      if (visited.has(startUid)) continue;
      const queue = [startUid];
      visited.add(startUid);
      const members = [];
      const sims = [];
      const jacs = [];

      while (queue.length > 0) {
        const cur = queue.shift();
        members.push(cur);
        for (const edge of graphAdj.get(cur) || []) {
          sims.push(edge.sim);
          jacs.push(edge.jac);
          if (!visited.has(edge.to)) {
            visited.add(edge.to);
            queue.push(edge.to);
          }
        }
      }

      if (members.length >= minClusterSize) {
        members.sort((a, b) => a - b);
        const itemFreq = new Map();
        for (const uid of members) {
          for (const pid of userAdj.get(uid).keys()) {
            itemFreq.set(pid, (itemFreq.get(pid) || 0) + 1);
          }
        }
        const sharedTargets = Array.from(itemFreq.entries())
          .filter(([, cnt]) => cnt >= Math.max(2, Math.floor(members.length / 2)))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([pid]) => pid);

        const avgSim = sims.reduce((a, b) => a + b, 0) / Math.max(1, sims.length);
        const avgJac = jacs.reduce((a, b) => a + b, 0) / Math.max(1, jacs.length);
        const riskScore = Math.min(99, Math.round((0.55 * avgSim + 0.45 * avgJac) * 100));

        clusters.push({
          clusterId: `GNN-FRAUD-${String(cid++).padStart(3, "0")}`,
          memberCount: members.length,
          userIds: members,
          avgGnnSimilarity: Number(avgSim.toFixed(4)),
          avgItemJaccard: Number(avgJac.toFixed(4)),
          targetProductIds: sharedTargets,
          riskScore,
          riskLevel: riskScore >= 85 ? "HIGH" : "MEDIUM",
          reason: "High GNN embedding clustering + synchronized cross-item interaction overlap",
        });
      }
    }

    clusters.sort((a, b) => b.riskScore - a.riskScore || b.memberCount - a.memberCount);
    return clusters;
  }

  /**
   * Tính vector GNN realtime cho user (kết hợp e_u đã học + Inductive 1-hop GraphSAGE cho user mới/hành vi mới)
   */
  getLiveUserVector(userId, liveInteractions = [], gamma = 0.35) {
    if (!this.ready) return null;

    const storedVec = userId ? this.userVectors.get(Number(userId)) || null : null;

    // Inductive 1-hop GraphSAGE neighbor aggregation từ các sản phẩm user vừa tương tác
    let liveVec = null;
    if (Array.isArray(liveInteractions) && liveInteractions.length > 0) {
      const acc = new Float32Array(this.embedDim);
      let totalW = 0;
      for (const item of liveInteractions.slice(0, 20)) {
        const pid = Number(item?.productId);
        const iv = this.itemVectors.get(pid);
        if (!iv) continue;
        const w = item.eventType
          ? recommendationConfig.getEventWeight(item.eventType, Number(item.weight) || 1.0)
          : Number(item.weight) || 1.0;
        if (w <= 0) continue;
        for (let d = 0; d < this.embedDim; d++) acc[d] += w * iv[d];
        totalW += w;
      }
      if (totalW > 0) {
        liveVec = normalizeFloat32(acc);
      }
    }

    if (storedVec && liveVec) {
      const blended = new Float32Array(this.embedDim);
      const g = Math.min(1, Math.max(0.05, Number(gamma) || 0.35));
      for (let d = 0; d < this.embedDim; d++) {
        blended[d] = (1 - g) * storedVec[d] + g * liveVec[d];
      }
      return normalizeFloat32(blended);
    }

    return liveVec || storedVec || null;
  }

  scoreItem(userVec, productId) {
    if (!this.ready || !userVec) return 0;
    const iv = this.itemVectors.get(Number(productId));
    if (!iv) return 0;
    let dot = 0;
    for (let d = 0; d < this.embedDim; d++) dot += userVec[d] * iv[d];
    // Chuẩn hóa nhẹ từ [-1, 1] về [0, 1] để trộn đều với Cosine & CoPurchase
    return Math.max(0, Math.min(1, (dot + 1) / 2));
  }

  getInsights() {
    return {
      ready: this.ready,
      model: this.modelName,
      embedDim: this.embedDim,
      updatedAt: this.updatedAt,
      numUsers: this.userVectors.size,
      numItems: this.itemVectors.size,
      metrics: this.metrics,
      fraudClusters: this.fraudClusters,
    };
  }
}

export { GnnService };
const gnnService = new GnnService();
export default gnnService;
