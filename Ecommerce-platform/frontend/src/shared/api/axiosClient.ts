import axios from "axios";
import { getEnv } from "@/shared/config/env";

const BASE_URL = getEnv("VITE_API_BASE_URL", "http://localhost:8080");

export const publicAxios = axios.create({
  baseURL: BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

publicAxios.interceptors.request.use((config) => {
  const currentLang = typeof window !== "undefined" ? window.localStorage.getItem("meemart_language") || "vi" : "vi";
  config.headers["Accept-Language"] = currentLang;
  return config;
});

export const axiosClient = axios.create({
  baseURL: BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

let refreshTokenRequest: Promise<string> | null = null;

const refreshToken = async () => {
  const response = await publicAxios.post("/auth/refresh");

  if (response.data.data) {
    const { accessToken } = response.data.data;

    const { store } = await import("@/app/stores/store");
    const { setToken } = await import("@/app/stores/slices/authSlice");

    store.dispatch(
      setToken({
        accessToken,
      }),
    );

    return accessToken;
  }

  throw new Error("Refresh token failed");
};

axiosClient.interceptors.request.use(async (config) => {
  const currentLang = typeof window !== "undefined" ? window.localStorage.getItem("meemart_language") || "vi" : "vi";
  config.headers["Accept-Language"] = currentLang;

  const { store } = await import("@/app/stores/store");
  const accessToken = store.getState().auth.accessToken;

  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  // Nếu body là FormData, xóa Content-Type để trình duyệt tự set
  // multipart/form-data với boundary chính xác
  if (config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }

  return config;
});

let lastForbiddenSyncAt = 0;

axiosClient.interceptors.response.use(
  (response) => response,

  async (error) => {
    const originalRequest = error.config;

    // Khi bị 403 (ví dụ vừa bị Root Admin thu hồi quyền IAM), tự động đồng bộ lại quyền mới nhất từ Backend
    if (
      error.response?.status === 403 &&
      !String(originalRequest?.url || "").includes("/user/profile") &&
      Date.now() - lastForbiddenSyncAt > 3000
    ) {
      lastForbiddenSyncAt = Date.now();
      try {
        const { store } = await import("@/app/stores/store");
        const { initAuthThunk } = await import("@/app/stores/slices/authSlice");
        if (store.getState().auth.isAuthenticated) {
          void store.dispatch(initAuthThunk());
        }
      } catch {
        // Bỏ qua lỗi sync phụ
      }
    }

    // tránh loop vô hạn
    if (originalRequest._retry) {
      return Promise.reject(error);
    }

    const isUnauthorized = error.response?.status === 401;

    if (isUnauthorized) {
      originalRequest._retry = true;

      const { store } = await import("@/app/stores/store");
      const { accessToken: currentToken, user } = store.getState().auth;
      if (!currentToken && !user) {
        return Promise.reject(error);
      }

      try {
        refreshTokenRequest = refreshTokenRequest || refreshToken();

        const accessToken = await refreshTokenRequest;

        originalRequest.headers.Authorization = `Bearer ${accessToken}`;

        return axiosClient(originalRequest);
      } catch (refreshError) {
        const { logout } = await import("@/app/stores/slices/authSlice");

        await publicAxios.post("/auth/logout").catch(() => {});
        store.dispatch(logout());

        return Promise.reject(refreshError);
      } finally {
        refreshTokenRequest = null;
      }
    }

    return Promise.reject(error);
  },
);
