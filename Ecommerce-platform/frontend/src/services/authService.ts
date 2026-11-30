import { publicAxios, axiosClient } from "@/shared/api/axiosClient";

export type LoginFormData = {
  email_or_phone: string;
  password: string;
};

export const authService = {
  /** Đăng nhập thường – không cần auth token */
  login: (data: LoginFormData) => publicAxios.post("/auth/login", data),

  /** Đăng xuất – cần gửi cookie refreshToken */
  logout: () => axiosClient.post("/auth/logout"),

  /** Lấy thông tin user hiện tại – dùng để verify token khi app khởi động */
  getMe: () => axiosClient.get("/user/profile"),

  /** Đăng nhập bằng Google – không cần auth token */
  googleLogin: (googleAccessToken: string) =>
    publicAxios.post("/auth/google", { googleAccessToken }),

  /** Cấp mã SSO dùng 1 lần (TTL 30s) để chuyển an toàn giữa các cổng quản trị mà không lộ JWT trên URL */
  createSsoCode: () => axiosClient.post("/auth/sso-code"),

  /** Đổi mã SSO dùng 1 lần lấy accessToken & thông tin user qua POST body */
  exchangeSsoCode: (code: string) =>
    publicAxios.post("/auth/sso-exchange", { code }),
};
