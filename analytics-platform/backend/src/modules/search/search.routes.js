import express from "express";
import {
  getHealth,
  searchProducts,
  visualSearchProducts,
  getSimilarProducts,
  getRecommendations,
  syncCoPurchase,
  updateUserEma,
  reloadGnn,
  trainSyncGnn,
  getGnnInsights,
  upsertVector,
  deleteVector,
  syncDbVectors,
} from "./search.controller.js";

const router = express.Router();

// Search endpoints
router.get("/search", searchProducts);
router.post("/search", searchProducts);
router.post("/visual", visualSearchProducts);

// Recommendations & Similar endpoints
router.get("/similar/:productId", getSimilarProducts);
router.post("/recommend", getRecommendations);
router.post("/user-history", getRecommendations);
router.post("/co-purchase-sync", syncCoPurchase);
router.post("/ema-update", updateUserEma);
router.post("/gnn-reload", reloadGnn);
router.post("/gnn-train-sync", trainSyncGnn);
router.get("/gnn-insights", getGnnInsights);

// Vector management endpoints
router.get("/status", getHealth);
router.post("/upsert/:productId", upsertVector);
router.delete("/:productId", deleteVector);
router.post("/sync-db", syncDbVectors);

export default router;
