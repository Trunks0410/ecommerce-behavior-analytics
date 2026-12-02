import express from "express";
import { verifyToken } from "../../core/middleware/auth.js";
import shipmentController from "./shipment.controller.js";

const router = express.Router();

// Webhooks (public endpoints for carrier callbacks)
router.post("/webhook", shipmentController.handleShipmentWebhook);
router.post("/ghn/webhook", shipmentController.handleGhnWebhook);

// Internal Portal Bridge (cho UTE Express Portal :5174 / :8090 dùng dữ liệu & GHN API hợp nhất)
router.get("/portal/overview", shipmentController.portalOverviewController);
router.get("/portal/orders", shipmentController.portalListOrdersController);
router.post("/portal/orders/:orderId/action", shipmentController.portalActionOrderController);
router.post("/portal/global-action", shipmentController.portalGlobalActionController);

// Protected endpoints
router.use(verifyToken);
router.post("/calculate-fee", shipmentController.calculateUnifiedFeeController);
router.get("/order/:orderId", shipmentController.getShipmentByOrder);

// GHN Master Data
router.get("/ghn/master-data/provinces", shipmentController.getGhnProvincesController);
router.get("/ghn/master-data/districts/:provinceId", shipmentController.getGhnDistrictsController);
router.get("/ghn/master-data/wards/:districtId", shipmentController.getGhnWardsController);

// GHN Operations (Priorities 1 - 7)
router.post("/ghn/calculate-fee", shipmentController.calculateGhnFeeController);
router.post("/ghn/preview/:orderId", shipmentController.previewGhnOrderController);
router.post("/ghn/create/:orderId", shipmentController.createGhnOrderController);
router.post("/ghn/lookup", shipmentController.lookupGhnOrderController);
router.post("/ghn/sync/:orderId", shipmentController.syncGhnOrderController);
router.post("/ghn/print/:orderId", shipmentController.printGhnOrderController);
router.post("/ghn/cancel/:orderId", shipmentController.cancelGhnOrderController);
router.post("/ghn/delivery-again/:orderId", shipmentController.deliveryAgainGhnController);
router.post("/ghn/return/:orderId", shipmentController.returnGhnController);
router.post("/ute/confirm-return/:orderId", shipmentController.confirmVendorReturnController);
router.post("/cod/reconcile/:orderId", shipmentController.reconcileCodController);
router.post("/sync-pending", shipmentController.syncPendingShipmentsController);
router.post("/webhooks/retry", shipmentController.retryWebhooksController);

export default router;
