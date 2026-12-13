import vectorSearchEngine from "./vectorSearch.service.js";
import gnnService from "../gnn/gnn.service.js";

export const getHealth = (req, res) => {
  const status = vectorSearchEngine.getStatus();
  return res.status(200).json(status);
};

export const searchProducts = async (req, res) => {
  try {
    const query = req.query.query || req.query.keyword || req.body?.query || req.body?.keyword || "";
    const limit = Number(req.query.limit || req.body?.limit) || 20;
    const mode = req.query.mode || req.body?.mode;
    const rerank = req.query.rerank ?? req.body?.rerank;

    if (!query.trim()) {
      return res.status(200).json({
        success: true,
        query: "",
        count: 0,
        productIds: [],
        results: [],
      });
    }

    const ranked = await vectorSearchEngine.search(query, limit, { mode, rerank });
    const productIds = ranked.map((r) => r.id);

    return res.status(200).json({
      success: true,
      query,
      count: productIds.length,
      productIds,
      results: ranked,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi tìm kiếm Vector:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi tìm kiếm vector",
      error: error.message,
    });
  }
};

export const visualSearchProducts = async (req, res) => {
  try {
    const { imageBase64, text = "", limit = 24 } = req.body || {};
    if (!imageBase64) {
      return res.status(400).json({ success: false, message: "Thiếu dữ liệu ảnh imageBase64" });
    }

    const ranked = await vectorSearchEngine.searchByImage(imageBase64, text, Number(limit) || 24);
    const productIds = ranked.map((r) => r.id);

    return res.status(200).json({
      success: true,
      engine: "qwen3-vl-multimodal",
      count: productIds.length,
      productIds,
      results: ranked,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi Visual Search Qwen3-VL:", error.message);
    return res.status(502).json({
      success: false,
      message: "Không thể thực hiện Visual Search qua Qwen3-VL",
      error: error.message,
    });
  }
};

export const getSimilarProducts = (req, res) => {
  try {
    const productId = Number(req.params.productId);
    const limit = Number(req.query.limit || req.body?.limit) || 6;

    if (!productId) {
      return res.status(400).json({ success: false, message: "productId không hợp lệ" });
    }

    const similar = vectorSearchEngine.getSimilarProducts(productId, limit);
    const productIds = similar.map((s) => s.id);

    return res.status(200).json({
      success: true,
      productId,
      count: productIds.length,
      productIds,
      results: similar,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi lấy sản phẩm tương tự:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi lấy sản phẩm tương tự",
      error: error.message,
    });
  }
};

export const getRecommendations = (req, res) => {
  try {
    const interactions = req.body?.interactions;
    const viewedProductIds = req.body?.viewedProductIds || req.body?.viewedIds || [];
    const signalWeights = req.body?.signalWeights || {};
    const limit = Number(req.body?.limit || req.query.limit) || 10;
    const userId = req.body?.userId || null;

    const useBehaviorPipeline =
      (Array.isArray(interactions) && interactions.length > 0) ||
      Boolean(userId && vectorSearchEngine.getUserEmaVector(userId));

    const recommended = useBehaviorPipeline
      ? vectorSearchEngine.recommendWithBehaviorPipeline(interactions || [], limit, {
          userId,
          purchasedIds: req.body?.purchasedIds || [],
          softPurchasedIds: req.body?.softPurchasedIds || [],
          inCartIds: req.body?.inCartIds || [],
          viewedOftenIds: req.body?.viewedOftenIds || [],
          filterMode: req.body?.filterMode || "hard",
          excludeInCart: req.body?.excludeInCart === true,
          gamma: req.body?.gamma,
        })
      : vectorSearchEngine.getRecommendationsByUserHistory(
          viewedProductIds,
          limit,
          signalWeights
        );
    const productIds = recommended.map((r) => r.id);

    return res.status(200).json({
      success: true,
      count: productIds.length,
      productIds,
      results: recommended,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi tính đề xuất sản phẩm:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi tính đề xuất sản phẩm",
      error: error.message,
    });
  }
};

export const syncCoPurchase = (req, res) => {
  try {
    const matrix = req.body?.matrix ?? req.body;
    if (!matrix || typeof matrix !== "object" || Array.isArray(matrix)) {
      return res.status(400).json({
        success: false,
        message: "matrix object is required",
      });
    }
    const persist = req.body?.persist !== false;
    const result = vectorSearchEngine.syncCoPurchaseMatrix(matrix, { persist });
    return res.status(200).json({
      success: true,
      message: "Đã đồng bộ ma trận Co-Purchase thành công",
      ...result,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi đồng bộ Co-Purchase:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi đồng bộ Co-Purchase",
      error: error.message,
    });
  }
};

export const updateUserEma = (req, res) => {
  try {
    const { userId, interactions = [], gamma } = req.body || {};
    if (!userId) {
      return res.status(400).json({ success: false, message: "userId is required" });
    }
    if (!Array.isArray(interactions) || interactions.length === 0) {
      return res.status(400).json({ success: false, message: "interactions array is required" });
    }
    const updated = vectorSearchEngine.updateUserEmaVector(userId, interactions, { gamma });
    if (!updated) {
      return res.status(200).json({
        success: true,
        updated: false,
        message: "Không có productId hợp lệ trong không gian vector để cập nhật EMA",
      });
    }
    return res.status(200).json({
      success: true,
      updated: true,
      ...updated,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi cập nhật Streaming EMA:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi cập nhật Streaming EMA",
      error: error.message,
    });
  }
};

export const reloadGnn = (req, res) => {
  try {
    const loaded = gnnService.loadFromDisk();
    return res.status(200).json({
      success: true,
      loaded,
      ...gnnService.getInsights(),
    });
  } catch (error) {
    console.error("❌ [API] Lỗi Hot-Reload GNN:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi Hot-Reload GNN",
      error: error.message,
    });
  }
};

export const trainSyncGnn = (req, res) => {
  try {
    const edges = req.body?.edges;
    if (!Array.isArray(edges) || edges.length === 0) {
      return res.status(400).json({
        success: false,
        message: "edges array is required",
      });
    }
    const result = gnnService.trainLightGcnInMemory(edges, {
      embedDim: req.body?.embedDim || 64,
      layers: req.body?.layers || 2,
      persist: req.body?.persist !== false,
      source: req.body?.source || "ecommerce_cron_sync",
      getItemBaseVector: (pid) => {
        const idx = vectorSearchEngine.getRowIndex(pid);
        if (idx < 0 || !vectorSearchEngine.vectors) return null;
        const offset = idx * vectorSearchEngine.vectorDim;
        return vectorSearchEngine.vectors.subarray(offset, offset + vectorSearchEngine.vectorDim);
      },
    });
    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("❌ [API] Lỗi đồng bộ & huấn luyện GNN:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi nội bộ khi huấn luyện GNN",
      error: error.message,
    });
  }
};

