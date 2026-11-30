import express from "express";
import { login, verify, ssoCode, ssoExchange } from "./auth.controller.js";

const router = express.Router();

router.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
  });
  next();
});

router.post("/login", login);
router.get("/verify", verify);
router.post("/sso-code", ssoCode);
router.post("/sso-exchange", ssoExchange);

export default router;
