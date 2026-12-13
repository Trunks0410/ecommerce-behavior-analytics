import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import vectorSearchEngine from "./src/modules/search/vectorSearch.service.js";
import searchRoutes from "./src/modules/search/search.routes.js";
import authRoutes from "./src/modules/auth/auth.routes.js";
import dashboardProxyRoutes from "./src/modules/dashboard-proxy/dashboardProxy.routes.js";
import analyticsScheduler from "./src/modules/scheduler/scheduler.service.js";

dotenv.config();

const app = express();
const port = process.env.PORT || 8088;

// Middleware
app.use(cors({
  origin: true,
  credentials: true,
}));
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

// Request Logger: chỉ log lỗi (4xx/5xx kèm nội dung lỗi) và request chậm (>= 1000ms)
const SLOW_REQUEST_MS = Number(process.env.SLOW_REQUEST_MS || 1000);
const LOG_HTTP_SUCCESS = process.env.LOG_HTTP_SUCCESS === "true";

app.use((req, res, next) => {
  const start = Date.now();
  let capturedErrorBody = null;
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400) {
      capturedErrorBody = body;
    }
    return originalJson(body);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    const status = res.statusCode;
    if (status >= 400) {
      const errMsg = capturedErrorBody?.message || capturedErrorBody?.error || res.statusMessage || "Request failed";
      console.error(`[ANALYTICS:8088 FAIL] ${status} ${req.method} ${req.originalUrl} (${duration}ms) | ${errMsg}`, capturedErrorBody ? JSON.stringify(capturedErrorBody) : "");
    } else if (duration >= SLOW_REQUEST_MS) {
      console.warn(`[ANALYTICS:8088 SLOW] ${status} ${req.method} ${req.originalUrl} (${duration}ms)`);
    } else if (LOG_HTTP_SUCCESS) {
      console.log(`[ANALYTICS:8088] ${req.method} ${req.originalUrl} ${status} (${duration}ms)`);
    }
  });
  next();
});

// Health check endpoint
app.get("/health", (req, res) => {
  res.status(200).json(vectorSearchEngine.getStatus());
});

// Auth proxy endpoint (dành cho analytics dashboard frontend)
app.use("/auth", authRoutes);

// Search & Vector APIs
app.use("/api/v1/search", searchRoutes);
app.use("/api/v1/vector", searchRoutes);
app.use("/api/v1/recommendations", searchRoutes);
app.use("/api/v1/analytics", dashboardProxyRoutes);

// Khởi tạo vector index trong RAM & bộ lập lịch riêng của Analytics
vectorSearchEngine.init();
analyticsScheduler.startAll();

app.listen(port, () => {
  console.log("=====================================================");
  console.log(`🚀 [ANALYTICS & SEARCH MICROSERVICE]`);
  console.log(`📡 Server running on: http://localhost:${port}`);
  console.log(`🔍 Search Endpoint: http://localhost:${port}/api/v1/search?query=...`);
  console.log(`💡 Health Check:   http://localhost:${port}/health`);
  console.log("=====================================================");
});
