declare global {
  interface Window {
    __ENV__?: Record<string, string | undefined>;
  }
}

/**
 * Đọc biến môi trường theo thứ tự ưu tiên:
 * 1. Runtime config từ /env-config.js (sinh ra từ file env trên server khi container khởi động)
 * 2. Build-time Vite env (import.meta.env - dùng khi dev local)
 * 3. Giá trị mặc định fallback
 */
export function getEnv(key: string, fallback = ""): string {
  if (typeof window !== "undefined" && window.__ENV__) {
    const runtimeVal = window.__ENV__[key];
    if (typeof runtimeVal === "string" && runtimeVal.trim() !== "") {
      return runtimeVal.trim();
    }
  }

  const buildVal = (import.meta.env as Record<string, string | undefined>)?.[key];
  if (typeof buildVal === "string" && buildVal.trim() !== "") {
    return buildVal.trim();
  }

  return fallback;
}

/**
 * Xác định ứng dụng đang chạy ở chế độ Cổng Quản trị độc lập (admin.meemart.click hoặc VITE_APP_MODE=admin)
 */
export function isAdminPortal(): boolean {
  if (import.meta.env.MODE === "admin") {
    return true;
  }
  if (getEnv("VITE_APP_MODE").toLowerCase() === "admin") {
    return true;
  }
  if (typeof window !== "undefined") {
    return window.location.hostname.toLowerCase().startsWith("admin.");
  }
  return false;
}

function normalizePortalUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const protocol = typeof window !== "undefined" ? window.location.protocol : "http:";
  return `${protocol}//${trimmed.replace(/^\/+/, "")}`;
}

export function getAdminPortalUrl(): string {
  const configured = normalizePortalUrl(getEnv("VITE_ADMIN_URL"));
  if (configured) return configured;
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      const rootDomain = hostname.replace(/^(www|admin)\./i, "");
      return `${protocol}//admin.${rootDomain}`;
    }
  }
  return "http://localhost:5176";
}

export function getStorefrontUrl(): string {
  const configured = normalizePortalUrl(getEnv("VITE_ECOMMERCE_URL"));
  if (configured) return configured;
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      const rootDomain = hostname.replace(/^admin\./i, "");
      return `${protocol}//${rootDomain}`;
    }
  }
  return "http://localhost:5173";
}

export function getShipperPortalUrl(): string {
  const configured = normalizePortalUrl(getEnv("VITE_SHIPPER_PORTAL_URL"));
  if (configured) return configured;
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      const rootDomain = hostname.replace(/^(www|admin)\./i, "");
      return `${protocol}//ute-express.${rootDomain}`;
    }
  }
  return "http://localhost:5174";
}

export function getAnalyticsPortalUrl(): string {
  const configured = normalizePortalUrl(getEnv("VITE_ANALYTICS_URL"));
  if (configured) return configured;
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      const rootDomain = hostname.replace(/^(www|admin)\./i, "");
      return `${protocol}//analytics.${rootDomain}`;
    }
  }
  return "http://localhost:5175";
}

export function getApiBaseUrl(): string {
  return getEnv("VITE_API_BASE_URL", "http://localhost:8080").replace(/\/+$/, "");
}
