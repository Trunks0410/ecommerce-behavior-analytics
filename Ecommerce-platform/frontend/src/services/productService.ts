import {
  Product,
  ProductFilters,
  ProductListResponse,
} from "@/shared/types/product.types";
import { axiosClient, publicAxios } from "@/shared/api/axiosClient";

const productService = {
  // Lấy danh sách sản phẩm với bộ lọc
  getProducts: async (filters: ProductFilters) => {
    // Lọc bỏ các tham số undefined/null
    const cleanFilters = Object.fromEntries(
      Object.entries(filters).filter(([_, v]) => v != null),
    );
    const response = await publicAxios.get("/products", {
      params: cleanFilters,
    });
    return response.data.data as ProductListResponse;
  },

  // Gợi ý tìm kiếm nhanh (Autocomplete)
  getProductSuggestions: async (q: string, limit = 6) => {
    const response = await publicAxios.get("/products/suggestions", {
      params: { q, limit },
    });
    return response.data.data as { products: Product[]; total: number };
  },

  // Lấy chi tiết sản phẩm
  getProductBySlug: async (slug: string) => {
    const response = await publicAxios.get(`/products/${slug}`);
    return response.data.data as Product;
  },

  // Lấy sản phẩm nổi bật
  getFeaturedProducts: async (limit = 10) => {
    const response = await publicAxios.get("/products/featured", {
      params: { limit },
    });
    return response.data.data as Product[];
  },

  // Lấy sản phẩm mới nhất
  getNewestProducts: async (limit = 10) => {
    const response = await publicAxios.get("/products/newest", {
      params: { limit },
    });
    return response.data.data as Product[];
  },

  // Lấy sản phẩm bán chạy nhất
  getBestSellerProducts: async (limit = 10) => {
    const response = await publicAxios.get("/products/best-sellers", {
      params: { limit },
    });
    return response.data.data as Product[];
  },

  // Lấy sản phẩm xem nhiều nhất
  getMostViewedProducts: async (limit = 10) => {
    const response = await publicAxios.get("/products/most-viewed", {
      params: { limit },
    });
    return response.data.data as Product[];
  },

  // Lấy sản phẩm tương tự
  getSimilarProducts: async (slug: string) => {
    const response = await publicAxios.get(`/products/${slug}/similar`);
    return response.data.data as Product[];
  },

  // Lấy key lưu lịch sử xem theo từng user (tránh rò rỉ dữ liệu giữa các tài khoản & khách)
  getRecentViewedStorageKey: (userId?: number | string | null): string =>
    userId ? `meemart_recent_viewed_ids_user_${userId}` : "meemart_recent_viewed_ids_guest",

  getRecentViewedItemsStorageKey: (userId?: number | string | null): string =>
    userId ? `meemart_recent_viewed_items_user_${userId}` : "meemart_recent_viewed_items_guest",

  // Lấy danh sách sản phẩm đã xem gần đây từ localStorage (tối đa 100 sản phẩm, mới nhất đứng đầu)
  getRecentViewedItems: (userId?: number | string | null): any[] => {
    try {
      const key = productService.getRecentViewedItemsStorageKey(userId);
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
    } catch {
      return [];
    }
  },

  // Ghi nhận sản phẩm vào localStorage (xóa bản ghi cũ nếu trùng, đưa lên đầu, giới hạn tối đa 100 sản phẩm)
  recordRecentViewedItem: (product: any, userId?: number | string | null): any[] => {
    const idNum = Number(product?.id);
    if (!Number.isFinite(idNum) || idNum <= 0) return [];

    const imageUrl =
      product?.images?.[0]?.image_url ||
      product?.thumbnail ||
      product?.image_url ||
      "/placeholder.jpg";

    const entry = {
      id: idNum,
      product_id: idNum,
      viewed_at: new Date().toISOString(),
      product: {
        id: idNum,
        slug: product?.slug || String(idNum),
        name: product?.name || "",
        price: Number(product?.price || 0),
        sale_price: product?.sale_price ? Number(product.sale_price) : null,
        images: [{ image_url: imageUrl, is_primary: true }],
        thumbnail: imageUrl,
        category: product?.category || (product?.category_name ? { name: product.category_name } : undefined),
        rating: Number(product?.rating_average || product?.rating || 5.0),
        sold_count: Number(product?.sold_count || 0),
      },
    };

    try {
      const itemsKey = productService.getRecentViewedItemsStorageKey(userId);
      const existing = productService.getRecentViewedItems(userId).filter(
        (item: any) => Number(item?.product_id || item?.id) !== idNum,
      );
      const updated = [entry, ...existing].slice(0, 100);
      try {
        localStorage.setItem(itemsKey, JSON.stringify(updated));
      } catch {
        // Fallback nếu vượt quá dung lượng localStorage: giữ 50 sản phẩm gần nhất
        localStorage.setItem(itemsKey, JSON.stringify(updated.slice(0, 50)));
      }

      const idsKey = productService.getRecentViewedStorageKey(userId);
      const existingIds = productService.getRecentViewedIds(userId).filter((id) => id !== idNum);
      localStorage.setItem(idsKey, JSON.stringify([idNum, ...existingIds].slice(0, 100)));
      return updated;
    } catch {
      return [];
    }
  },

  // Lấy lịch sử ID sản phẩm vừa xem gần đây trong trình duyệt theo đúng tài khoản
  getRecentViewedIds: (userId?: number | string | null): number[] => {
    try {
      const key = productService.getRecentViewedStorageKey(userId);
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map(Number).filter((n) => !Number.isNaN(n) && n > 0).slice(0, 100)
        : [];
    } catch {
      return [];
    }
  },

  // Lấy sản phẩm cá nhân hóa theo lịch sử xem (UserViewedProduct + viewedIds của đúng user)
  getRecommendedProducts: async (limit: number = 12, userId?: number | string | null) => {
    const viewedIds = productService.getRecentViewedIds(userId);
    const params: Record<string, any> = { limit };
    if (viewedIds.length > 0) {
      params.viewedIds = viewedIds.join(",");
    }
    if (userId) {
      try {
        const response = await axiosClient.get("/products/recommendations", { params });
        return response.data.data as Product[];
      } catch {
        // Fallback nếu token hết hạn
      }
    }
    const response = await publicAxios.get("/products/recommendations", { params });
    return response.data.data as Product[];
  },

  // Toggle Favorite
  toggleFavorite: async (productId: number) => {
    const response = await axiosClient.post(`/products/${productId}/favorite`);
    return response.data;
  },

  getBehaviorSessionId: (): string => {
    try {
      const key = "meemart_behavior_session_id";
      let sid = sessionStorage.getItem(key);
      if (!sid) {
        const randBytes = new Uint8Array(6);
        globalThis.crypto.getRandomValues(randBytes);
        const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, "0")).join("");
        sid = `sess_${Date.now()}_${randHex}`;
        sessionStorage.setItem(key, sid);
      }
      return sid;
    } catch {
      return "sess_fallback";
    }
  },

  // Record Behavior (click_item = 1.5, view_item > 5s = 1.0)
  recordBehavior: async (
    productId: number,
    eventType: "view_item" | "click_item" | "wishlist" | "add_to_cart" | "purchase",
    userId?: number | string | null,
    meta?: Record<string, any>
  ) => {
    const idNum = Number(productId);
    if (!Number.isFinite(idNum) || idNum <= 0) return null;

    if (eventType === "view_item" || eventType === "click_item") {
      try {
        const key = productService.getRecentViewedStorageKey(userId);
        const current = productService.getRecentViewedIds(userId).filter((id) => id !== idNum);
        localStorage.setItem(key, JSON.stringify([idNum, ...current].slice(0, 100)));
      } catch {
        // ignore storage errors
      }
    }

    const sessionId = productService.getBehaviorSessionId();
    const payload = {
      productId: idNum,
      eventType,
      timestamp: Date.now(),
      sessionId,
      meta,
    };

    try {
      const response = await axiosClient.post("/products/behavior", payload, {
        headers: { "X-Session-Id": sessionId },
      });
      return response.data;
    } catch {
      try {
        const response = await publicAxios.post("/products/behavior", payload, {
          headers: { "X-Session-Id": sessionId },
        });
        return response.data;
      } catch {
        return null;
      }
    }
  },

  // Flush RAM buffer trên backend khi người dùng ẩn/đóng tab (navigator.sendBeacon)
  flushBehaviorBeacon: () => {
    if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return;
    try {
      const baseUrl = ((typeof window !== "undefined" && window.__ENV__?.VITE_API_BASE_URL) || import.meta.env.VITE_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
      const sessionId = productService.getBehaviorSessionId();
      const blob = new Blob([JSON.stringify({ sessionId, flush: true })], {
        type: "application/json",
      });
      navigator.sendBeacon(`${baseUrl}/products/behavior`, blob);
    } catch {
      // ignore beacon errors
    }
  },

  // Record View (gửi ngay lên /products/:id/view để lưu user_viewed_products tối đa 100 sản phẩm)
  recordView: async (productId: number, userId?: number | string | null) => {
    const idNum = Number(productId);
    if (!Number.isFinite(idNum) || idNum <= 0) return null;
    const sessionId = productService.getBehaviorSessionId();
    try {
      if (userId) {
        const res = await axiosClient.post(
          `/products/${idNum}/view`,
          { sessionId },
          { headers: { "X-Session-Id": sessionId } },
        );
        return res.data;
      }
      const res = await publicAxios.post(
        `/products/${idNum}/view`,
        { sessionId },
        { headers: { "X-Session-Id": sessionId } },
      );
      return res.data;
    } catch {
      return productService.recordBehavior(idNum, "view_item", userId);
    }
  },
};

export default productService;
