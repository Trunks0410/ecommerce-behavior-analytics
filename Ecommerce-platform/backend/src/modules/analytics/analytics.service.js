import { Op } from "sequelize";
import fs from "fs";
import path from "path";
import db from "../../database/models/index.js";
import { getOrSetCache } from "../../core/cache/redis.js";
import behaviorBufferService from "../product/behaviorBuffer.service.js";
import {
  RANGE_DAYS,
  VN_OFFSET_MS,
  VN_WEEKDAYS,
  getVietnamHour,
  getVietnamDayOfWeek,
  getVietnamDateLabel,
  calcDeltaPct,
  maskEmail,
} from "./services/analytics.helpers.js";
import {
  computeRfmSegments,
  buildRfmGrid5x5,
  buildCohortRetention,
  computeChurnDiagnostics,
} from "./services/retention.service.js";
import { buildConversionFunnel, buildCancelAnalysis } from "./services/funnel.service.js";
import { ensureSearchLogsTable, buildSearchDemandInsights } from "./services/searchDemand.service.js";

export {
  getVietnamHour,
  getVietnamDayOfWeek,
  getVietnamDateLabel,
  calcDeltaPct,
  maskEmail,
  computeRfmSegments,
  computeChurnDiagnostics,
};

const readCoPurchaseSnapshot = () => {
  const candidates = [
    path.resolve(process.cwd(), "../analytics-platform/backend/vector-data/co_purchase_matrix.json"),
    path.resolve(process.cwd(), "../../analytics-platform/backend/vector-data/co_purchase_matrix.json"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, "utf-8"));
      } catch {
        return null;
      }
    }
  }
  return null;
};


