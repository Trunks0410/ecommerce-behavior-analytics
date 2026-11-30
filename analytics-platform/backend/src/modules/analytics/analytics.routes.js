import express from "express";
import { getDashboardAnalytics, getGnnAnalyticsInsights } from "./analytics.controller.js";

const router = express.Router();

router.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
  });
  next();
});

router.get("/dashboard", getDashboardAnalytics);
router.get("/gnn-insights", getGnnAnalyticsInsights);

export default router;
