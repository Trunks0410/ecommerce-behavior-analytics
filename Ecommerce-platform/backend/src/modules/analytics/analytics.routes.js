import express from "express";
import analyticsController from "./analytics.controller.js";
import { verifyToken, isManager } from "../../core/middleware/auth.js";

const router = express.Router();

router.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
  });
  next();
});

router.get("/dashboard", verifyToken, isManager, analyticsController.getDashboard);

export default router;
