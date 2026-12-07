import express from "express";
import analyticsController from "./analytics.controller.js";
import { verifyToken, isManager } from "../../core/middleware/auth.js";

const router = express.Router();

const getInternalSyncKey = () =>
  process.env.INTERNAL_ANALYTICS_KEY || "meemart-internal-sync-dev";

/**
 * Cho phép dịch vụ Analytics (:8088) kéo dữ liệu chỉ đọc bằng x-internal-key
 * hoặc quản trị viên đã xác thực JWT.
 */
const allowInternalOrManager = (req, res, next) => {
  const internalKey = req.headers["x-internal-key"];
  if (internalKey && internalKey === getInternalSyncKey()) {
    return next();
  }
  return verifyToken(req, res, () => isManager(req, res, next));
};

router.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
  });
  next();
});

router.get("/dashboard", verifyToken, isManager, analyticsController.getDashboard);

// Read-only data export endpoints cho Analytics Microservice (:8088) tự Pull theo lịch riêng
router.get(
  "/export/change-fingerprint",
  allowInternalOrManager,
  analyticsController.getChangeFingerprint
);
router.get(
  "/export/co-purchase-matrix",
  allowInternalOrManager,
  analyticsController.exportCoPurchaseMatrix
);
router.get(
  "/export/gnn-edges",
  allowInternalOrManager,
  analyticsController.exportGnnEdges
);

export default router;
