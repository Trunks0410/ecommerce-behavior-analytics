import { Op } from "sequelize";
import db from "../../database/models/index.js";
import vectorSearchService from "./vectorSearch.service.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Thuần hàm tính ma trận đồng xuất hiện Co-Purchase chuẩn hóa về [0, 1] (Top-K cho mỗi sản phẩm gốc B).
 * - Gộp 2 nguồn:
 *   1) Cùng `parentOrderId` (trọng số 1.0)
 *   2) Cùng `userId` trong vòng 7 ngày (trọng số 0.5)
 * @param {Array<{parentOrderId: number|string, userId: number|string, productId: number, createdAt: number|string|Date}>} rows
 * @param {number} topK
 * @returns {Record<number, Record<number, number>>}
 */
export const buildCoPurchaseMatrixFromOrders = (rows = [], topK = 20) => {
  if (!Array.isArray(rows) || rows.length === 0) return {};

  const pairScores = new Map(); // srcId -> Map<dstId, rawScore>
  const addPair = (a, b, weight) => {
    if (!a || !b || a === b) return;
    if (!pairScores.has(a)) pairScores.set(a, new Map());
    const map = pairScores.get(a);
    map.set(b, (map.get(b) || 0) + weight);
  };

  // 1. Nhóm theo parentOrderId
  const byOrder = new Map();
  const byUser = new Map();

  for (const row of rows) {
    const pid = Number(row.productId);
    if (!Number.isFinite(pid) || pid <= 0) continue;

    if (row.parentOrderId !== undefined && row.parentOrderId !== null) {
      const oKey = String(row.parentOrderId);
      if (!byOrder.has(oKey)) byOrder.set(oKey, new Set());
      byOrder.get(oKey).add(pid);
    }

    if (row.userId !== undefined && row.userId !== null) {
      const uKey = String(row.userId);
      const ts = row.createdAt ? new Date(row.createdAt).getTime() : 0;
      if (!byUser.has(uKey)) byUser.set(uKey, []);
      byUser.get(uKey).push({ pid, ts, orderKey: String(row.parentOrderId ?? "") });
    }
  }

  for (const prodSet of byOrder.values()) {
    const list = Array.from(prodSet);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        addPair(list[i], list[j], 1.0);
        addPair(list[j], list[i], 1.0);
      }
    }
  }

  // 2. Cùng user trong cửa sổ 7 ngày (khác parentOrderId)
  for (const userOrders of byUser.values()) {
    userOrders.sort((a, b) => a.ts - b.ts);
    for (let i = 0; i < userOrders.length; i++) {
      for (let j = i + 1; j < userOrders.length; j++) {
        if (userOrders[j].ts - userOrders[i].ts > SEVEN_DAYS_MS) break;
        if (userOrders[i].orderKey && userOrders[i].orderKey === userOrders[j].orderKey) continue;
        addPair(userOrders[i].pid, userOrders[j].pid, 0.5);
        addPair(userOrders[j].pid, userOrders[i].pid, 0.5);
      }
    }
  }

  // 3. Chuẩn hóa về [0, 1] theo từng sản phẩm gốc B và giữ Top-K
  const matrix = {};
  for (const [srcId, targets] of pairScores.entries()) {
    const entries = Array.from(targets.entries()).sort((a, b) => b[1] - a[1]);
    const topEntries = entries.slice(0, Math.max(1, topK));
    const maxVal = topEntries[0]?.[1] || 0;
    if (maxVal <= 0) continue;

    const normalized = {};
    for (const [dstId, val] of topEntries) {
      normalized[dstId] = Number((val / maxVal).toFixed(6));
    }
    matrix[srcId] = normalized;
  }

  return matrix;
};

/**
 * Truy vấn đơn hàng hợp lệ trong lookbackDays và tính ma trận Co-Purchase chuẩn hóa [0, 1].
 */
export const computeCoPurchaseMatrixFromDB = async (lookbackDays = 90) => {
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const items = await db.OrderItem.findAll({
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
        attributes: ["parent_order_id", "created_at", "status"],
        where: {
          status: { [Op.notIn]: ["CANCELLED", "RETURNED"] },
          created_at: { [Op.gte]: since },
        },
        required: true,
        include: [
          {
            model: db.ParentOrder,
            as: "parentOrder",
            attributes: ["id", "user_id", "created_at"],
            required: true,
          },
        ],
      },
    ],
  });

  const rows = items.map((it) => ({
    parentOrderId: it.shopOrder?.parent_order_id || it.shopOrder?.parentOrder?.id,
    userId: it.shopOrder?.parentOrder?.user_id,
    productId: it.variant?.product_id,
    createdAt: it.shopOrder?.created_at || it.shopOrder?.parentOrder?.created_at,
  }));

  const matrix = buildCoPurchaseMatrixFromOrders(rows, 20);
  return {
    lookbackDays,
    orderItemsProcessed: rows.length,
    sourceProducts: Object.keys(matrix).length,
    matrix,
  };
};

/**
 * Push helper (tương thích ngược): Tính ma trận Co-Purchase và POST sang analyze-server
 */
export const syncCoPurchaseMatrix = async (lookbackDays = 90) => {
  const { orderItemsProcessed, sourceProducts, matrix } = await computeCoPurchaseMatrixFromDB(lookbackDays);
  const syncRes = await vectorSearchService.syncCoPurchaseMatrix(matrix);

  console.log(
    `🤝 [CO-PURCHASE CRON] Computed ${sourceProducts} source products from ${orderItemsProcessed} order items.`
  );
  return {
    orderItemsProcessed,
    sourceProducts,
    syncResult: syncRes,
  };
};

export default {
  buildCoPurchaseMatrixFromOrders,
  computeCoPurchaseMatrixFromDB,
  syncCoPurchaseMatrix,
};