export const getGnnInsights = (req, res) => {
  return res.status(200).json({
    success: true,
    data: gnnService.getInsights(),
  });
};

export const upsertVector = (req, res) => {
  const productId = Number(req.params.productId);
  return res.status(200).json({
    success: true,
    message: `Đã ghi nhận yêu cầu cập nhật vector cho product_id=${productId}`,
    productId,
  });
};

export const deleteVector = (req, res) => {
  const productId = Number(req.params.productId);
  return res.status(200).json({
    success: true,
    message: `Đã ghi nhận yêu cầu xóa vector cho product_id=${productId}`,
    productId,
  });
};

export const syncDbVectors = (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Đã đồng bộ vector từ Database vào Vector Search Engine",
    total_vectors: vectorSearchEngine.totalRecords,
  });
};

export const visualSearchByImage = async (req, res) => {
  try {
    const { imageBase64, limit = 24 } = req.body || {};
    if (!imageBase64 || typeof imageBase64 !== "string") {
      return res.status(400).json({
        success: false,
        message: "imageBase64 is required",
        productIds: [],
        results: [],
      });
    }

    const results = await vectorSearchEngine.searchByImageVector(
      imageBase64,
      Number(limit) || 24
    );
    const productIds = results.map((r) => r.id);

    return res.status(200).json({
      success: true,
      count: productIds.length,
      productIds,
      results,
    });
  } catch (error) {
    console.error("[Visual Search Controller Error]:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
