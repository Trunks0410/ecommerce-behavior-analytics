import axios from "axios";

/**
 * Vector Search Client dành cho Ecommerce Main Platform
 * Toàn bộ logic nạp vector, cosine similarity và reranking đã được tách
 * hoàn toàn sang Analytics & Search Microservice (Port 8088).
 */
class VectorSearchClient {
  constructor() {
    this.serviceUrl = (
      process.env.ANALYTICS_SERVICE_URL ||
      process.env.VECTOR_SERVICE_URL ||
      "http://localhost:8088"
    ).replace(/\/+$/, "");

    this.timeoutMs = Number(process.env.ANALYTICS_SERVICE_TIMEOUT_MS) || 45000;
    this.isAvailable = false;
    this.lastHealthCheck = null;
    this._healthRetryTimer = null;
  }

  getMode() {
    return "microservice";
  }

  async setMode(mode) {
    return this.getStatus();
  }

  /**
   * Kiểm tra tình trạng kết nối tới Analytics & Search Service
   */
  async checkServiceHealth() {
    try {
      const response = await axios.get(`${this.serviceUrl}/health`, {
        timeout: 3000,
      });

      if (response.status === 200 && response.data?.status === "UP") {
        this.isAvailable = true;
        this.lastHealthCheck = Date.now();
        if (this._healthRetryTimer) {
          clearTimeout(this._healthRetryTimer);
          this._healthRetryTimer = null;
        }
        console.log(
          `✅ [SEARCH CLIENT] Đã kết nối tới Analytics & Search Microservice (${this.serviceUrl}) | Model: ${
            response.data.model || "Multimodal Vector Model"
          } | Vectors: ${response.data.total_vectors ?? "N/A"}`
        );
        return true;
      }
    } catch (error) {
      this.isAvailable = false;
      this.lastHealthCheck = Date.now();
      console.warn(
        `⚠️ [SEARCH CLIENT] Chưa kết nối được tới Analytics & Search Service (${this.serviceUrl}): ${error.message}. Sẽ tự động thử kết nối lại sau 10 giây.`
      );
      if (!this._healthRetryTimer) {
        this._healthRetryTimer = setTimeout(() => {
          this._healthRetryTimer = null;
          void this.checkServiceHealth();
        }, 10000);
        this._healthRetryTimer.unref?.();
      }
    }
    return false;
  }

  init() {
    void this.checkServiceHealth();
  }

  isReady() {
    if (!this.isAvailable && (!this.lastHealthCheck || Date.now() - this.lastHealthCheck > 10000)) {
      void this.checkServiceHealth();
    }
    return this.isAvailable;
  }

  async getStatus() {
    try {
      const response = await axios.get(`${this.serviceUrl}/health`, {
        timeout: 3000,
      });
      const ready = response.data?.status === "UP";
      this.isAvailable = ready;
      this.lastHealthCheck = Date.now();
      return {
        mode: "microservice",
        ready,
        serviceUrl: this.serviceUrl,
        ...response.data,
      };
    } catch (error) {
      this.isAvailable = false;
      this.lastHealthCheck = Date.now();
      return {
        mode: "microservice",
        ready: false,
        serviceUrl: this.serviceUrl,
        error: error.message,
      };
    }
  }

  /**
   * Gửi từ khóa sang Analytics Service để tìm kiếm bằng Vector & Reranker
   * @param {string} keyword
   * @param {number} limit
   * @returns {Promise<number[]>}
   */
  async searchProductsBySemantic(keyword, limit = 20) {
    if (!keyword || typeof keyword !== "string") return [];

    try {
      const response = await axios.get(`${this.serviceUrl}/api/v1/search/search`, {
        params: { query: keyword, limit },
        timeout: this.timeoutMs,
      });

      if (Array.isArray(response.data?.productIds)) {
        return response.data.productIds;
      }
    } catch (error) {
      console.warn(
        `⚠️ [SEARCH CLIENT] Lỗi gọi Analytics Search API (${error.message}). Tự động fallback sang SQL LIKE.`
      );
    }
    return [];
  }

  /**
   * Lấy danh sách ID sản phẩm tương tự từ Analytics Service
   * @param {number} productId
   * @param {number} limit
   * @returns {Promise<number[]>}
   */
  async getSimilarProductIds(productId, limit = 6) {
    if (!productId) return [];

    try {
      const response = await axios.get(
        `${this.serviceUrl}/api/v1/search/similar/${productId}`,
        {
          params: { limit },
          timeout: this.timeoutMs,
        }
      );

      if (Array.isArray(response.data?.productIds)) {
        return response.data.productIds;
      }
    } catch (error) {
      console.warn(
        `⚠️ [SEARCH CLIENT] Lỗi lấy sản phẩm tương tự từ Analytics Service (${error.message}).`
      );
    }
    return [];
  }

