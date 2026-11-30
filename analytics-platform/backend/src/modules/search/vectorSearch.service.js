import fs from "fs";
import path from "path";
import zlib from "zlib";
import { fileURLToPath } from "url";
import gnnService from "./gnn.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EVENT_WEIGHTS = {
  view_item: 1.0,
  click_item: 1.5,
  wishlist: 2.0,
  add_to_cart: 3.0,
  purchase: 5.0,
};

const COLOR_TERMS = new Set([
  "white", "black", "brown", "tan", "navy", "blue", "red", "pink",
  "green", "grey", "gray", "yellow", "orange", "purple", "silver",
  "gold", "beige", "khaki", "cream", "maroon",
]);

const SYNONYM_GROUPS = [
  ["shoes", "shoe", "sneakers", "sneaker", "boots", "boot", "sandals", "sandal", "loafers", "slippers", "footwear", "trainers", "running"],
  ["phone", "smartphone", "mobile", "iphone", "samsung", "oppo", "xiaomi"],
  ["case", "cover", "bumper", "shell"],
  ["bag", "backpack", "handbag", "tote", "purse", "wallet", "luggage", "suitcase"],
  ["shirt", "t-shirt", "tee", "polo", "blouse", "top", "hoodie", "sweater"],
  ["pants", "jeans", "trousers", "shorts"],
  ["watch", "smartwatch", "timepiece"],
  ["headphones", "earphones", "earbuds", "headset"],
  ["ring", "rings", "band", "engagement"],
  ["necklace", "pendant", "choker", "chain"],
  ["earring", "earrings", "studs", "hoops"],
  ["bracelet", "bangle", "wristband"],
  ["cabinet", "wardrobe", "dresser", "cupboard", "closet", "locker", "sideboard", "chest", "storage"],
  ["table", "desk", "nightstand", "console"],
  ["chair", "sofa", "couch", "armchair", "stool", "bench", "recliner"],
  ["shelf", "shelves", "bookshelf", "rack", "bookcase"],
  ["lamp", "light", "lantern", "chandelier"],
  ["rug", "carpet", "mat"],
  ["pillow", "cushion"],
  ["glasses", "sunglasses", "eyewear"],
];

const VI_EN_FALLBACK_PHRASES = [
  ["ốp lưng điện thoại", "phone case"],
  ["ốp lưng", "phone case"],
  ["ốp điện thoại", "phone case"],
  ["màu trắng", "white"],
  ["màu đen", "black"],
  ["màu hồng", "pink"],
  ["màu xanh dương", "blue"],
  ["màu xanh lá", "green"],
  ["màu xanh", "blue"],
  ["màu đỏ", "red"],
  ["màu vàng", "yellow"],
  ["màu nâu", "brown"],
  ["màu xám", "grey"],
  ["màu tím", "purple"],
  ["màu cam", "orange"],
  ["màu bạc", "silver"],
  ["màu be", "beige"],
  ["giày thể thao", "sneakers"],
  ["giày chạy bộ", "running shoes"],
  ["giày da", "leather shoes"],
  ["giày", "shoes"],
  ["dép", "sandals"],
  ["túi xách", "handbag"],
  ["ba lô", "backpack"],
  ["balo", "backpack"],
  ["ví", "wallet"],
  ["áo thun", "t-shirt"],
  ["áo sơ mi", "shirt"],
  ["áo khoác", "jacket"],
  ["quần jean", "jeans"],
  ["quần", "pants"],
  ["đồng hồ", "watch"],
  ["tai nghe", "headphones"],
  ["điện thoại", "phone"],
  ["dây chuyền", "necklace"],
  ["bông tai", "earrings"],
  ["vòng tay", "bracelet"],
  ["nhẫn", "ring"],
  ["tủ quần áo", "wardrobe"],
  ["tủ", "cabinet"],
  ["kệ sách", "bookshelf"],
  ["kệ", "shelf"],
  ["bàn phím", "keyboard"],
  ["bàn", "table"],
  ["ghế sofa", "sofa"],
  ["ghế", "chair"],
  ["giường", "bed"],
  ["đèn", "lamp"],
  ["thảm", "rug"],
  ["gối", "pillow"],
  ["kính mát", "sunglasses"],
  ["kính", "glasses"],
  ["trắng", "white"],
  ["đen", "black"],
  ["hồng", "pink"],
  ["đỏ", "red"],
  ["nâu", "brown"],
  ["xám", "grey"],
  ["vàng", "yellow"],
  ["tím", "purple"],
  ["cam", "orange"],
  ["bạc", "silver"],
  ["nam", "men"],
  ["nữ", "women"],
  ["da", "leather"],
];

