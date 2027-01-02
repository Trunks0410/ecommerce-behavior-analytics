import authService from "./auth.service.js";

const getRefreshCookieOptions = (req, includeMaxAge = true) => {
  const isHttps =
    req.secure ||
    String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase() === "https";
  const options = {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true" || (process.env.NODE_ENV === "production" && isHttps),
    sameSite: "lax",
  };
  if (includeMaxAge) {
    options.maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
  }
  return options;
};

// REGISTER
const register = async (req, res) => {
  try {
    const { email, phone, password, fullName } = req.body;

    if (!email || !phone || !password) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const response = await authService.register({
      email,
      phone,
      password,
      fullName,
    });

    return res.status(response.status).json(response);
  } catch (error) {
    console.error("Register Error:", error);
    const isProduction = process.env.NODE_ENV === "production";
    return res.status(500).json({
      message: isProduction ? "Đã có lỗi xảy ra trên hệ thống." : ("Internal server error: " + error.message),
      stack: !isProduction ? error.stack : undefined,
    });
  }
};

// LOGIN
const login = async (req, res) => {
  try {
    const email_or_phone = typeof req.body?.email_or_phone === "string" ? req.body.email_or_phone.trim() : req.body?.email_or_phone;
    const { password } = req.body;
    console.log(`\n📨 [AUTH] Login attempt for: "${email_or_phone}"`);

    if (!email_or_phone || !password) {
      console.warn("⚠️ [AUTH] Login failed: Missing email/phone or password");
      return res.status(400).json({ message: "Missing required fields" });
    }

    const response = await authService.login({
      email_or_phone,
      password,
    });

    // Thêm thông báo tiếng Việt và đếm số lần sai từ nhánh di
    if (response.status !== 200) {
      const maxAttempts = req.rateLimit?.limit || 5;
      const currentAttempts = req.rateLimit?.current || 1;

      let vietnameseMessage = response.message;
      if (response.message === "User not found" || response.message === "Wrong password") {
        vietnameseMessage = "Email/số điện thoại hoặc mật khẩu không chính xác";
      }

      response.message = `${vietnameseMessage}. Bạn đã nhập sai ${currentAttempts}/${maxAttempts} lần. Quá ${maxAttempts} lần sẽ bị khóa đăng nhập 5 phút.`;
      console.warn(`⚠️ [AUTH] Login failed (${response.status}): ${response.message}`);
    } else {
      console.log(`✅ [AUTH] Login successful for: "${email_or_phone}" (Role: ${response.data?.user?.role || "user"})`);
    }

    // Lưu refreshToken vào cookie httpOnly từ HEAD
    if (response.status === 200 && response.data?.refreshToken) {
      res.cookie("refreshToken", response.data.refreshToken, getRefreshCookieOptions(req, true));
      delete response.data.refreshToken;
    }

    return res.status(response.status).json(response);
  } catch (error) {
    console.error("❌ [AUTH] Login Controller Exception:", error);
    if (error.original) {
      console.error("❌ [SEQUELIZE SQL ERROR]:", error.original.message);
    }
    const isProduction = process.env.NODE_ENV === "production";
    return res.status(500).json({
      message: isProduction ? "Đã có lỗi xảy ra trên hệ thống." : (error.message || "Internal server error"),
      sqlError: !isProduction ? (error.original?.message || undefined) : undefined,
    });
  }
};

// REFRESH TOKEN
const refresh = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

    if (!refreshToken) {
      return res.status(400).json({ message: "Refresh token is required" });
    }

    const response = await authService.refreshToken(refreshToken);

    return res.status(response.status).json(response);
  } catch (error) {
    console.error("Refresh Token Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// LOGOUT
const logout = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    if (refreshToken) {
      await authService.revokeRefreshToken(refreshToken);
    }
    res.clearCookie("refreshToken", getRefreshCookieOptions(req, false));
    return res.status(200).json({ message: "Logged out successfully" });
  } catch (error) {
    console.error("Logout Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ONE-TIME SSO CODE FOR ANALYTICS PORTAL
const createSsoCode = async (req, res) => {
  try {
    const authHeader = req.headers.authorization || "";
    const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!accessToken) {
      return res.status(401).json({ message: "Missing access token" });
    }
    const result = authService.issueSsoCode(req.user, accessToken);
    return res.status(result.status).json(result);
  } catch (error) {
    console.error("Create SSO Code Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

const exchangeSsoCode = async (req, res) => {
  try {
    const { code } = req.body || {};
    const result = authService.exchangeSsoCode(code);
    return res.status(result.status).json(result);
  } catch (error) {
    console.error("Exchange SSO Code Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// GOOGLE LOGIN (từ nhánh di)
const googleLogin = async (req, res) => {
  try {
    const { googleAccessToken } = req.body;

    if (!googleAccessToken) {
      return res.status(400).json({ message: "Missing Google Access Token" });
    }

    const response = await authService.googleLogin(googleAccessToken);

    // Lưu refreshToken vào cookie httpOnly tương tự như login thường
    if (response.status === 200 && response.data?.refreshToken) {
      res.cookie("refreshToken", response.data.refreshToken, getRefreshCookieOptions(req, true));
      delete response.data.refreshToken;
    }

    return res.status(response.status).json(response);
  } catch (error) {
    console.error("Google Login Controller Error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// VERIFY OTP
const verifyOTP = async (req, res) => {
  try {
    const { email, otpCode } = req.body;

    if (!email || !otpCode) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const response = await authService.verifyAccountOtp({ email, otpCode });

    return res.status(response.status).json(response);
  } catch (error) {
    return res.status(500).json({ message: "Internal server error" });
  }
};

// RESEND OTP
const resendOTP = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Thiếu địa chỉ email" });
    }

    const response = await authService.resendAccountOtp({ email });

    return res.status(response.status).json(response);
  } catch (error) {
    return res.status(500).json({ message: "Internal server error" });
  }
};

export default {
  register,
  login,
  refresh,
  logout,
  createSsoCode,
  exchangeSsoCode,
  googleLogin,
  verifyOTP,
  resendOTP,
};