  /**
   * Đề xuất sản phẩm theo hành vi người dùng từ Analytics Service
   * Hỗ trợ cả mảng ID cũ lẫn payload pipeline đầy đủ (interactions, purchasedIds, inCartIds...)
   * @param {number[]|object} input
   * @param {number} limit
   * @param {object} signalWeights
   * @returns {Promise<number[]>}
   */
  async getRecommendationsByUserHistory(input, limit = 10, signalWeights = {}) {
    const isPayloadObj = input && !Array.isArray(input) && typeof input === "object";
    const payload = isPayloadObj
      ? { ...input, limit }
      : { viewedProductIds: input, limit, signalWeights };

    const hasInteractions =
      Array.isArray(payload.interactions) && payload.interactions.length > 0;
    const hasViewed =
      Array.isArray(payload.viewedProductIds) && payload.viewedProductIds.length > 0;

    if (!hasInteractions && !hasViewed) return [];

    try {
      const response = await axios.post(
        `${this.serviceUrl}/api/v1/search/user-history`,
        payload,
        { timeout: this.timeoutMs }
      );

      if (Array.isArray(response.data?.productIds)) {
        return response.data.productIds;
      }
    } catch (error) {
      console.warn(
        `⚠️ [SEARCH CLIENT] Lỗi lấy đề xuất cá nhân hóa từ Analytics Service (${error.message}).`
      );
    }
    return [];
  }

  /**
   * Báo cho Analytics Service cập nhật vector sản phẩm
   * @param {number} productId
   */
  async upsertProductVector(productId) {
    const safeProductId = Number.parseInt(String(productId), 10);
    if (!Number.isInteger(safeProductId) || safeProductId <= 0) return null;

    try {
      const response = await axios.post(
        `${this.serviceUrl}/api/v1/vector/upsert/${encodeURIComponent(String(safeProductId))}`,
        {},
        { timeout: 10000 }
      );
      return response.data;
    } catch (error) {
      return null;
    }
  }

  /**
   * Báo cho Analytics Service xóa vector sản phẩm
   * @param {number} productId
   */
  async deleteProductVector(productId) {
    const safeProductId = Number.parseInt(String(productId), 10);
    if (!Number.isInteger(safeProductId) || safeProductId <= 0) return null;

    try {
      const response = await axios.delete(
        `${this.serviceUrl}/api/v1/vector/${encodeURIComponent(String(safeProductId))}`,
        { timeout: 10000 }
      );
      return response.data;
    } catch (error) {
      return null;
    }
  }

  /**
   * Đồng bộ ma trận mua kèm Co-Purchase sang Analytics Service
   * @param {Record<number, Record<number, number>>} matrix
   */
  async syncCoPurchaseMatrix(matrix) {
    try {
      const response = await axios.post(
        `${this.serviceUrl}/api/v1/recommendations/co-purchase-sync`,
        { matrix, persist: true },
        { timeout: 30000 }
      );
      return response.data;
    } catch (error) {
      console.warn(`⚠️ [SEARCH CLIENT] Lỗi đồng bộ Co-Purchase: ${error.message}`);
      return null;
    }
  }

  /**
   * Gửi batch tương tác sang Analytics Service để cập nhật Streaming EMA V_user
   */
  async updateUserEma(userId, interactions = []) {
    if (!userId || !Array.isArray(interactions) || interactions.length === 0) return null;
    try {
      const response = await axios.post(
        `${this.serviceUrl}/api/v1/recommendations/ema-update`,
        { userId, interactions },
        { timeout: 10000 }
      );
      return response.data;
    } catch (error) {
      console.warn(`⚠️ [SEARCH CLIENT] Lỗi cập nhật Streaming EMA: ${error.message}`);
      return null;
    }
  }

  /**
   * Yêu cầu Analytics Service đồng bộ vector từ Database
   */
  async syncDatabaseVectors() {
    try {
      const response = await axios.post(
        `${this.serviceUrl}/api/v1/vector/sync-db`,
        {},
        { timeout: 60000 }
      );
      return response.data;
    } catch (error) {
      console.warn(`⚠️ [SEARCH CLIENT] Lỗi gửi yêu cầu đồng bộ vector: ${error.message}`);
      return null;
    }
  }
}

const vectorSearchClient = new VectorSearchClient();
export default vectorSearchClient;
