import express from "express";
const router = express.Router();
import rateLimit from "express-rate-limit";
import authController from "./auth.controller.js";
import { verifyRecaptcha } from "../../core/middleware/recaptcha.js";
import { verifyToken } from "../../core/middleware/auth.js";

// Chặn tuyệt đối trình duyệt & proxy lưu Disk Cache cho mọi response xác thực / token / SSO
router.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
  });
  next();
});

const authLimiter = rateLimit({
  windowMs: 1000 * 60 * 5,
  max: 5,
  skipSuccessfulRequests: true,
  handler: (req, res, next, options) => {
    const resetMs = req.rateLimit?.resetTime
      ? new Date(req.rateLimit.resetTime).getTime()
      : Date.now() + 1000 * 60 * 5;
    const remainingSeconds = Math.max(1, Math.ceil((resetMs - Date.now()) / 1000));
    const mins = String(Math.floor(remainingSeconds / 60)).padStart(2, "0");
    const secs = String(remainingSeconds % 60).padStart(2, "0");
    res.status(options.statusCode).json({
      message: `Bạn đã nhập sai quá 5 lần. Vui lòng thử lại sau ${mins}:${secs}.`,
      remainingSeconds,
    });
  },
});

router.post("/register", verifyRecaptcha, authController.register);
router.post("/verify-otp", authController.verifyOTP);
router.post("/resend-otp", authController.resendOTP);
router.post("/login", authLimiter, authController.login);
router.post("/refresh", authController.refresh);
router.post("/logout", authController.logout);
router.post("/sso-code", verifyToken, authController.createSsoCode);
router.post("/sso-exchange", authController.exchangeSsoCode);
router.post("/google", authController.googleLogin);

export default router;
