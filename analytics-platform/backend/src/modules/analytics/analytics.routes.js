import express from "express";
import { getDashboardAnalytics, getGnnAnalyticsInsights } from "./analytics.controller.js";

const router = express.Router();

router.get("/dashboard", getDashboardAnalytics);
router.get("/gnn-insights", getGnnAnalyticsInsights);

export default router;
