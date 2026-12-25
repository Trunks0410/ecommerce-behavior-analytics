import "dotenv/config";
import express from "express"; // Restart

import bodyParser from "body-parser";
import cookieParser from "cookie-parser";
import cors from "cors";
import { connectDB } from "./core/config/DBConfig.js";
import { initializeRedis } from "./core/cache/redis.js";
import appRouter from "./app.routes.js";
import { startCronJobs } from "./core/utils/scheduler.js";
import { errorHandler, sanitizePayload } from "./core/middleware/errorHandler.js";
import iamService from "./modules/iam/iam.service.js";
import vectorSearchService from "./modules/product/vectorSearch.service.js";
import { logContextMiddleware, isSilentLogPath } from "./core/utils/logContext.js";

let app = express();
// Đánh dấu request polling (vd: /chats/unread-count) để tắt log không cần thiết
app.use(logContextMiddleware);

// Cải thiện xử lý lỗi - exit an toàn để process manager (PM2/Docker) có thể khởi động lại
process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
  process.exit(1);
});

// Giới hạn CORS domain cho các phân hệ nội bộ (Ecommerce: 5173, Shipment: 5174, Analytics: 5175, Admin: 5176)
const defaultAllowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:5175',
  'http://127.0.0.1:5176',
];

const allowedOrigins = process.env.CORS_ORIGIN 
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).concat(defaultAllowedOrigins) 
  : defaultAllowedOrigins;

app.use(cors({ 
  origin: function(origin, callback) {
    // allow requests with no origin (like mobile apps or curl requests)
    if (!origin || allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  }, 
  credentials: true 
}));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(cookieParser());

// Middleware chỉ log lỗi (4xx/5xx kèm nội dung lỗi + request context) và request chậm (>= 1000ms)
// Đặt LOG_HTTP_SUCCESS=true nếu cần bật lại log cho request 2xx/3xx khi debug local
const SLOW_REQUEST_MS = Number(process.env.SLOW_REQUEST_MS || 1000);
const LOG_HTTP_SUCCESS = process.env.LOG_HTTP_SUCCESS === "true";

app.use((req, res, next) => {
  const startTime = Date.now();
  const url = req.originalUrl;

  if (url.startsWith("/public") || isSilentLogPath(url)) {
    return next();
  }

  let capturedErrorBody = null;
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400) {
      capturedErrorBody = body;
    }
    return originalJson(body);
  };

  res.on("finish", () => {
    const duration = Date.now() - startTime;
    const status = res.statusCode;

    if (status >= 400) {
      if (res.locals.errorLogged) return;
      const logEntry = {
        timestamp: new Date().toISOString(),
        status,
        method: req.method,
        url,
        durationMs: duration,
        userId: req.user?.id || null,
        ip: req.ip,
      };
      if (req.query && Object.keys(req.query).length > 0) {
        logEntry.query = req.query;
      }
      if (req.body && Object.keys(req.body).length > 0) {
        logEntry.body = sanitizePayload(req.body);
      }
      if (capturedErrorBody) {
        logEntry.response = capturedErrorBody;
      }
      const errMsg =
        capturedErrorBody?.message ||
        capturedErrorBody?.error ||
        res.statusMessage ||
        "Request failed";
      console.error(`[API FAIL] ${status} ${req.method} ${url} (${duration}ms) | ${errMsg}`, JSON.stringify(logEntry));
      return;
    }

    if (duration >= SLOW_REQUEST_MS) {
      console.warn(`[API SLOW] ${status} ${req.method} ${url} (${duration}ms)`);
    } else if (LOG_HTTP_SUCCESS) {
      console.log(`[API OK] ${status} ${req.method} ${url} (${duration}ms)`);
    }
  });

  next();
});

// Serve static files
app.use("/public", express.static("src/public"));

app.use("/api/v1", appRouter);
app.use(appRouter);

const brandsHandler = (req, res) => {
  return res.status(200).json({
    message: "Success",
    data: [
      { id: 1, name: "Apple" },
      { id: 2, name: "Samsung" },
      { id: 3, name: "Sony" },
      { id: 4, name: "Philips" },
      { id: 5, name: "MeeMart Original" },
    ],
  });
};
app.get("/api/v1/brands", brandsHandler);
app.get("/brands", brandsHandler);

app.use(errorHandler);

let port = process.env.PORT || 8080;

initializeRedis();

connectDB()
  .then(async () => {
    // Tự động khởi tạo hệ thống IAM Roles & Policies nếu chưa có
    await iamService.initDefaultIAM();

    // Kiểm tra kết nối tới Search & Analytics Microservice (Port 8088)
    void vectorSearchService.checkServiceHealth();

    // Khởi động bộ quản lý cronjob có thể bật/tắt động từ trang Analytics
    if (process.env.DISABLE_IN_APP_CRON !== "true") {
      startCronJobs();
    }
    
    app.listen(port, () => {
      console.log("Backend nodejs is running on the port: " + port);
    });
  })
  .catch((error) => {
    console.error("Failed to connect to DB:", error);
    process.exit(1);
  });
