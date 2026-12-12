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
