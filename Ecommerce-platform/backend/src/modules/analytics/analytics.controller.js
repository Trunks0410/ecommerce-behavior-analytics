import analyticsService from "./analytics.service.js";

const getDashboard = async (req, res, next) => {
  try {
    const range = String(req.query.range || "30d");
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const shopId = req.query.shopId ? Number(req.query.shopId) : null;
    const data = await analyticsService.getDashboardData(range, { categoryId, shopId });
    return res.status(200).json({
      success: true,
      message: "Success",
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export default {
  getDashboard,
};
