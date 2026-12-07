import { Op } from "sequelize";
import db from "../../database/models/index.js";
import analyticsService from "./analytics.service.js";
import coPurchaseService from "../product/coPurchase.service.js";
import gnnSyncService from "../product/gnnSync.service.js";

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

const exportCoPurchaseMatrix = async (req, res, next) => {
  try {
    const lookbackDays = Math.min(365, Math.max(7, Number(req.query.lookbackDays) || 90));
    const data = await coPurchaseService.computeCoPurchaseMatrixFromDB(lookbackDays);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
};

const exportGnnEdges = async (req, res, next) => {
  try {
    const lookbackDays = Math.min(365, Math.max(7, Number(req.query.lookbackDays) || 90));
    const data = await gnnSyncService.extractGnnEdgesFromDB(lookbackDays);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * API nhẹ (chỉ COUNT / MAX) cho Analytics Scheduler (:8088) kiểm tra
 * có dữ liệu mới (đơn hàng mới, tương tác mới, user mới) kể từ mốc `since` hay không
 * trước khi kéo toàn bộ dữ liệu và chạy lại mô hình.
 */
const getChangeFingerprint = async (req, res, next) => {
  try {
    const sinceRaw = req.query.since ? new Date(String(req.query.since)) : null;
    const hasValidSince = Boolean(sinceRaw && !Number.isNaN(sinceRaw.getTime()));
    const sinceDate = hasValidSince ? sinceRaw : null;

    const [
      newOrdersCount,
      newViewsCount,
      newWishlistsCount,
      newCartsCount,
      newUsersCount,
      latestOrderAt,
      latestViewAt,
      latestCartAt,
      latestWishlistAt,
    ] = await Promise.all([
      db.ShopOrder.count({
        where: {
          status: { [Op.notIn]: ["CANCELLED", "RETURNED"] },
          ...(sinceDate ? { created_at: { [Op.gt]: sinceDate } } : {}),
        },
      }).catch(() => 0),
      db.UserViewedProduct.count({
        where: sinceDate ? { viewed_at: { [Op.gt]: sinceDate } } : {},
      }).catch(() => 0),
      db.Wishlist.count({
        where: sinceDate ? { added_at: { [Op.gt]: sinceDate } } : {},
      }).catch(() => 0),
      db.CartItem.count({
        where: sinceDate ? { added_at: { [Op.gt]: sinceDate } } : {},
      }).catch(() => 0),
      db.User.count({
        where: sinceDate ? { created_at: { [Op.gt]: sinceDate } } : {},
      }).catch(() => 0),
      db.ShopOrder.max("created_at", {
        where: { status: { [Op.notIn]: ["CANCELLED", "RETURNED"] } },
      }).catch(() => null),
      db.UserViewedProduct.max("viewed_at").catch(() => null),
      db.CartItem.max("added_at").catch(() => null),
      db.Wishlist.max("added_at").catch(() => null),
    ]);

    const timestamps = [latestOrderAt, latestViewAt, latestCartAt, latestWishlistAt]
      .map((d) => (d ? new Date(d).getTime() : 0))
      .filter((t) => Number.isFinite(t) && t > 0);
    const latestActivityAt = timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : null;
    const totalNewInteractions = newOrdersCount + newViewsCount + newWishlistsCount + newCartsCount;

    return res.status(200).json({
      success: true,
      data: {
        checkedAt: new Date().toISOString(),
        since: sinceDate ? sinceDate.toISOString() : null,
        coPurchase: {
          newOrdersCount,
          latestOrderAt: latestOrderAt ? new Date(latestOrderAt).toISOString() : null,
        },
        gnn: {
          newUsersCount,
          newOrdersCount,
          newViewsCount,
          newWishlistsCount,
          newCartsCount,
          totalNewInteractions,
          latestActivityAt,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

export default {
  getDashboard,
  exportCoPurchaseMatrix,
  exportGnnEdges,
  getChangeFingerprint,
};