function hasWordMatch(textLower, term) {
  if (!textLower || !term) return false;
  if (term.includes(" ")) {
    return textLower.includes(term);
  }
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(^|[^a-z0-9\\u00C0-\\u1EF9])${escaped}([^a-z0-9\\u00C0-\\u1EF9]|$)`, "i");
  return regex.test(textLower);
}

function expandWordWithSynonyms(word) {
  for (const group of SYNONYM_GROUPS) {
    if (group.includes(word)) {
      return group;
    }
  }
  return [word];
}

function fallbackTranslateViToEn(text) {
  let result = String(text || "").toLowerCase().trim();
  for (const [vi, en] of VI_EN_FALLBACK_PHRASES) {
    if (result.includes(vi)) {
      result = result.replaceAll(vi, ` ${en} `);
    }
  }
  return result.replace(/\s+/g, " ").trim();
}

class VectorSearchEngine {
  constructor() {
    this.ready = false;
    this.vectors = null; // Float32Array ma trận N x 2048
    this.metadata = null; // Danh sách metadata (title, item_id, sync_index, product_id)
    this.idToIndex = new Map(); // Ánh xạ product_id thực -> row index trong ma trận vector
    this.indexToId = new Int32Array(0); // Ánh xạ row index -> product_id thực
    this.coPurchaseMap = new Map(); // Map<sourceProductId, Map<targetProductId, score>>
    this.userEmaVectors = new Map(); // Map<string, { vector: Float32Array, updatedAt: number, anchorIds: number[] }>
    this.totalRecords = 0;
    this.vectorDim = 2048;
    this.modelName = "Qwen3-VL-Embedding-2B (Multimodal)";
    this.translationCache = new Map();
    this.queryVectorCache = new Map();
  }

  buildIdIndex() {
    this.idToIndex = new Map();
    this.indexToId = new Int32Array(this.totalRecords);
    for (let i = 0; i < this.totalRecords; i++) {
      const meta = this.metadata[i];
      const realId = Number(meta?.product_id ?? meta?.id ?? meta?.sync_index ?? i + 1);
      const safeId = Number.isFinite(realId) && realId > 0 ? realId : i + 1;
      this.idToIndex.set(safeId, i);
      this.indexToId[i] = safeId;
    }
  }

  getRowIndex(productId) {
    const pid = Number(productId);
    if (!Number.isFinite(pid) || pid <= 0) return -1;
    const idx = this.idToIndex.get(pid);
    return idx !== undefined && idx >= 0 && idx < this.totalRecords ? idx : -1;
  }

  getProductId(rowIdx) {
    if (rowIdx < 0 || rowIdx >= this.totalRecords) return -1;
    return this.indexToId[rowIdx] || rowIdx + 1;
  }

  getMetadataById(productId) {
    const idx = this.getRowIndex(productId);
    return idx >= 0 ? this.metadata[idx] : null;
  }

  getVectorDataDir() {
    const metaPath = this.findFile("product_metadata.json");
    if (metaPath) return path.dirname(metaPath);
    return path.resolve(__dirname, "../../../vector-data");
  }

  loadCoPurchaseMatrix() {
    try {
      const matrixPath = this.findFile("co_purchase_matrix.json");
      if (!matrixPath) return 0;
      const raw = fs.readFileSync(matrixPath, "utf-8");
      const parsed = JSON.parse(raw);
      const result = this.syncCoPurchaseMatrix(parsed, { persist: false });
      console.log(`✅ [SEARCH ENGINE] Đã nạp snapshot Co-Purchase (${result.sourceCount} sản phẩm gốc, ${result.pairCount} cặp).`);
      return result.pairCount;
    } catch (err) {
      console.warn(`⚠️ [SEARCH ENGINE] Không thể nạp co_purchase_matrix.json: ${err.message}`);
      return 0;
    }
  }

  syncCoPurchaseMatrix(matrixObj = {}, { persist = true } = {}) {
    const nextMap = new Map();
    const serializable = {};
    let pairCount = 0;

    if (matrixObj && typeof matrixObj === "object") {
      for (const [srcKey, targets] of Object.entries(matrixObj)) {
        const srcId = Number(srcKey);
        if (!Number.isFinite(srcId) || srcId <= 0 || !targets || typeof targets !== "object") continue;

        const targetMap = new Map();
        const targetObj = {};
        for (const [dstKey, rawScore] of Object.entries(targets)) {
          const dstId = Number(dstKey);
          const score = Number(rawScore);
          if (!Number.isFinite(dstId) || dstId <= 0 || dstId === srcId) continue;
          if (!Number.isFinite(score) || score <= 0) continue;
          const clamped = Math.min(1, Math.max(0, score));
          targetMap.set(dstId, clamped);
          targetObj[dstId] = Number(clamped.toFixed(6));
          pairCount++;
        }

        if (targetMap.size > 0) {
          nextMap.set(srcId, targetMap);
          serializable[srcId] = targetObj;
        }
      }
    }

    this.coPurchaseMap = nextMap;

    let persistedPath = null;
    if (persist) {
      try {
        const dir = this.getVectorDataDir();
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        persistedPath = path.join(dir, "co_purchase_matrix.json");
        fs.writeFileSync(persistedPath, JSON.stringify(serializable, null, 2), "utf-8");
      } catch (err) {
        console.warn(`⚠️ [CO-PURCHASE] Không thể lưu snapshot ra đĩa: ${err.message}`);
        persistedPath = null;
      }
    }

    return {
      sourceCount: nextMap.size,
      pairCount,
      persistedPath,
    };
  }

  findFile(filename) {
    const candidatePaths = [
      path.resolve(__dirname, `../../../vector-data/${filename}`),
      path.resolve(process.cwd(), `vector-data/${filename}`),
      path.resolve(process.cwd(), `backend/vector-data/${filename}`),
      path.resolve(process.cwd(), `../vector-data/${filename}`),
    ];

    for (const p of candidatePaths) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  init() {
    if (this.ready) return true;

    try {
      const npzPath = this.findFile("product_embeddings.npz");
      const metaPath = this.findFile("product_metadata.json");

      if (!npzPath || !metaPath) {
        console.warn("⚠️ [SEARCH ENGINE] Không tìm thấy product_embeddings.npz hoặc product_metadata.json tại analytics-platform/backend/vector-data/");
        return false;
      }

      console.log(`🧠 [SEARCH ENGINE] Đang nạp metadata từ: ${metaPath}...`);
      const metaRaw = fs.readFileSync(metaPath, "utf-8");
      this.metadata = JSON.parse(metaRaw);
      this.totalRecords = this.metadata.length;

      console.log(`🧠 [SEARCH ENGINE] Đang giải nén trực tiếp ma trận vector từ file nén: ${npzPath}...`);
      const zipBuf = fs.readFileSync(npzPath);
      const nameLen = zipBuf.readUInt16LE(26);
      const extraLen = zipBuf.readUInt16LE(28);
      const dataStart = 30 + nameLen + extraLen;
      const npyBuffer = zlib.inflateRawSync(zipBuf.slice(dataStart));

      const headerLen = npyBuffer.readUInt16LE(8);
      const dataOffset = 10 + headerLen;

      this.vectors = new Float32Array(
        npyBuffer.buffer,
        npyBuffer.byteOffset + dataOffset,
        (npyBuffer.length - dataOffset) / 4
      );

      if (this.totalRecords > 0) {
        const inferredDim = Math.floor(this.vectors.length / this.totalRecords);
        if (inferredDim > 0) {
          this.vectorDim = inferredDim;
        }
      }

      this.buildIdIndex();
      this.loadCoPurchaseMatrix();
      gnnService.loadFromDisk();

      this.ready = true;
      console.log(`✅ [SEARCH ENGINE] Khởi tạo thành công! Đã nạp ${this.totalRecords} vector (${this.vectorDim} chiều) vào RAM.`);
      return true;
    } catch (error) {
      console.error("❌ [SEARCH ENGINE] Lỗi khởi tạo Vector Search:", error.message);
      this.ready = false;
      return false;
    }
  }

  getStatus() {
    return {
      status: this.ready ? "UP" : "DOWN",
      service: "analytics-search-platform",
      model: this.modelName,
      ready: this.ready,
      total_vectors: this.totalRecords,
      vector_dim: this.vectorDim,
      co_purchase_sources: this.coPurchaseMap.size,
      ema_users_cached: this.userEmaVectors.size,
      gnn_ready: gnnService.ready,
      gnn_fraud_clusters: gnnService.fraudClusters.length,
      projection_configured: Boolean((process.env.PROJECTION_SERVICE_URL || "").trim()),
    };
  }

  /**
   * Dịch truy vấn sang tiếng Anh thông qua API dịch thuật (Google Translate Endpoint)
   * Có cache trong RAM để các truy vấn lặp lại đạt độ trễ 0ms.
   */
  async translateToEnglish(text) {
    const clean = String(text || "").trim();
    if (!clean) return "";

    // Nếu là chuỗi ASCII thuần (tiếng Anh sẵn), giữ nguyên không cần gọi API
    if (/^[\x00-\x7F]+$/.test(clean)) {
      return clean;
    }

    const cacheKey = clean.toLowerCase();
    if (this.translationCache.has(cacheKey)) {
      return this.translationCache.get(cacheKey);
    }

    // Ưu tiên tra từ điển Việt-Anh nội bộ tức thì (0ms) trước khi gọi Google Translate
    const localFastTranslation = fallbackTranslateViToEn(clean);
    if (localFastTranslation && localFastTranslation !== cacheKey) {
      this.translationCache.set(cacheKey, localFastTranslation);
      return localFastTranslation;
    }

    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(clean)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "application/json,text/plain,*/*",
        },
        signal: AbortSignal.timeout(1200),
      });
      const contentType = res.headers.get("content-type") || "";
      if (!res.ok || contentType.includes("text/html")) {
        throw new Error(`HTTP ${res.status} (${contentType || "unknown"})`);
      }
      const data = await res.json();
      if (data && Array.isArray(data[0])) {
        const translated = data[0].map((item) => item[0]).join("").trim();
        if (translated) {
          this.translationCache.set(cacheKey, translated);
          return translated;
        }
      }
    } catch (err) {
      console.warn(`⚠️ [SEARCH TRANSLATE] Không thể dịch "${clean}": ${err.message}`);
    }

    const fallback = fallbackTranslateViToEn(clean);
    if (fallback && fallback !== cacheKey) {
      this.translationCache.set(cacheKey, fallback);
      return fallback;
    }
    return clean;
  }

  /**
   * Tính toán các sản phẩm tương tự nhất theo Cosine Similarity đa phương thức
   */
  getSimilarProducts(productId, limit = 6) {
    if (!this.ready || !productId) return [];

    const targetIdx = this.getRowIndex(productId);
    if (targetIdx < 0) return [];

    const targetOffset = targetIdx * this.vectorDim;
    const scores = [];

    for (let i = 0; i < this.totalRecords; i++) {
      if (i === targetIdx) continue;

      let dot = 0;
      const rowOffset = i * this.vectorDim;
      for (let d = 0; d < this.vectorDim; d++) {
        dot += this.vectors[targetOffset + d] * this.vectors[rowOffset + d];
      }
      scores.push({ id: this.getProductId(i), score: dot });
    }

    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, limit);
  }

  /**
   * Stage 2: Cross-Signal E-Commerce Reranker
   * Kết hợp Semantic Vector Similarity (50%) + Lexical Exact Match (35%) + Commercial Popularity (15%)
   * Kèm cơ chế phạt sai loại thiết bị (Device Mismatch Penalty).
   */
  rerankCandidates(englishQuery, candidates, topK = 20) {
    if (!candidates || candidates.length === 0) return [];

    const queryLower = englishQuery.toLowerCase().trim();
    const stopWords = new Set(["for", "the", "and", "with", "in", "on", "of", "to", "a", "an", "color", "colored"]);
    const rawWords = queryLower
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2 && !stopWords.has(w));

    const queryColors = rawWords.filter((w) => COLOR_TERMS.has(w));
    const isPhoneQuery = rawWords.some((w) => ["phone", "mobile", "smartphone", "iphone", "samsung", "oppo"].includes(w));
    const mismatchedDevices = ["ipad", "tablet", "laptop", "macbook", "notebook", "sleeve", "kindle"];

    const scored = candidates.map((item) => {
      const meta = this.getMetadataById(item.id);
      const titleLower = (meta?.title || "").toLowerCase();
      const titleTokens = new Set(titleLower.split(/[^a-z0-9]+/).filter(Boolean));

      // 1. Điểm khớp từ vựng & đồng nghĩa ngành hàng (Lexical & Synonym Match với Word Boundary)
      let lexicalScore = 0;
      if (hasWordMatch(titleLower, queryLower)) {
        lexicalScore += 0.40;
      }
      let matches = 0;
      for (const w of rawWords) {
        const synonyms = expandWordWithSynonyms(w);
        if (synonyms.some((syn) => hasWordMatch(titleLower, syn))) {
          matches++;
        }
      }
      lexicalScore += (matches / Math.max(rawWords.length, 1)) * 0.60;

      // 2. Ưu tiên khớp màu sắc & phạt sai màu (Color Attribute Alignment)
      let colorBonus = 0;
      let colorPenalty = 0;
      if (queryColors.length > 0) {
        const hasRequestedColor = queryColors.some((c) => titleTokens.has(c) || titleLower.includes(c));
        if (hasRequestedColor) {
          colorBonus = 0.25;
        } else {
          // Kiểm tra xem tiêu đề có nêu rõ một màu khác xung đột không
          let hasConflictingColor = false;
          for (const colorTerm of COLOR_TERMS) {
            if (!queryColors.includes(colorTerm) && titleTokens.has(colorTerm)) {
              hasConflictingColor = true;
              break;
            }
          }
          colorPenalty = hasConflictingColor ? 0.30 : 0.12;
        }
      }

      // 3. Điểm thương mại (Commercial signals - chỉ làm tie-breaker nhẹ)
      const simulatedSold = ((item.id - 1) * 7) % 350;
      const popularityScore = Math.min(1.0, simulatedSold / 350);

      // 4. Phạt sai loại thiết bị nếu query nhắm vào điện thoại nhưng sản phẩm là iPad/Laptop
      let devicePenalty = 0;
      if (isPhoneQuery && mismatchedDevices.some((dev) => titleLower.includes(dev))) {
        devicePenalty = 0.25;
      }

      // 5. Công thức Reranking đa mục tiêu
      const finalScore =
        (item.score * 0.45) +
        (lexicalScore * 0.50) +
        (popularityScore * 0.05) +
        colorBonus -
        colorPenalty -
        devicePenalty;

      return {
        id: item.id,
        finalScore,
        semanticScore: item.score,
        lexicalScore,
        title: meta?.title,
      };
    });

    // Chỉ giữ sản phẩm có độ liên quan thực sự (khớp từ vựng/đồng nghĩa hoặc semantic >= 0.34)
    const relevant = scored.filter(
      (item) => item.lexicalScore > 0 || item.semanticScore >= 0.34
    );
    const pool = relevant.length > 0 ? relevant : scored.filter((item) => item.semanticScore >= 0.28);
    pool.sort((a, b) => b.finalScore - a.finalScore);
    return pool.slice(0, topK);
  }

  /**
   * Lấy vector embedding 2048d từ endpoint ngoài (Qwen3-VL /embed hoặc Lightweight Projection /embed)
   */
  async fetchQueryEmbedding(baseUrl, rawQuery, cachePrefix = "model", timeoutMs = 3000) {
    const cleanUrl = (baseUrl || "").replace(/\/+$/, "");
    if (!cleanUrl) return null;

    const cacheKey = `${cachePrefix}:${rawQuery.toLowerCase()}`;
    if (this.queryVectorCache.has(cacheKey)) {
      return this.queryVectorCache.get(cacheKey);
    }

    try {
      const res = await fetch(`${cleanUrl}/embed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: rawQuery }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;

      const data = await res.json();
      const rawVec = data?.vector;
      if (!Array.isArray(rawVec) || rawVec.length !== this.vectorDim) return null;

      const qVec = new Float32Array(this.vectorDim);
      let norm = 0;
      for (let d = 0; d < this.vectorDim; d++) {
        const val = Number(rawVec[d]) || 0;
        qVec[d] = val;
        norm += val * val;
      }
      norm = Math.sqrt(norm);
      if (norm > 0) {
        for (let d = 0; d < this.vectorDim; d++) qVec[d] /= norm;
      }

      if (this.queryVectorCache.size >= 500) {
        const oldestKey = this.queryVectorCache.keys().next().value;
        this.queryVectorCache.delete(oldestKey);
      }
      this.queryVectorCache.set(cacheKey, qVec);
      return qVec;
    } catch (err) {
      console.warn(`⚠️ [SEARCH EMBED:${cachePrefix}] /embed fallback (${err.message})`);
      return null;
    }
  }

  async getQueryEmbeddingFromModel(rawQuery) {
    return this.fetchQueryEmbedding(process.env.MODEL_INFERENCE_URL, rawQuery, "model", 3000);
  }

  async getQueryEmbeddingFromProjection(rawQuery) {
    return this.fetchQueryEmbedding(process.env.PROJECTION_SERVICE_URL, rawQuery, "projection", 2000);
  }

  /**
   * Pipeline Tìm kiếm 2 Giai đoạn:
   * Giai đoạn 0: Chuẩn hóa / Dịch từ khóa sang tiếng Anh để chấm điểm Lexical Rerank
   * Giai đoạn 1: Tạo Query Vector bằng Qwen3-VL /embed (ưu tiên) hoặc Anchor Centroid (fallback)
   * Giai đoạn 2: Tái xếp hạng chính xác bằng Multi-Signal Reranker (Reranking)
   */
  async search(keyword, limit = 20, options = {}) {
    if (!this.ready || !keyword || typeof keyword !== "string") return [];

    const mode = String(options.mode || process.env.SEARCH_MODE || "auto").toLowerCase();
    const enableRerank =
      options.rerank !== undefined
        ? String(options.rerank).toLowerCase() !== "false"
        : String(process.env.ENABLE_RERANK || "true").toLowerCase() !== "false";

    const cleanQuery = keyword.trim();
    if (!cleanQuery) return [];

    const englishQuery = await this.translateToEnglish(cleanQuery);
    const stopWords = new Set(["for", "the", "and", "with", "in", "on", "of", "to", "a", "an", "color", "colored"]);

    const words = Array.from(
      new Set(
        englishQuery
          .toLowerCase()
          .split(/[^a-z0-9\u00C0-\u1EF9]+/)
          .filter((w) => w.length >= 2 && !stopWords.has(w))
      )
    );

    // Ưu tiên gọi Qwen3-VL /embed hoặc Lightweight Projection (384 -> 2048)
    // Dùng englishQuery nếu dịch được sang tiếng Anh chuẩn hoặc cleanQuery nếu không
    const embedInput =
      englishQuery && englishQuery.toLowerCase() !== cleanQuery.toLowerCase()
        ? `${englishQuery} (${cleanQuery})`
        : cleanQuery;
    let qVec = null;
    if (mode === "projection") {
      qVec = await this.getQueryEmbeddingFromProjection(cleanQuery);
    } else if (mode === "model") {
      qVec = await this.getQueryEmbeddingFromModel(embedInput);
    } else if (mode !== "ram") {
      qVec = await this.getQueryEmbeddingFromModel(embedInput);
      if (!qVec) {
        qVec = await this.getQueryEmbeddingFromProjection(cleanQuery);
      }
    }

    // Fallback Stage 1B: Dựng Query Vector Centroid từ Anchor Items có ranh giới từ
    if (!qVec) {
      if (words.length === 0) return [];

      const anchors = [];
      for (let i = 0; i < this.totalRecords; i++) {
        const titleLower = (this.metadata[i]?.title || "").toLowerCase();
        let matches = 0;
        for (const w of words) {
          const synonyms = expandWordWithSynonyms(w);
          if (synonyms.some((syn) => hasWordMatch(titleLower, syn))) {
            matches++;
          }
        }
        if (matches > 0) {
          anchors.push({ idx: i, matches });
        }
      }

      if (anchors.length === 0) return [];

      anchors.sort((a, b) => b.matches - a.matches);
      const topAnchors = anchors.slice(0, 8);

      qVec = new Float32Array(this.vectorDim);
      for (const anchor of topAnchors) {
        const rowOffset = anchor.idx * this.vectorDim;
        for (let d = 0; d < this.vectorDim; d++) {
          qVec[d] += this.vectors[rowOffset + d];
        }
      }

      let norm = 0;
      for (let d = 0; d < this.vectorDim; d++) {
        norm += qVec[d] * qVec[d];
      }
      norm = Math.sqrt(norm);
      if (norm > 0) {
        for (let d = 0; d < this.vectorDim; d++) {
          qVec[d] /= norm;
        }
      }
    }

    // Giai đoạn 1 (Stage 1): Lấy Top ứng viên dựa trên Vector Cosine Similarity
    const recallK = Math.max(limit * 3, 36);
    const candidateScores = [];

    for (let i = 0; i < this.totalRecords; i++) {
      let dot = 0;
      const rowOffset = i * this.vectorDim;
      for (let d = 0; d < this.vectorDim; d++) {
        dot += qVec[d] * this.vectors[rowOffset + d];
      }
      candidateScores.push({ id: this.getProductId(i), score: dot });
    }

    candidateScores.sort((a, b) => b.score - a.score);
    const topCandidates = candidateScores.slice(0, recallK);

    if (!enableRerank) {
      return topCandidates.slice(0, limit).map((item) => ({
        id: item.id,
        finalScore: item.score,
        semanticScore: item.score,
        lexicalScore: 0,
        title: this.getMetadataById(item.id)?.title,
      }));
    }

    // Giai đoạn 2 (Stage 2): Chạy qua Reranker đa mục tiêu để xếp hạng chính xác nhất
    const rankedResults = this.rerankCandidates(englishQuery, topCandidates, limit);
    return rankedResults;
  }

  /**
   * Wrapper an toàn cho visual search (trả [] nếu MODEL_INFERENCE_URL chưa cấu hình hoặc lỗi mạng)
   */
  async searchByImageVector(imageBase64, limit = 24) {
    if (!this.ready || !imageBase64 || typeof imageBase64 !== "string") return [];
    const modelInferenceUrl = (process.env.MODEL_INFERENCE_URL || "").trim();
    if (!modelInferenceUrl) return [];

    try {
      return await this.searchByImage(imageBase64, "", limit);
    } catch (err) {
      console.warn(`⚠️ [VISUAL SEARCH] Model inference unreachable: ${err.message}`);
      return [];
    }
  }

  /**
   * Tìm kiếm trực tiếp bằng Hình ảnh thông qua Qwen3-VL Multimodal Inference (/embed-image)
   */
  async searchByImage(imageBase64, text = "", limit = 24) {
    if (!this.ready || !imageBase64) return [];

    const modelInferenceUrl = (process.env.MODEL_INFERENCE_URL || "").replace(/\/+$/, "");
    if (!modelInferenceUrl) {
      throw new Error("MODEL_INFERENCE_URL is not configured");
    }

    const res = await fetch(`${modelInferenceUrl}/embed-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64,
        ...(text && text.trim() ? { text: text.trim() } : {}),
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Qwen embed-image HTTP ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const rawVec = data?.vector;
    if (!Array.isArray(rawVec) || rawVec.length !== this.vectorDim) {
      throw new Error(
        `Invalid embedding dimension from Qwen (got ${rawVec?.length}, expected ${this.vectorDim})`
      );
    }

    const qVec = new Float32Array(this.vectorDim);
    let norm = 0;
    for (let d = 0; d < this.vectorDim; d++) {
      const val = Number(rawVec[d]) || 0;
      qVec[d] = val;
      norm += val * val;
    }
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let d = 0; d < this.vectorDim; d++) {
        qVec[d] /= norm;
      }
    }

    const scores = [];
    for (let i = 0; i < this.totalRecords; i++) {
      let dot = 0;
      const rowOffset = i * this.vectorDim;
      for (let d = 0; d < this.vectorDim; d++) {
        dot += qVec[d] * this.vectors[rowOffset + d];
      }
      scores.push({
        id: this.getProductId(i),
        score: dot,
        semanticScore: dot,
        title: this.metadata[i]?.title,
      });
    }

    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, Math.max(1, Number(limit) || 24));
  }

  /**
   * Đề xuất sản phẩm cá nhân hóa đa sở thích (Multi-Interest Round-Robin Interleaving)
   * Tổng hợp xen kẽ các danh mục/sản phẩm khách hàng đã xem, yêu thích, thêm giỏ hàng
   * thay vì gộp về một điểm duy nhất.
   */
  getRecommendationsByUserHistory(viewedProductIds, limit = 10, signalWeights = {}) {
    if (!this.ready || !Array.isArray(viewedProductIds) || viewedProductIds.length === 0) return [];

    const validAnchors = [];
    const seenIdx = new Set();
    for (const id of viewedProductIds) {
      const idx = this.getRowIndex(id);
      if (idx >= 0 && !seenIdx.has(idx)) {
        seenIdx.add(idx);
        const pid = this.getProductId(idx);
        const pos = validAnchors.length;
        const weight = Math.pow(0.85, pos) * (Number(signalWeights?.[pid]) || 1.0);
        validAnchors.push({ idx, pid, weight });
      }
      if (validAnchors.length >= 8) break;
    }

    if (validAnchors.length === 0) return [];

    const viewedSet = new Set(viewedProductIds.map(Number));
    const perAnchorPoolSize = Math.max(15, Math.ceil((limit * 2) / validAnchors.length) + 6);

    // 1. Tính danh sách sản phẩm liên quan nhất cho từng anchor riêng biệt
    const anchorLists = validAnchors.map((anchor) => {
      const anchorOffset = anchor.idx * this.vectorDim;
      const list = [];
      for (let i = 0; i < this.totalRecords; i++) {
        const pid = this.getProductId(i);
        if (viewedSet.has(pid)) continue;

        let dot = 0;
        const rowOffset = i * this.vectorDim;
        for (let d = 0; d < this.vectorDim; d++) {
          dot += this.vectors[anchorOffset + d] * this.vectors[rowOffset + d];
        }
        list.push({ id: pid, score: dot, weightedScore: dot * anchor.weight });
      }
      list.sort((a, b) => b.score - a.score);
      return list.slice(0, perAnchorPoolSize);
    });

    // 2. Trộn xen kẽ (Round-Robin Interleaving) giữa các nhóm sở thích để đảm bảo đa dạng
    const interleaved = [];
    const pickedIds = new Set();
    let round = 0;

    while (interleaved.length < limit) {
      let addedInRound = false;
      for (let a = 0; a < anchorLists.length; a++) {
        const list = anchorLists[a];
        while (list.length > 0 && pickedIds.has(list[0].id)) {
          list.shift();
        }
        if (list.length > 0) {
          const item = list.shift();
          pickedIds.add(item.id);
          interleaved.push({ id: item.id, score: item.weightedScore });
          addedInRound = true;
          if (interleaved.length >= limit) break;
        }
      }
      if (!addedInRound) break;
      round++;
      if (round > perAnchorPoolSize + 2) break;
    }

    return interleaved.slice(0, limit);
  }

  /**
   * Tính vector batch chuẩn hóa L2 từ mảng interactions (Weight + Time Decay)
   */
  computeBatchVector(interactions = [], options = {}) {
    if (!this.ready || !Array.isArray(interactions) || interactions.length === 0) {
      return { vector: null, anchorIds: [], totalWeight: 0 };
    }

    const now = Number(options.now) || Date.now();
    const lambdaPerHour = Number(options.lambdaPerHour ?? process.env.REC_TIME_DECAY_LAMBDA) || 0.03;
    const vec = new Float32Array(this.vectorDim);
    let totalWeight = 0;
    const anchorIds = [];

    for (const item of interactions.slice(0, 20)) {
      const pid = Number(item?.productId);
      const idx = this.getRowIndex(pid);
      if (idx < 0) continue;

      const w = EVENT_WEIGHTS[item.eventType] || Number(item.weight) || 1.0;
      const ts = Number(item.timestamp);
      const dtHours = ts > 0 ? Math.max(0, (now - ts) / 3600000) : 0;
      const decayWeight = w * Math.exp(-lambdaPerHour * dtHours);

      const rowOffset = idx * this.vectorDim;
      for (let d = 0; d < this.vectorDim; d++) {
        vec[d] += decayWeight * this.vectors[rowOffset + d];
      }
      totalWeight += decayWeight;
      anchorIds.push(pid);
    }

    if (totalWeight === 0) {
      return { vector: null, anchorIds: [], totalWeight: 0 };
    }

    let norm = 0;
    for (let d = 0; d < this.vectorDim; d++) {
      vec[d] /= totalWeight;
      norm += vec[d] * vec[d];
    }
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let d = 0; d < this.vectorDim; d++) {
        vec[d] /= norm;
      }
    }

    return { vector: vec, anchorIds, totalWeight };
  }

  /**
   * Streaming EMA V_user (8 KB / user):
   * V_user^(new) = Normalize((1 - gamma) * exp(-lambda * dt) * V_user^(old) + gamma * V_batch)
   */
  updateUserEmaVector(userId, interactions = [], options = {}) {
    if (!this.ready || !userId) return null;
    const key = String(userId);
    const now = Number(options.now) || Date.now();
    const gamma = Math.min(1, Math.max(0.05, Number(options.gamma ?? process.env.REC_EMA_GAMMA) || 0.35));
    const lambdaPerHour = Number(options.lambdaPerHour ?? process.env.REC_TIME_DECAY_LAMBDA) || 0.03;

    const { vector: batchVec, anchorIds } = this.computeBatchVector(interactions, { now, lambdaPerHour });
    if (!batchVec) return null;

    const existing = this.userEmaVectors.get(key);
    let nextVec = new Float32Array(this.vectorDim);
    let mergedAnchors = anchorIds;

    if (existing && existing.vector) {
      const dtHours = Math.max(0, (now - existing.updatedAt) / 3600000);
      const oldFactor = (1 - gamma) * Math.exp(-lambdaPerHour * dtHours);
      let norm = 0;
      for (let d = 0; d < this.vectorDim; d++) {
        const val = oldFactor * existing.vector[d] + gamma * batchVec[d];
        nextVec[d] = val;
        norm += val * val;
      }
      norm = Math.sqrt(norm);
      if (norm > 0) {
        for (let d = 0; d < this.vectorDim; d++) nextVec[d] /= norm;
      }
      mergedAnchors = Array.from(new Set([...anchorIds, ...(existing.anchorIds || [])])).slice(0, 20);
    } else {
      nextVec = batchVec;
    }

    // Giới hạn RAM tối đa 50.000 user (~400MB worst-case)
    if (this.userEmaVectors.size >= 50000 && !this.userEmaVectors.has(key)) {
      const oldestKey = this.userEmaVectors.keys().next().value;
      this.userEmaVectors.delete(oldestKey);
    }

    this.userEmaVectors.set(key, {
      vector: nextVec,
      updatedAt: now,
      anchorIds: mergedAnchors,
    });

    return {
      userId: key,
      updatedAt: now,
      dimension: this.vectorDim,
      hasPrevious: Boolean(existing),
      anchorCount: mergedAnchors.length,
    };
  }

  getUserEmaVector(userId) {
    if (!userId) return null;
    return this.userEmaVectors.get(String(userId)) || null;
  }

  clearUserEmaVector(userId) {
    if (!userId) return false;
    return this.userEmaVectors.delete(String(userId));
  }

  /**
   * Giai đoạn 1 & 2: Pipeline Gợi ý 2048-dim (Interaction Weight + Time Decay + Streaming EMA + Top-K + Filtering/Soft Penalty + Co-Purchase)
   * @param {Array<{productId: number, eventType?: string, weight?: number, timestamp?: number}>} interactions
   * @param {number} limit
   * @param {object} options
   */
  recommendWithBehaviorPipeline(interactions = [], limit = 10, options = {}) {
    if (!this.ready) return [];

    const now = Number(options.now) || Date.now();
    const lambdaPerHour = Number(options.lambdaPerHour ?? process.env.REC_TIME_DECAY_LAMBDA) || 0.03;
    const filterMode = String(options.filterMode || "hard").toLowerCase();
    const excludeInCart = options.excludeInCart !== false;
    const gamma = Math.min(1, Math.max(0.05, Number(options.gamma ?? process.env.REC_EMA_GAMMA) || 0.35));

    const { vector: batchVec, anchorIds: liveAnchors } = this.computeBatchVector(interactions, { now, lambdaPerHour });
    const emaEntry = options.userId ? this.getUserEmaVector(options.userId) : null;

    let userVec = null;
    let anchorIds = liveAnchors;

    if (emaEntry && emaEntry.vector && batchVec) {
      const dtHours = Math.max(0, (now - emaEntry.updatedAt) / 3600000);
      const oldFactor = (1 - gamma) * Math.exp(-lambdaPerHour * dtHours);
      userVec = new Float32Array(this.vectorDim);
      let norm = 0;
      for (let d = 0; d < this.vectorDim; d++) {
        const val = oldFactor * emaEntry.vector[d] + gamma * batchVec[d];
        userVec[d] = val;
        norm += val * val;
      }
      norm = Math.sqrt(norm);
      if (norm > 0) {
        for (let d = 0; d < this.vectorDim; d++) userVec[d] /= norm;
      }
      anchorIds = Array.from(new Set([...liveAnchors, ...(emaEntry.anchorIds || [])])).slice(0, 20);
    } else if (batchVec) {
      userVec = batchVec;
    } else if (emaEntry && emaEntry.vector) {
      userVec = emaEntry.vector;
      anchorIds = emaEntry.anchorIds || [];
    }

    if (!userVec) return [];

    const purchasedSet = new Set((options.purchasedIds || []).map(Number));
    const softPurchasedSet = new Set((options.softPurchasedIds || []).map(Number));
    const viewedOftenSet = new Set((options.viewedOftenIds || []).map(Number));
    const inCartSet = new Set((options.inCartIds || []).map(Number));

    // Stage 1: Truy xuất Top-K rộng (tối thiểu 50 ứng viên)
    const candidates = [];
    for (let i = 0; i < this.totalRecords; i++) {
      const pid = this.getProductId(i);
      if (filterMode === "hard" && purchasedSet.has(pid)) continue;
      if (excludeInCart && inCartSet.has(pid)) continue;

      let cosine = 0;
      const rowOffset = i * this.vectorDim;
      for (let d = 0; d < this.vectorDim; d++) {
        cosine += userVec[d] * this.vectors[rowOffset + d];
      }
      candidates.push({ id: pid, cosine });
    }

    candidates.sort((a, b) => b.cosine - a.cosine);
    const poolSize = Math.max(50, (Number(limit) || 10) * 5);
    const topCandidates = candidates.slice(0, poolSize);

    // Stage 2: Soft Penalty + Co-Purchase + GNN (LightGCN / Inductive GraphSAGE)
    const coMap = this.coPurchaseMap instanceof Map ? this.coPurchaseMap : null;
    const hasCoPurchase = Boolean(coMap && coMap.size > 0);
    const liveGnnUserVec = gnnService.ready
      ? gnnService.getLiveUserVector(options.userId, interactions, gamma)
      : null;
    const hasGnn = Boolean(liveGnnUserVec);

    const reranked = topCandidates.map((cand) => {
      let coScore = 0;
      if (hasCoPurchase) {
        for (const srcId of anchorIds) {
          const s = coMap.get(srcId)?.get(cand.id) || 0;
          if (s > coScore) coScore = s;
        }
      }

      const gnnScore = hasGnn ? gnnService.scoreItem(liveGnnUserVec, cand.id) : 0;

      let penalty = 1.0;
      if (softPurchasedSet.has(cand.id) || (filterMode === "soft" && purchasedSet.has(cand.id))) {
        penalty = 0.2;
      } else if (viewedOftenSet.has(cand.id)) {
        penalty = 0.5;
      }

      let baseScore = cand.cosine;
      if (hasGnn && hasCoPurchase) {
        baseScore = 0.5 * cand.cosine + 0.35 * gnnScore + 0.15 * coScore;
      } else if (hasGnn) {
        baseScore = 0.6 * cand.cosine + 0.4 * gnnScore;
      } else if (hasCoPurchase) {
        baseScore = 0.7 * cand.cosine + 0.3 * coScore;
      }
      const score = baseScore * penalty;

      return {
        id: cand.id,
        score,
        cosine: cand.cosine,
        gnnScore,
        coPurchase: coScore,
        penalty,
      };
    });

    reranked.sort((a, b) => b.score - a.score);
    return reranked.slice(0, Math.max(1, Number(limit) || 10));
  }
}

const vectorSearchEngine = new VectorSearchEngine();
export default vectorSearchEngine;
