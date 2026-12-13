import axios from "axios";
import gnnService from "../gnn/gnn.service.js";
import recommendationConfig from "../recommendation/recommendationConfig.service.js";
import analyticsScheduler from "../scheduler/scheduler.service.js";

const getMainBackendUrl = () =>
  (process.env.MAIN_BACKEND_URL || "http://localhost:8080").replace(/\/+$/, "");

const buildAuthHeaders = (req) => {
  const authHeader = req.headers.authorization || "";
  return authHeader ? { Authorization: authHeader } : {};
};

const handleProxyError = (res, error, fallbackMessage) => {
  const status = error.response?.status || 502;
  const message = error.response?.data?.message || fallbackMessage;
  return res.status(status).json({ success: false, message });
};

export const getDashboardAnalytics = async (req, res) => {
  try {
    const range = String(req.query.range || "30d");
    const params = { range };
    if (req.query.categoryId) params.categoryId = req.query.categoryId;
    if (req.query.shopId) params.shopId = req.query.shopId;
    const response = await axios.get(`${getMainBackendUrl()}/analytics/dashboard`, {
      params,
      headers: buildAuthHeaders(req),
      timeout: 15000,
    });
    return res.status(response.status).json(response.data);
  } catch (error) {
    return handleProxyError(res, error, "Không thể tải dữ liệu Analytics từ Ecommerce Backend");
  }
};

export const getGnnAnalyticsInsights = (req, res) => {
  return res.status(200).json({
    success: true,
    data: gnnService.getInsights(),
  });
};

// Quản lý lịch chạy & lịch sử trực tiếp trên Analytics Microservice (:8088) — không phụ thuộc :8080
export const getCronJobs = (req, res) => {
  const jobId = req.query.jobId ? String(req.query.jobId) : null;
  const status = req.query.status ? String(req.query.status) : null;
  return res.status(200).json({
    success: true,
    data: analyticsScheduler.getSnapshot({ jobId, status }),
  });
};

export const updateCronJob = (req, res) => {
  try {
    const { jobId } = req.params;
    const { enabled, cronExpression, skipIfNoChange, minNewEvents } = req.body || {};
    const job = analyticsScheduler.updateJobConfig(jobId, {
      enabled,
      cronExpression,
      skipIfNoChange,
      minNewEvents,
    });
    return res.status(200).json({
      success: true,
      message: "Cập nhật cấu hình tác vụ thành công",
      data: {
        job,
        snapshot: analyticsScheduler.getSnapshot(),
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || "Không thể cập nhật cấu hình tác vụ",
    });
  }
};

export const runCronJob = async (req, res) => {
  try {
    const { jobId } = req.params;
    const authHeader = req.headers.authorization || null;
    const force = Boolean(req.body?.force);
    const result = await analyticsScheduler.runJob(jobId, {
      trigger: "manual",
      triggeredBy: "admin",
      authHeader,
      force,
    });
    const statusMsg =
      result.run.status === "success"
        ? "Thực thi tác vụ thành công"
        : result.run.status === "skipped"
        ? result.run.summary
        : `Tác vụ chạy thất bại: ${result.run.error}`;
    return res.status(200).json({
      success: true,
      message: statusMsg,
      data: {
        ...result,
        snapshot: analyticsScheduler.getSnapshot(),
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || "Không thể thực thi thủ công tác vụ",
    });
  }
};

export const updateCronHistoryConfig = (req, res) => {
  const { maxHistory, recordStatuses, retentionScope } = req.body || {};
  const result = analyticsScheduler.updateHistoryConfig({
    maxHistory,
    recordStatuses,
    retentionScope,
  });
  return res.status(200).json({
    success: true,
    message: "Đã cập nhật cấu hình lưu lịch sử chạy",
    data: {
      ...result,
      snapshot: analyticsScheduler.getSnapshot(),
    },
  });
};

export const clearCronHistory = (req, res) => {
  const jobId = req.query.jobId ? String(req.query.jobId) : null;
  const status = req.query.status ? String(req.query.status) : null;
  const result = analyticsScheduler.clearHistory({ jobId, status });
  return res.status(200).json({
    success: true,
    message: `Đã xóa ${result.removed} bản ghi lịch sử`,
    data: {
      ...result,
      snapshot: analyticsScheduler.getSnapshot(),
    },
  });
};

export const getRecommendationConfig = (req, res) => {
  return res.status(200).json({
    success: true,
    data: recommendationConfig.getConfig(),
  });
};

export const updateRecommendationConfig = (req, res) => {
  const updated = recommendationConfig.updateConfig(req.body || {});
  return res.status(200).json({
    success: true,
    message: "Đã cập nhật cấu hình trọng số gợi ý",
    data: updated,
  });
};

export const resetRecommendationConfig = (req, res) => {
  const updated = recommendationConfig.resetToDefaults();
  return res.status(200).json({
    success: true,
    message: "Đã khôi phục cấu hình mặc định",
    data: updated,
  });
};