const computeDashboardData = async (range = "30d", filters = {}, excludedUserIds = []) => {
  const days = RANGE_DAYS[range] || 30;
  const categoryId = filters.categoryId ? Number(filters.categoryId) : null;
  const shopId = filters.shopId ? Number(filters.shopId) : null;

  const now = new Date();
  const periodMs = days * 24 * 60 * 60 * 1000;
  const startDate = new Date(now.getTime() - periodMs);
  const prevStartDate = new Date(startDate.getTime() - periodMs);

  const excludedSet = new Set(excludedUserIds.map(Number).filter((n) => n > 0));
  const isCleanUser = (uid) => !excludedSet.has(Number(uid));

  const productFilterWhere = {};
  if (categoryId) productFilterWhere.category_id = categoryId;
  if (shopId) productFilterWhere.shop_id = shopId;
  const hasProdFilter = Object.keys(productFilterWhere).length > 0;

  const [
    allCategories,
    allShops,
    viewsTwoPeriods,
    cartsTwoPeriods,
    wishlistsTwoPeriods,
    ordersTwoPeriods,
    shopOrdersInRange,
    allValidOrders,
    orderItemsTwoPeriods,
    activeCampaignsCount,
    hotProductsRaw,
    wishlistCountsRaw,
    userCouponsRaw,
    returnRequestsRaw,
    lowReviewsRaw,
    allShopOrdersDiag,
    loginLogsRaw,
    searchLogsTwoPeriods,
  ] = await Promise.all([
    db.Category.findAll({ attributes: ["id", "name"], order: [["name", "ASC"]], raw: true }),
    db.Shop.findAll({ where: { status: "ACTIVE" }, attributes: ["id", "shop_name"], order: [["shop_name", "ASC"]], limit: 100, raw: true }),
    db.UserViewedProduct.findAll({
      where: { viewed_at: { [Op.gte]: prevStartDate } },
      attributes: ["user_id", "product_id", "viewed_at"],
      include: [
        {
          model: db.Product,
          as: "product",
          attributes: ["id", "name", "category_id", "shop_id", "price", "sale_price"],
          where: hasProdFilter ? productFilterWhere : undefined,
          required: hasProdFilter,
          include: [{ model: db.Category, as: "category", attributes: ["id", "name"] }],
        },
      ],
      limit: 30000,
    }),
    db.CartItem.findAll({
      attributes: ["id", "user_id", "variant_id", "quantity", "added_at"],
      include: [
        { model: db.User, as: "user", attributes: ["id", "email"] },
        {
          model: db.ProductVariant,
          as: "variant",
          attributes: ["id", "product_id", "price", "sale_price", "stock_quantity"],
          required: true,
          include: [
            {
              model: db.Product,
              as: "product",
              attributes: ["id", "name", "category_id", "shop_id", "price", "sale_price"],
              where: hasProdFilter ? productFilterWhere : undefined,
              required: hasProdFilter,
            },
          ],
        },
      ],
      limit: 10000,
    }).catch(() => []),
    db.Wishlist.findAll({
      where: { added_at: { [Op.gte]: prevStartDate } },
      attributes: ["user_id", "product_id", "added_at"],
      raw: true,
    }).catch(() => []),
    db.ParentOrder.findAll({
      where: { created_at: { [Op.gte]: prevStartDate } },
      attributes: ["id", "user_id", "total_amount", "payment_method", "payment_status", "platform_coupon_id", "created_at"],
      raw: true,
    }),
    db.ShopOrder.findAll({
      where: { created_at: { [Op.gte]: startDate } },
      attributes: ["id", "parent_order_id", "shop_id", "status"],
      ...(shopId ? { where: { created_at: { [Op.gte]: startDate }, shop_id: shopId } } : {}),
      include: [{ model: db.ParentOrder, as: "parentOrder", attributes: ["user_id"], required: true }],
    }),
    db.ParentOrder.findAll({
      attributes: ["user_id", "total_amount", "payment_status", "created_at"],
      include: [{ model: db.User, as: "user", attributes: ["email"], required: false }],
      limit: 5000,
    }),
    db.OrderItem.findAll({
      attributes: ["quantity", "unit_price"],
      include: [
        {
          model: db.ProductVariant,
          as: "variant",
          attributes: ["product_id"],
          required: true,
          include: [
            {
              model: db.Product,
              as: "product",
              attributes: ["id", "name", "category_id", "shop_id", "price", "sale_price"],
              where: hasProdFilter ? productFilterWhere : undefined,
              required: hasProdFilter,
              include: [{ model: db.Category, as: "category", attributes: ["id", "name"] }],
            },
          ],
        },
        {
          model: db.ShopOrder,
          as: "shopOrder",
          attributes: ["created_at", "status"],
          where: {
            created_at: { [Op.gte]: prevStartDate },
            status: { [Op.notIn]: ["CANCELLED", "RETURNED"] },
          },
          required: true,
        },
      ],
      limit: 25000,
    }),
    db.Campaign ? db.Campaign.count({ where: { status: "ACTIVE" } }).catch(() => 0) : Promise.resolve(0),
    db.Product.findAll({
      where: { approval_status: "APPROVED", ...productFilterWhere },
      attributes: ["id", "name", "price", "sale_price", "view_count", "sold_count"],
      include: [
        { model: db.Category, as: "category", attributes: ["name"] },
        { model: db.ProductVariant, as: "variants", attributes: ["stock_quantity"], required: false },
      ],
      order: [["view_count", "DESC"]],
      limit: 60,
    }),
    db.Wishlist.findAll({ attributes: ["product_id"], raw: true, limit: 10000 }).catch(() => []),
    db.UserCoupon ? db.UserCoupon.findAll({ attributes: ["user_id"], raw: true, limit: 5000 }).catch(() => []) : Promise.resolve([]),
    db.ReturnRequest ? db.ReturnRequest.findAll({ attributes: ["user_id", "reason", "status", "created_at"], raw: true, limit: 5000 }).catch(() => []) : Promise.resolve([]),
    db.ProductReview ? db.ProductReview.findAll({ where: { rating: { [Op.lte]: 2 } }, attributes: ["user_id", "rating", "comment", "created_at"], raw: true, limit: 5000 }).catch(() => []) : Promise.resolve([]),
    db.ShopOrder.findAll({
      attributes: ["status", "created_at", "delivered_at"],
      ...(shopId ? { where: { shop_id: shopId } } : {}),
      include: [{ model: db.ParentOrder, as: "parentOrder", attributes: ["user_id"], required: true }],
      limit: 10000,
    }).catch(() => []),
    db.LoginLog ? db.LoginLog.findAll({ where: { status: "SUCCESS" }, attributes: ["email_or_phone", "attempted_at"], order: [["attempted_at", "DESC"]], raw: true, limit: 10000 }).catch(() => []) : Promise.resolve([]),
    (async () => {
      await ensureSearchLogsTable();
      if (!db.SearchLog) return [];
      return db.SearchLog.findAll({
        where: { searched_at: { [Op.gte]: prevStartDate } },
        attributes: ["user_id", "query", "normalized_query", "matched_category_id", "result_count", "searched_at"],
        limit: 30000,
        raw: true,
      });
    })().catch(() => []),
  ]);

  const startMs = startDate.getTime();
  const inCurrent = (d) => new Date(d).getTime() >= startMs;

  const curViews = viewsTwoPeriods.filter((v) => isCleanUser(v.user_id) && inCurrent(v.viewed_at));
  const prevViews = viewsTwoPeriods.filter((v) => isCleanUser(v.user_id) && !inCurrent(v.viewed_at));

  const curCarts = cartsTwoPeriods.filter((c) => isCleanUser(c.user_id) && inCurrent(c.added_at));
  const prevCarts = cartsTwoPeriods.filter((c) => isCleanUser(c.user_id) && new Date(c.added_at).getTime() >= prevStartDate.getTime() && !inCurrent(c.added_at));

  const curWishlists = wishlistsTwoPeriods.filter((w) => isCleanUser(w.user_id) && inCurrent(w.added_at));
  const prevWishlists = wishlistsTwoPeriods.filter((w) => isCleanUser(w.user_id) && !inCurrent(w.added_at));

  const curOrders = ordersTwoPeriods.filter((o) => isCleanUser(o.user_id) && inCurrent(o.created_at));
  const prevOrders = ordersTwoPeriods.filter((o) => isCleanUser(o.user_id) && !inCurrent(o.created_at));

  const bufferStats = behaviorBufferService.getStats();
  const pendingBufferViews = hasProdFilter ? 0 : bufferStats.pendingEvents || 0;

  // 1. Phễu 4 bước đồng nhất theo NGƯỜI DÙNG DUY NHẤT (Unique Users) kèm bóc tách chi tiết
  const {
    funnel,
    prevFunnel,
    checkoutUserSet,
    curUniqueViewers,
    curUniqueIntent,
    curUniqueBuyers,
    curCompletedBuyers,
    prevViewerSet,
    prevIntentSet,
    prevBuyerSet,
  } = buildConversionFunnel({
    curOrders,
    prevOrders,
    shopOrdersInRange,
    curCarts,
    prevCarts,
    curWishlists,
    prevWishlists,
    curViews,
    prevViews,
    isCleanUser,
  });

  // 2. Chỉ số KPI mở rộng (AOV, Repeat Rate, Cancel/Return Rate)
  const curConversionRate = curUniqueViewers > 0 ? Number(((curUniqueBuyers / curUniqueViewers) * 100).toFixed(2)) : 0;
  const prevConversionRate = prevViewerSet.size > 0 ? Number(((prevBuyerSet.size / prevViewerSet.size) * 100).toFixed(2)) : 0;

  const curTotalRev = curOrders.reduce((s, o) => s + (Number(o.total_amount) || 0), 0);
  const prevTotalRev = prevOrders.reduce((s, o) => s + (Number(o.total_amount) || 0), 0);
  const curAov = curOrders.length > 0 ? Math.round(curTotalRev / curOrders.length) : 0;
  const prevAov = prevOrders.length > 0 ? Math.round(prevTotalRev / prevOrders.length) : 0;

  // Tỷ lệ khách mua lại (>= 2 đơn) & Tỷ lệ hủy/hoàn
  const orderCountByUser = new Map();
  for (const o of allValidOrders) {
    const uid = Number(o.user_id);
    if (uid && isCleanUser(uid)) orderCountByUser.set(uid, (orderCountByUser.get(uid) || 0) + 1);
  }
  const repeatBuyersInCur = Array.from(checkoutUserSet).filter((uid) => (orderCountByUser.get(uid) || 0) >= 2).length;
  const repeatBuyerRate = curUniqueBuyers > 0 ? Number(((repeatBuyersInCur / curUniqueBuyers) * 100).toFixed(1)) : 0;

  const cancelledOrReturned = shopOrdersInRange.filter((so) =>
    ["CANCELLED", "RETURNED", "CANCEL_REQUESTED", "FAILED"].includes(so.status)
  ).length;
  const cancelReturnRate = shopOrdersInRange.length > 0 ? Number(((cancelledOrReturned / shopOrdersInRange.length) * 100).toFixed(1)) : 0;

  // 3. Timeseries (Stacked Area: views, cartAdds, orders + conversionRate) theo UTC+7
  const slotCount = range === "today" ? 12 : Math.min(days, 14);
  const stepMs = periodMs / slotCount;
  const seriesMap = new Map();
  for (let i = 0; i < slotCount; i++) {
    seriesMap.set(i, {
      label: getVietnamDateLabel(new Date(startMs + i * stepMs), range === "today"),
      views: 0,
      cartAdds: 0,
      orders: 0,
      conversionRate: 0,
    });
  }
  const toSlotIdx = (d) => Math.min(slotCount - 1, Math.max(0, Math.floor((new Date(d).getTime() - startMs) / stepMs)));
  for (const v of curViews) seriesMap.get(toSlotIdx(v.viewed_at)).views += 1;
  for (const c of curCarts) seriesMap.get(toSlotIdx(c.added_at)).cartAdds += 1;
  for (const o of curOrders) seriesMap.get(toSlotIdx(o.created_at)).orders += 1;

  const timeseries = Array.from(seriesMap.values()).map((s) => ({
    ...s,
    conversionRate: s.views > 0 ? Number(((s.orders / s.views) * 100).toFixed(1)) : 0,
  }));

  // 4. Điểm rơi theo Phương thức thanh toán
  const payMap = new Map();
  for (const o of curOrders) {
    const pm = o.payment_method || "COD";
    if (!payMap.has(pm)) payMap.set(pm, { method: pm, started: 0, paid: 0 });
    const item = payMap.get(pm);
    item.started += 1;
    if (o.payment_status === "PAID") item.paid += 1;
  }
  const paymentBreakdown = Array.from(payMap.values()).map((p) => ({
    ...p,
    successRate: p.started > 0 ? Number(((p.paid / p.started) * 100).toFixed(1)) : 0,
  }));

  // 5. Thời gian từ Xem đến Mua (Histogram)
  const earliestViewByUser = new Map();
  for (const v of viewsTwoPeriods) {
    const uid = Number(v.user_id);
    if (!uid) continue;
    const ts = new Date(v.viewed_at).getTime();
    const prev = earliestViewByUser.get(uid);
    if (!prev || ts < prev) earliestViewByUser.set(uid, ts);
  }
  const timeToPurchase = [
    { bucket: "Dưới 1 giờ", count: 0 },
    { bucket: "1 – 24 giờ", count: 0 },
    { bucket: "1 – 3 ngày", count: 0 },
    { bucket: "Trên 3 ngày", count: 0 },
  ];
  for (const o of curOrders) {
    const vTs = earliestViewByUser.get(Number(o.user_id));
    if (!vTs) continue;
    const diffHours = Math.max(0, (new Date(o.created_at).getTime() - vTs) / 3600000);
    if (diffHours < 1) timeToPurchase[0].count++;
    else if (diffHours <= 24) timeToPurchase[1].count++;
    else if (diffHours <= 72) timeToPurchase[2].count++;
    else timeToPurchase[3].count++;
  }

  // 6. Danh mục (4 góc phần tư Scatter + Treemap)
  const catMap = new Map();
  const ensureCat = (id, name) => {
    const key = name || "Khác";
    if (!catMap.has(key)) catMap.set(key, { id: id || null, category: key, views: 0, prevViews: 0, itemsSold: 0, orders: 0, prevOrders: 0 });
    return catMap.get(key);
  };
  for (const v of curViews) ensureCat(v.product?.category?.id, v.product?.category?.name).views += 1;
  for (const v of prevViews) ensureCat(v.product?.category?.id, v.product?.category?.name).prevViews += 1;

  let curPromoSold = 0;
  let curRegularSold = 0;
  let prevPromoSold = 0;
  let prevRegularSold = 0;
  for (const oi of orderItemsTwoPeriods) {
    const prod = oi.variant?.product;
    const qty = Number(oi.quantity) || 1;
    const isPromo = Number(prod?.sale_price) > 0 && Number(prod?.sale_price) < Number(prod?.price);
    const isCur = inCurrent(oi.shopOrder?.created_at);
    const cat = ensureCat(prod?.category?.id, prod?.category?.name);
    if (isCur) {
      cat.itemsSold += qty;
      cat.orders += 1;
      if (isPromo) curPromoSold += qty;
      else curRegularSold += qty;
    } else {
      cat.prevOrders += 1;
      if (isPromo) prevPromoSold += qty;
      else prevRegularSold += qty;
    }
  }

  const rawCats = Array.from(catMap.values()).filter((c) => c.views > 0 || c.orders > 0);
  const avgCatViews = rawCats.length > 0 ? rawCats.reduce((s, c) => s + c.views, 0) / rawCats.length : 5;
  const categoryBreakdown = rawCats
    .map((c) => {
      const cr = c.views > 0 ? Number(((c.orders / c.views) * 100).toFixed(1)) : 0;
      const prevCr = c.prevViews > 0 ? Number(((c.prevOrders / c.prevViews) * 100).toFixed(1)) : 0;
      const highView = c.views >= avgCatViews;
      const highCr = cr >= 10;
      let quadrant = "Xem ít • Chuyển đổi thấp";
      let insight = "Cân nhắc tối ưu hoặc thay thế";
      if (highView && highCr) {
        quadrant = "Xem nhiều • Chuyển đổi cao";
        insight = "Nhóm chủ lực — tiếp tục giữ vững";
      } else if (highView && !highCr) {
        quadrant = "Xem nhiều • Chuyển đổi thấp";
        insight = "Cần sửa giá, ảnh hoặc thêm voucher";
      } else if (!highView && highCr) {
        quadrant = "Xem ít • Chuyển đổi cao";
        insight = "Tiềm năng — nên đẩy hiển thị trang chủ";
      }
      return { ...c, conversionRate: cr, prevConversionRate: prevCr, quadrant, insight };
    })
    .sort((a, b) => b.views + b.itemsSold * 3 - (a.views + a.itemsSold * 3))
    .slice(0, 12);

  // 7. Khung giờ 24h (tách ngày thường vs cuối tuần) & Ma trận Heatmap 7 ngày × 24 giờ (UTC+7)
  const hourlyMap = Array.from({ length: 24 }, (_, hour) => ({
    hour: `${String(hour).padStart(2, "0")}:00`,
    hourNum: hour,
    views: 0,
    cartAdds: 0,
    checkouts: 0,
    completed: 0,
    weekdayViews: 0,
    weekendViews: 0,
    weekdayOrders: 0,
    weekendOrders: 0,
  }));
  const heatmapGrid = Array.from({ length: 7 }, (_, d) => ({
    dayIdx: d,
    dayLabel: VN_WEEKDAYS[d],
    hours: Array.from({ length: 24 }, () => ({ views: 0, orders: 0, conversionRate: 0 })),
  }));

  for (const v of curViews) {
    const h = getVietnamHour(v.viewed_at);
    const d = getVietnamDayOfWeek(v.viewed_at);
    const isWknd = d === 0 || d === 6;
    hourlyMap[h].views += 1;
    if (isWknd) hourlyMap[h].weekendViews += 1;
    else hourlyMap[h].weekdayViews += 1;
    heatmapGrid[d].hours[h].views += 1;
  }
  for (const c of curCarts) {
    const h = getVietnamHour(c.added_at);
    hourlyMap[h].cartAdds += Number(c.quantity) || 1;
  }
  for (const o of curOrders) {
    const h = getVietnamHour(o.created_at);
    const d = getVietnamDayOfWeek(o.created_at);
    const isWknd = d === 0 || d === 6;
    hourlyMap[h].checkouts += 1;
    if (o.payment_status === "PAID") hourlyMap[h].completed += 1;
    if (isWknd) hourlyMap[h].weekendOrders += 1;
    else hourlyMap[h].weekdayOrders += 1;
    heatmapGrid[d].hours[h].orders += 1;
  }
  const curVnHour = getVietnamHour(now);
  const curVnDay = getVietnamDayOfWeek(now);
  hourlyMap[curVnHour].views += pendingBufferViews;
  heatmapGrid[curVnDay].hours[curVnHour].views += pendingBufferViews;

  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      const cell = heatmapGrid[d].hours[h];
      cell.conversionRate = cell.views > 0 ? Number(((cell.orders / cell.views) * 100).toFixed(1)) : 0;
    }
  }

  const top3GoldenHours = [...hourlyMap]
    .filter((h) => h.checkouts > 0 || h.cartAdds > 0 || h.views > 0)
    .sort((a, b) => b.checkouts * 4 + b.cartAdds * 2 + b.views - (a.checkouts * 4 + a.cartAdds * 2 + a.views))
    .slice(0, 3)
    .map((h) => h.hour);

  // 8. Giỏ hàng bỏ quên (Abandoned Carts)
  const voucherUserSet = new Set(userCouponsRaw.map((uc) => Number(uc.user_id)));
  const abandonedByUser = new Map();
  const nowMs = now.getTime();
  for (const c of cartsTwoPeriods) {
    if (!isCleanUser(c.user_id)) continue;
    const uid = Number(c.user_id);
    const price = Number(c.variant?.sale_price || c.variant?.price || c.variant?.product?.price || 0);
    const qty = Number(c.quantity) || 1;
    const addedMs = c.added_at ? new Date(c.added_at).getTime() : nowMs;
    const prev = abandonedByUser.get(uid) || {
      userId: uid,
      maskedCustomer: maskEmail(c.user?.email || `user_${uid}`),
      itemsCount: 0,
      totalValue: 0,
      oldestAddedMs: addedMs,
      hasVoucher: voucherUserSet.has(uid),
      products: [],
    };
    prev.itemsCount += qty;
    prev.totalValue += price * qty;
    prev.oldestAddedMs = Math.min(prev.oldestAddedMs, addedMs);
    const prodName = c.variant?.product?.name;
    if (prodName && prev.products.length < 3 && !prev.products.includes(prodName)) {
      prev.products.push(prodName);
    }
    abandonedByUser.set(uid, prev);
  }
  const abandonedCarts = Array.from(abandonedByUser.values())
    .map((a) => ({
      ...a,
      totalValue: Math.round(a.totalValue),
      abandonedHours: Math.max(1, Math.round((nowMs - a.oldestAddedMs) / 3600000)),
      productsPreview: a.products.join(", "),
    }))
    .sort((a, b) => b.totalValue - a.totalValue)
    .slice(0, 20);

  // 9. Phân tích cấp sản phẩm & Cặp sản phẩm hay mua cùng nhau (Combo)
  const wishCountMap = new Map();
  for (const w of wishlistCountsRaw) {
    const pid = Number(w.product_id);
    wishCountMap.set(pid, (wishCountMap.get(pid) || 0) + 1);
  }
  const prodNameById = new Map();
  const enrichedProducts = hotProductsRaw.map((p) => {
    prodNameById.set(Number(p.id), p.name);
    const totalStock = Array.isArray(p.variants)
      ? p.variants.reduce((s, v) => s + (Number(v.stock_quantity) || 0), 0)
      : 0;
    const views = Number(p.view_count) || 0;
    const sold = Number(p.sold_count) || 0;
    const cr = views > 0 ? Number(((sold / views) * 100).toFixed(1)) : 0;
    return {
      id: p.id,
      name: p.name,
      category: p.category?.name || "Khác",
      price: Number(p.sale_price || p.price) || 0,
      views,
      sold,
      conversionRate: cr,
      wishlists: wishCountMap.get(Number(p.id)) || 0,
      stock: totalStock,
    };
  });

  const coMatrix = readCoPurchaseSnapshot();
  const coPurchasePairs = [];
  if (coMatrix) {
    const seenPairs = new Set();
    for (const [srcId, targets] of Object.entries(coMatrix)) {
      for (const [dstId, score] of Object.entries(targets || {})) {
        const pairKey = Number(srcId) < Number(dstId) ? `${srcId}-${dstId}` : `${dstId}-${srcId}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        coPurchasePairs.push({
          productAId: Number(srcId),
          productAName: prodNameById.get(Number(srcId)) || `Sản phẩm #${srcId}`,
          productBId: Number(dstId),
          productBName: prodNameById.get(Number(dstId)) || `Sản phẩm #${dstId}`,
          affinityScore: Number((Number(score) * 100).toFixed(0)),
        });
      }
    }
    coPurchasePairs.sort((a, b) => b.affinityScore - a.affinityScore);
  }

  const productInsights = {
    lowConversion: enrichedProducts.filter((p) => p.views >= 10 && p.conversionRate < 5).slice(0, 10),
    highWishlistNoBuy: [...enrichedProducts].filter((p) => p.wishlists > 0).sort((a, b) => b.wishlists - a.wishlists).slice(0, 10),
    outOfStockHot: enrichedProducts.filter((p) => p.stock <= 0 && p.views >= 5).slice(0, 10),
    allTop: enrichedProducts.slice(0, 12),
    coPurchasePairs: coPurchasePairs.slice(0, 10),
  };

  // 10. Việc cần làm hôm nay (Auto-generated Actionable Todos dành cho Admin sàn)
  const todos = [];
  const droppedCat = categoryBreakdown.find((c) => c.prevConversionRate > 0 && c.conversionRate < c.prevConversionRate * 0.75);
  if (droppedCat) {
    todos.push({
      severity: "warn",
      text: `Danh mục "${droppedCat.category}": tỷ lệ chuyển đổi giảm xuống ${droppedCat.conversionRate}% (kỳ trước ${droppedCat.prevConversionRate}%) — cần kiểm tra lại giá và khuyến mãi.`,
      targetTab: "overview",
    });
  }
  if (productInsights.outOfStockHot.length > 0) {
    todos.push({
      severity: "warn",
      text: `${productInsights.outOfStockHot.length} sản phẩm đang hết hàng nhưng vẫn có nhiều lượt xem — cần báo nhà bán nhập thêm hàng để tránh mất đơn.`,
      targetTab: "products",
    });
  }
  // Chỉ đẩy cảnh báo vận hành thực sự (high/warn); khung giờ vàng hiển thị riêng từ summary.top3GoldenHours

  // 11. RFM + Email Map + 5x5 Grid + Cohort
  const userEmailMap = new Map();
  for (const o of allValidOrders) {
    if (o.user_id && o.user?.email) userEmailMap.set(Number(o.user_id), o.user.email);
  }
  const cleanAllOrders = allValidOrders.filter((o) => isCleanUser(o.user_id));
  const activeProspectIds = [
    ...curViews.map((v) => v.user_id),
    ...curCarts.map((c) => c.user_id),
    ...curWishlists.map((w) => w.user_id),
  ];

  const totalViewsCur = curViews.length + pendingBufferViews;
  const totalViewsPrev = prevViews.length;
  const curPromoPct = curPromoSold + curRegularSold > 0 ? Number(((curPromoSold / (curPromoSold + curRegularSold)) * 100).toFixed(1)) : 0;
  const prevPromoPct = prevPromoSold + prevRegularSold > 0 ? Number(((prevPromoSold / (prevPromoSold + prevRegularSold)) * 100).toFixed(1)) : 0;
  const voucherOrdersCount = curOrders.filter((o) => Boolean(o.platform_coupon_id)).length;
  const voucherOrderPct = curOrders.length > 0 ? Number(((voucherOrdersCount / curOrders.length) * 100).toFixed(1)) : 0;

  return {
    source: "live_db",
    timezone: "Asia/Ho_Chi_Minh",
    range,
    generatedAt: now.toISOString(),
    bufferStats,
    filterOptions: {
      categories: allCategories,
      shops: allShops.map((s) => ({ id: s.id, name: s.shop_name })),
    },
    summary: {
      totalViews: totalViewsCur,
      uniqueViewers: curUniqueViewers,
      totalOrders: curOrders.length,
      completedOrders: curCompletedBuyers,
      uniqueBuyers: curUniqueBuyers,
      aov: curAov,
      repeatBuyerRate,
      cancelReturnRate,
      conversionRate: curConversionRate,
      cartAndWishlistUsers: curUniqueIntent,
      cartAndWishlistCount: curCarts.length + curWishlists.length,
      promoSharePct: curPromoPct,
      peakHour: top3GoldenHours[0] || null,
      top3GoldenHours,
      sparklines: {
        views: timeseries.map((t) => t.views),
        orders: timeseries.map((t) => t.orders),
        conversion: timeseries.map((t) => t.conversionRate),
      },
      deltas: {
        viewsPct: calcDeltaPct(totalViewsCur, totalViewsPrev),
        conversionPct: calcDeltaPct(curConversionRate, prevConversionRate),
        intentUsersPct: calcDeltaPct(curUniqueIntent, prevIntentSet.size),
        promoSharePct: calcDeltaPct(curPromoPct, prevPromoPct),
        aovPct: calcDeltaPct(curAov, prevAov),
      },
    },
    todos,
    timeseries,
    funnel,
    prevFunnel,
    paymentBreakdown,
    timeToPurchase,
    cancelAnalysis: buildCancelAnalysis({ curOrders, shopOrdersInRange }),
    searchInsights: (() => {
      const categoryNameMap = new Map((allCategories || []).map((c) => [Number(c.id), c.name]));
      const cleanSearchLogs = (searchLogsTwoPeriods || []).filter(
        (s) => !s.user_id || isCleanUser(s.user_id)
      );
      const curSearchLogs = cleanSearchLogs.filter((s) => inCurrent(s.searched_at));
      const prevSearchLogs = cleanSearchLogs.filter((s) => !inCurrent(s.searched_at));
      return buildSearchDemandInsights({
        curLogs: curSearchLogs,
        prevLogs: prevSearchLogs,
        categoryNameMap,
      });
    })(),
    categoryBreakdown,
    hourlyBreakdown: hourlyMap,
    weekdayHourHeatmap: heatmapGrid,
    abandonedCarts,
    productInsights,
    promoImpact: {
      promoItemsSold: curPromoSold,
      regularItemsSold: curRegularSold,
      promoSharePct: curPromoPct,
      voucherOrdersCount,
      voucherOrderPct,
      activeCampaignsCount,
    },
    rfm: computeRfmSegments(cleanAllOrders, nowMs, activeProspectIds, userEmailMap),
    rfmGrid: buildRfmGrid5x5(cleanAllOrders, nowMs),
    cohorts: buildCohortRetention(cleanAllOrders),
    churnDiagnostics: computeChurnDiagnostics({
      allOrders: cleanAllOrders,
      shopOrders: allShopOrdersDiag.filter((so) => isCleanUser(so.parentOrder?.user_id)),
      returnRequests: returnRequestsRaw.filter((rr) => isCleanUser(rr.user_id)),
      lowReviews: lowReviewsRaw.filter((rev) => isCleanUser(rev.user_id)),
      cartItems: cartsTwoPeriods.filter((c) => isCleanUser(c.user_id)),
      views: viewsTwoPeriods.filter((v) => isCleanUser(v.user_id)),
      loginLogs: loginLogsRaw,
      nowMs,
    }),
  };
};

const getDashboardData = async (range = "30d", filters = {}, excludedUserIds = []) => {
  const safeRange = RANGE_DAYS[range] ? range : "30d";
  const ttlSeconds = safeRange === "today" ? 30 : 300;
  const catKey = filters?.categoryId || "all";
  const shopKey = filters?.shopId || "all";
  const cacheKey = `analytics:dashboard:v7:${safeRange}:c${catKey}:s${shopKey}:${excludedUserIds.join(",")}`;
  return getOrSetCache(cacheKey, () => computeDashboardData(safeRange, filters, excludedUserIds), ttlSeconds);
};

export default {
  getVietnamHour,
  calcDeltaPct,
  computeRfmSegments,
  computeChurnDiagnostics,
  getDashboardData,
};
