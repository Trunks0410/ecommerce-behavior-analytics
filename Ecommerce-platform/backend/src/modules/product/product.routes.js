import express from "express";
import multer from "multer";
import productController from "./product.controller.js";
import { verifyToken, optionalVerifyToken } from "../../core/middleware/auth.js";
import reviewRoute from "../review/review.routes.js";

const router = express.Router();

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8_000_000 }, // 8MB (<= 8,000,000 bytes theo chuẩn Sonar S5693)
});

router.use("/:id/reviews", reviewRoute);

router.get("/suggestions", productController.getProductSuggestions);
router.get("/flash-sale", productController.getActiveFlashSale);
router.get("/featured", productController.getFeaturedProducts);
router.get("/newest", productController.getNewestProducts);
router.get("/best-sellers", productController.getBestSellerProducts);
router.get("/most-viewed", productController.getMostViewedProducts);
router.get("/recommendations", optionalVerifyToken, productController.getRecommendedProducts);

// Quản lý cấu hình & đồng bộ Vector Search (Option 1: RAM | Option 2: Microservice)
router.get("/vector/status", productController.getVectorStatus);
router.post("/vector/mode", productController.switchVectorMode);
router.post("/vector/sync", productController.syncVectorDatabase);

// Tìm kiếm bằng hình ảnh (Visual Search - Shopee & TikTok Style)
router.post("/visual-search", memoryUpload.single("image"), productController.visualSearch);

router.get("/", productController.getProducts);
router.get("/:slug", productController.getProductBySlug);
router.get("/:slug/similar", productController.getSimilarProducts);

// router.post("/:id/favorite", authMiddleware.verifyToken, productController.toggleFavorite);
router.post("/:id/favorite", verifyToken, productController.toggleFavorite);

// Ghi nhận hành vi chi tiết (view_item > 5s, click_item, beacon flush)
router.post("/behavior", optionalVerifyToken, productController.recordBehavior);

// Ghi nhận lượt xem không cần auth (tùy chọn)
router.post("/:id/view", optionalVerifyToken, productController.recordView);

export default router;
