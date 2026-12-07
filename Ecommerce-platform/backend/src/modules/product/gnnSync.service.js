import { Op } from "sequelize";
import axios from "axios";
import db from "../../database/models/index.js";

const getAnalyticsUrl = () =>
  (
    process.env.ANALYTICS_SERVICE_URL ||
    process.env.SEARCH_SERVICE_URL ||
    "http://localhost:8088"
  ).replace(/\/+$/, "");

/**
 * Trích xuất danh sách cạnh tương tác có trọng số (User <-> Product) trong lookbackDays từ MySQL.
 */
export const extractGnnEdgesFromDB = async (lookbackDays = 90) => {
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const [views, wishlists, carts, orderItems] = await Promise.all([
    db.UserViewedProduct.findAll({
      where: { viewed_at: { [Op.gte]: since } },
      attributes: ["user_id", "product_id"],
      raw: true,
      limit: 50000,
    }),
    db.Wishlist.findAll({
      attributes: ["user_id", "product_id"],
      raw: true,
      limit: 20000,
    }),
    db.CartItem.findAll({
      include: [
        {
          model: db.ProductVariant,
          as: "variant",
          attributes: ["product_id"],
          required: true,
        },
      ],
      limit: 20000,
    }),
    db.OrderItem.findAll({
      include: [
        {
          model: db.ProductVariant,
          as: "variant",
          attributes: ["product_id"],
          required: true,
        },
        {
          model: db.ShopOrder,
          as: "shopOrder",
          attributes: ["status", "created_at"],
          where: {
            status: { [Op.notIn]: ["CANCELLED", "RETURNED"] },
            created_at: { [Op.gte]: since },
          },
          required: true,
          include: [
            {
              model: db.ParentOrder,
              as: "parentOrder",
              attributes: ["user_id"],
              required: true,
            },
          ],
        },
      ],
      limit: 50000,
    }),
  ]);

  const edges = [];
  for (const v of views) {
    edges.push({ userId: Number(v.user_id), productId: Number(v.product_id), eventType: "view_item", weight: 1.0 });
  }
  for (const w of wishlists) {
    edges.push({ userId: Number(w.user_id), productId: Number(w.product_id), eventType: "wishlist", weight: 2.0 });
  }
  for (const c of carts) {
    const pid = Number(c.variant?.product_id);
    if (pid > 0) edges.push({ userId: Number(c.user_id), productId: pid, eventType: "add_to_cart", weight: 3.0 });
  }
  for (const oi of orderItems) {
    const pid = Number(oi.variant?.product_id);
    const uid = Number(oi.shopOrder?.parentOrder?.user_id);
    if (pid > 0 && uid > 0) {
      edges.push({ userId: uid, productId: pid, eventType: "purchase", weight: 5.0 });
    }
  }

  return {
    lookbackDays,
    edgeCount: edges.length,
    edges,
  };
};

/**
 * Push helper (tương thích ngược): Trích xuất cạnh và POST sang analyze-server
 */
export const syncGnnGraph = async (lookbackDays = 90) => {
  const { edges } = await extractGnnEdgesFromDB(lookbackDays);

  if (edges.length === 0) {
    return { synced: false, edgeCount: 0 };
  }

  const response = await axios.post(
    `${getAnalyticsUrl()}/api/v1/recommendations/gnn-train-sync`,
    { edges, layers: 2, embedDim: 64, persist: true, source: "ecommerce_nightly_cron" },
    { timeout: 60000 }
  );

  console.log(`🕸️ [GNN CRON] Synced ${edges.length} interaction edges -> LightGCN updated.`);
  return {
    synced: true,
    edgeCount: edges.length,
    result: response.data,
  };
};

export default {
  extractGnnEdgesFromDB,
  syncGnnGraph,
};
