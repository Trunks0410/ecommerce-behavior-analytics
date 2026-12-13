import express from "express";
import {
  getDashboardAnalytics,
  getGnnAnalyticsInsights,
  getCronJobs,
  updateCronJob,
  runCronJob,
  updateCronHistoryConfig,
  clearCronHistory,
  getRecommendationConfig,
  updateRecommendationConfig,
  resetRecommendationConfig,
} from "./dashboardProxy.controller.js";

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

// Cronjob scheduler & history management proxy
router.get("/cron-jobs", getCronJobs);
router.put("/cron-jobs/history-config", updateCronHistoryConfig);
router.delete("/cron-jobs/history", clearCronHistory);
router.put("/cron-jobs/:jobId", updateCronJob);
router.post("/cron-jobs/:jobId/run", runCronJob);

// Recommendation weights & hyperparameters config
router.get("/recommendation-config", getRecommendationConfig);
router.put("/recommendation-config", updateRecommendationConfig);
router.post("/recommendation-config/reset", resetRecommendationConfig);

export default router;
