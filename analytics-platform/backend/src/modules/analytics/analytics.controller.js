import axios from "axios";
import gnnService from "../search/gnn.service.js";

const getMainBackendUrl = () =>
  (process.env.MAIN_BACKEND_URL || "http://localhost:8080").replace(/\/+$/, "");

export const getDashboardAnalytics = async (req, res) => {
  try {
    const range = String(req.query.range || "30d");
    const params = { range };
    if (req.query.categoryId) params.categoryId = req.query.categoryId;
    if (req.query.shopId) params.shopId = req.query.shopId;
    const authHeader = req.headers.authorization || "";
    const response = await axios.get(`${getMainBackendUrl()}/analytics/dashboard`, {
      params,
      headers: authHeader ? { Authorization: authHeader } : {},
      timeout: 15000,
    });
    return res.status(response.status).json(response.data);
  } catch (error) {
    const status = error.response?.status || 502;
    const message =
      error.response?.data?.message ||
      "Không thể tải dữ liệu Analytics từ Ecommerce Backend";
    return res.status(status).json({ success: false, message });
  }
};

export const getGnnAnalyticsInsights = (req, res) => {
  return res.status(200).json({
    success: true,
    data: gnnService.getInsights(),
  });
};
