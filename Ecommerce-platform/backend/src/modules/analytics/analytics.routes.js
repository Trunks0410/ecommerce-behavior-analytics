import express from "express";
import analyticsController from "./analytics.controller.js";
import { verifyToken, isManager } from "../../core/middleware/auth.js";

const router = express.Router();

router.get("/dashboard", verifyToken, isManager, analyticsController.getDashboard);

export default router;
