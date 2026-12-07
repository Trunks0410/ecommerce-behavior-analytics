import { Op } from "sequelize";
import fs from "fs";
import path from "path";
import db from "../../database/models/index.js";
import { getOrSetCache } from "../../core/cache/redis.js";
import behaviorBufferService from "../product/behaviorBuffer.service.js";

const RANGE_DAYS = {
  today: 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const VN_WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"]; // getUTCDay(): 0 = CN

export const getVietnamHour = (dateVal) => {
  const ts = new Date(dateVal).getTime();
  if (!Number.isFinite(ts)) return 0;
  return new Date(ts + VN_OFFSET_MS).getUTCHours();
};

export const getVietnamDayOfWeek = (dateVal) => {
  const ts = new Date(dateVal).getTime();
  if (!Number.isFinite(ts)) return 0;
  return new Date(ts + VN_OFFSET_MS).getUTCDay(); // 0=CN, 1=T2..6=T7
};

export const getVietnamDateLabel = (dateVal, includeHour = false) => {
  const ts = new Date(dateVal).getTime();
  const vn = new Date((Number.isFinite(ts) ? ts : Date.now()) + VN_OFFSET_MS);
  if (includeHour) {
    return `${String(vn.getUTCHours()).padStart(2, "0")}:00`;
  }
  return `${String(vn.getUTCDate()).padStart(2, "0")}/${String(vn.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const calcDeltaPct = (current, previous) => {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur > 0 ? 100 : 0;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
};

export const maskEmail = (email = "") => {
  const str = String(email || "");
  const [local, domain] = str.split("@");
  if (!domain) return str ? `${str.slice(0, 2)}***` : "Khách ẩn danh";
  const prefix = local.slice(0, Math.min(3, local.length));
  return `${prefix}***@${domain}`;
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

/**
 * Tính phân khúc RFM đầy đủ (Recency + Frequency + Monetary) + nhóm "Khách mới chưa mua" + danh sách khách hàng mẫu
 */
export const computeRfmSegments = (orders = [], nowMs = Date.now(), nonBuyerActiveUserIds = [], userEmailMap = new Map()) => {
  const byUser = new Map();
  for (const o of orders) {
    const uid = Number(o.user_id);
    if (!uid) continue;
    const ts = o.created_at ? new Date(o.created_at).getTime() : nowMs;
    const amount = Number(o.total_amount) || 0;
    const prev = byUser.get(uid) || { lastTs: 0, freq: 0, monetary: 0 };
    byUser.set(uid, {
      lastTs: Math.max(prev.lastTs, ts),
      freq: prev.freq + 1,
      monetary: prev.monetary + amount,
    });
  }

  const monetaryValues = Array.from(byUser.values())
    .map((u) => u.monetary)
    .sort((a, b) => a - b);
  const medianMonetary =
    monetaryValues.length > 0 ? monetaryValues[Math.floor(monetaryValues.length / 2)] : 500000;
  const highMonetaryThreshold = Math.max(500000, medianMonetary);

  const prospectIds = new Set();
  for (const rawUid of nonBuyerActiveUserIds) {
    const uid = Number(rawUid);
    if (uid > 0 && !byUser.has(uid)) prospectIds.add(uid);
  }

  const buckets = {
    champions: {
      segment: "Khách hàng VIP (Champions)",
      color: "#10b981",
      description: "Mua gần đây (≤14 ngày), tần suất cao (≥3 đơn) & chi tiêu vượt mức trung vị",
      count: 0,
      totalValue: 0,
      customers: [],
    },
    loyal: {
      segment: "Khách hàng thân thiết",
      color: "#3b82f6",
      description: "Mua sắm đều đặn (≤30 ngày, ≥2 đơn), nên gợi ý mua kèm",
      count: 0,
      totalValue: 0,
      customers: [],
    },
    potential: {
      segment: "Khách tiềm năng",
      color: "#8b5cf6",
      description: "Mới phát sinh đơn gần đây (≤30 ngày), nên tặng voucher cho đơn thứ 2",
      count: 0,
      totalValue: 0,
      customers: [],
    },
    prospects: {
      segment: "Khách mới chưa mua",
      color: "#06b6d4",
      description: "Đã xem sản phẩm hoặc thêm giỏ hàng nhưng chưa chốt đơn đầu tiên — dễ kích hoạt nhất",
      count: prospectIds.size,
      totalValue: 0,
      customers: Array.from(prospectIds)
        .slice(0, 15)
        .map((uid) => ({
          userId: uid,
          maskedName: maskEmail(userEmailMap.get(uid) || `user_${uid}`),
          ordersCount: 0,
          totalSpent: 0,
          lastOrderAt: null,
        })),
    },
    atRisk: {
      segment: "Có nguy cơ rời bỏ",
      color: "#f59e0b",
      description: "Đã lâu chưa quay lại (31–60 ngày), cần gửi thông báo & voucher kích cầu",
      count: 0,
      totalValue: 0,
      customers: [],
    },
    hibernating: {
      segment: "Ngủ đông (>60 ngày)",
      color: "#ef4444",
      description: "Ít tương tác & lâu chưa mua lại (>60 ngày)",
      count: 0,
      totalValue: 0,
      customers: [],
    },
  };

  let grandTotalValue = 0;
  for (const [uid, u] of byUser.entries()) {
    const recencyDays = Math.max(0, (nowMs - u.lastTs) / (24 * 60 * 60 * 1000));
    let key = "potential";
    if (recencyDays <= 14 && u.freq >= 3 && u.monetary >= highMonetaryThreshold) key = "champions";
    else if (recencyDays <= 30 && u.freq >= 2) key = "loyal";
    else if (recencyDays <= 30) key = "potential";
    else if (recencyDays <= 60) key = "atRisk";
    else key = "hibernating";

    buckets[key].count++;
    buckets[key].totalValue += u.monetary;
    grandTotalValue += u.monetary;

    if (buckets[key].customers.length < 15) {
      buckets[key].customers.push({
        userId: uid,
        maskedName: maskEmail(userEmailMap.get(uid) || `user_${uid}`),
        ordersCount: u.freq,
        totalSpent: Math.round(u.monetary),
        lastOrderAt: new Date(u.lastTs).toISOString(),
      });
    }
  }

  const totalUsers = Math.max(1, byUser.size + prospectIds.size);
  const safeRev = Math.max(1, grandTotalValue);

  return Object.values(buckets).map((b) => ({
    segment: b.segment,
    count: b.count,
    percentage: Number(((b.count / totalUsers) * 100).toFixed(1)),
    revenueSharePct: Number(((b.totalValue / safeRev) * 100).toFixed(1)),
    totalRevenue: Math.round(b.totalValue),
    avgOrderValue: b.count > 0 ? Math.round(b.totalValue / b.count) : 0,
    color: b.color,
    description: b.description,
    customers: b.customers,
    sampleUserIds: b.customers.map((c) => c.userId),
  }));
};

const buildRfmGrid5x5 = (orders = [], nowMs = Date.now()) => {
  const byUser = new Map();
  for (const o of orders) {
    const uid = Number(o.user_id);
    if (!uid) continue;
    const ts = o.created_at ? new Date(o.created_at).getTime() : nowMs;
    const prev = byUser.get(uid) || { lastTs: 0, freq: 0, monetary: 0 };
    byUser.set(uid, {
      lastTs: Math.max(prev.lastTs, ts),
      freq: prev.freq + 1,
      monetary: prev.monetary + (Number(o.total_amount) || 0),
    });
  }

  // R score: 5 (<=7d), 4 (<=14d), 3 (<=30d), 2 (<=60d), 1 (>60d)
  // F score: 1 (1), 2 (2), 3 (3), 4 (4), 5 (>=5)
  const grid = [];
  for (let f = 5; f >= 1; f--) {
    const row = [];
    for (let r = 1; r <= 5; r++) {
      row.push({ r, f, count: 0, totalSpent: 0 });
    }
    grid.push(row);
  }

  for (const u of byUser.values()) {
    const days = Math.max(0, (nowMs - u.lastTs) / (24 * 60 * 60 * 1000));
    const r = days <= 7 ? 5 : days <= 14 ? 4 : days <= 30 ? 3 : days <= 60 ? 2 : 1;
    const f = Math.min(5, Math.max(1, u.freq));
    const cell = grid[5 - f][r - 1];
    cell.count += 1;
    cell.totalSpent += u.monetary;
  }

  return grid;
};

const buildCohortRetention = (orders = []) => {
  const firstMonthByUser = new Map();
  const activeMonthsByUser = new Map();

  for (const o of orders) {
    const uid = Number(o.user_id);
    if (!uid || !o.created_at) continue;
    const d = new Date(new Date(o.created_at).getTime() + VN_OFFSET_MS);
    const ym = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const label = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

    const prevFirst = firstMonthByUser.get(uid);
    if (!prevFirst || ym < prevFirst.ym) {
      firstMonthByUser.set(uid, { ym, label });
    }
    if (!activeMonthsByUser.has(uid)) activeMonthsByUser.set(uid, new Set());
    activeMonthsByUser.get(uid).add(ym);
  }

  const cohortsMap = new Map();
  for (const [uid, first] of firstMonthByUser.entries()) {
    if (!cohortsMap.has(first.label)) {
      cohortsMap.set(first.label, { cohort: first.label, ym: first.ym, users: [] });
    }
    cohortsMap.get(first.label).users.push(uid);
  }

  const sortedCohorts = Array.from(cohortsMap.values())
    .sort((a, b) => a.ym - b.ym)
    .slice(-6);

  return sortedCohorts.map((c) => {
    const size = c.users.length;
    const offsets = [0, 1, 2, 3, 4, 5].map((m) => {
      if (m === 0) return 100;
      let retained = 0;
      for (const uid of c.users) {
        if (activeMonthsByUser.get(uid)?.has(c.ym + m)) retained++;
      }
      return size > 0 ? Number(((retained / size) * 100).toFixed(1)) : 0;
    });
    return { cohort: c.cohort, size, retention: offsets };
  });
};

const DAY_MS = 24 * 3600 * 1000;

export const computeChurnDiagnostics = ({
  allOrders = [],
  shopOrders = [],
  returnRequests = [],
  lowReviews = [],
  cartItems = [],
  views = [],
  loginLogs = [],
  nowMs = Date.now(),
} = {}) => {
  const latestOrderByUser = new Map();
  const latestPaidOrderByUser = new Map();
  const unpaidUsers = new Set();
  const userEmailById = new Map();

  for (const o of allOrders) {
    const uid = Number(o.user_id);
    if (!uid) continue;
    const ts = o.created_at ? new Date(o.created_at).getTime() : 0;
    if (o.user?.email) userEmailById.set(uid, String(o.user.email).toLowerCase());
    if (ts > (latestOrderByUser.get(uid) || 0)) latestOrderByUser.set(uid, ts);
    if (o.payment_status === "PAID") {
      if (ts > (latestPaidOrderByUser.get(uid) || 0)) latestPaidOrderByUser.set(uid, ts);
    } else if (["FAILED", "UNPAID", "PENDING"].includes(String(o.payment_status || "").toUpperCase())) {
      unpaidUsers.add(uid);
    }
  }

  const latestLoginByEmail = new Map();
  for (const l of loginLogs) {
    const key = String(l.email_or_phone || "").trim().toLowerCase();
    const ts = l.attempted_at ? new Date(l.attempted_at).getTime() : 0;
    if (key && ts > (latestLoginByEmail.get(key) || 0)) latestLoginByEmail.set(key, ts);
  }

  const viewCountByUser = new Map();
  const latestViewByUser = new Map();
  for (const v of views) {
    const uid = Number(v.user_id);
    if (!uid) continue;
    viewCountByUser.set(uid, (viewCountByUser.get(uid) || 0) + 1);
    const ts = v.viewed_at ? new Date(v.viewed_at).getTime() : 0;
    if (ts > (latestViewByUser.get(uid) || 0)) latestViewByUser.set(uid, ts);
  }

  let leftWebsiteCount = 0;
  let activeButStoppedBuyingCount = 0;
  const lapsedOrderUsers = new Set();

  for (const [uid, lastOrderTs] of latestOrderByUser.entries()) {
    const daysSinceOrder = (nowMs - lastOrderTs) / DAY_MS;
    if (daysSinceOrder > 30) {
      lapsedOrderUsers.add(uid);
      const email = userEmailById.get(uid);
      const lastVisitTs = Math.max(
        latestViewByUser.get(uid) || 0,
        email ? latestLoginByEmail.get(email) || 0 : 0
      );
      const daysSinceVisit = lastVisitTs > 0 ? (nowMs - lastVisitTs) / DAY_MS : daysSinceOrder;
      if (daysSinceVisit > 30) leftWebsiteCount += 1;
      else activeButStoppedBuyingCount += 1;
    }
  }

  const cancelledUsers = new Set();
  let cancelledOrderCount = 0;
  const slowDeliveryUsers = new Set();
  let slowDeliveryTotalDays = 0;
  let slowDeliveryOrders = 0;

  for (const so of shopOrders) {
    const uid = Number(so.parentOrder?.user_id || so.user_id);
    if (!uid) continue;
    if (["CANCELLED", "FAILED", "CANCEL_REQUESTED"].includes(so.status)) {
      cancelledOrderCount += 1;
      cancelledUsers.add(uid);
    }
    if (so.delivered_at && so.created_at) {
      const deliveryDays = (new Date(so.delivered_at).getTime() - new Date(so.created_at).getTime()) / DAY_MS;
      if (deliveryDays > 5) {
        slowDeliveryUsers.add(uid);
        slowDeliveryTotalDays += deliveryDays;
        slowDeliveryOrders += 1;
      }
    }
  }

  const returnUsers = new Set();
  const reasonCounter = new Map();
  for (const rr of returnRequests) {
    const uid = Number(rr.user_id);
    if (uid) returnUsers.add(uid);
    const reasonText = String(rr.reason || "").trim();
    if (reasonText) {
      reasonCounter.set(reasonText, (reasonCounter.get(reasonText) || 0) + 1);
    }
  }
  const topReturnReasons = Array.from(reasonCounter.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));

  const paymentFrictionUsers = new Set();
  for (const uid of unpaidUsers) {
    const paidTs = latestPaidOrderByUser.get(uid) || 0;
    const orderTs = latestOrderByUser.get(uid) || 0;
    if (paidTs < orderTs || paidTs === 0) {
      paymentFrictionUsers.add(uid);
    }
  }

  const lowRatingUsers = new Set();
  for (const rev of lowReviews) {
    const uid = Number(rev.user_id);
    if (uid) lowRatingUsers.add(uid);
  }

  const cartDropUsers = new Set();
  let outOfStockCartItems = 0;
  for (const c of cartItems) {
    const uid = Number(c.user_id);
    if (!uid) continue;
    const stock = Number(c.variant?.stock_quantity ?? 1);
    if (stock <= 0) outOfStockCartItems += 1;
    const lastOrderTs = latestOrderByUser.get(uid) || 0;
    const addedTs = c.added_at ? new Date(c.added_at).getTime() : 0;
    if (addedTs > lastOrderTs) {
      cartDropUsers.add(uid);
    }
  }

  const browseNoBuyUsers = new Set();
  for (const [uid, cnt] of viewCountByUser.entries()) {
    if (cnt >= 3 && !latestOrderByUser.has(uid) && !cartDropUsers.has(uid)) {
      browseNoBuyUsers.add(uid);
    }
  }

  const firstPurchaseDropoffSet = new Set([...browseNoBuyUsers]);
  for (const uid of cartDropUsers) {
    if (!latestOrderByUser.has(uid)) firstPurchaseDropoffSet.add(uid);
  }

  const rawCauses = [
    {
      id: "cancelled_orders",
      cause: "Đơn bị hủy hoặc giao thất bại",
      stage: "Sau đặt hàng",
      affectedUsers: cancelledUsers.size,
      evidence:
        cancelledOrderCount > 0
          ? `${cancelledOrderCount} đơn hủy/thất bại (${cancelledUsers.size} khách)`
          : "Không ghi nhận đơn hủy",
      action: "Rà soát shop có tỷ lệ hủy cao và đối soát lỗi giao vận.",
    },
    {
      id: "return_requests",
      cause: "Phát sinh trả hàng / hoàn tiền",
      stage: "Sau nhận hàng",
      affectedUsers: returnUsers.size,
      evidence:
        topReturnReasons.length > 0
          ? `Lý do chính: "${topReturnReasons[0].reason}" (${topReturnReasons[0].count} lượt)`
          : returnRequests.length > 0
          ? `${returnRequests.length} yêu cầu trả hàng`
          : "Không phát sinh yêu cầu trả hàng",
      action: "Kiểm tra chất lượng hàng và độ chính xác mô tả của shop bị hoàn.",
    },
    {
      id: "payment_friction",
      cause: "Chưa hoàn tất hoặc lỗi thanh toán",
      stage: "Thanh toán",
      affectedUsers: paymentFrictionUsers.size,
      evidence:
        paymentFrictionUsers.size > 0
          ? `${paymentFrictionUsers.size} khách có đơn gần nhất chưa thanh toán`
          : "Không ghi nhận đơn kẹt thanh toán",
      action: "Kiểm tra cổng thanh toán và bổ sung luồng thanh toán lại.",
    },
    {
      id: "low_rating",
      cause: "Đánh giá sản phẩm thấp (1–2 sao)",
      stage: "Sau nhận hàng",
      affectedUsers: lowRatingUsers.size,
      evidence:
        lowReviews.length > 0
          ? `${lowReviews.length} đánh giá 1–2 sao từ ${lowRatingUsers.size} khách`
          : "Không có đánh giá 1–2 sao",
      action: "Xử lý phản hồi tiêu cực và giảm ưu tiên hiển thị sản phẩm điểm thấp.",
    },
    {
      id: "slow_delivery",
      cause: "Giao hàng chậm (> 5 ngày)",
      stage: "Giao nhận",
      affectedUsers: slowDeliveryUsers.size,
      evidence:
        slowDeliveryOrders > 0
          ? `${slowDeliveryOrders} đơn giao chậm, trung bình ${(slowDeliveryTotalDays / slowDeliveryOrders).toFixed(1)} ngày`
          : "Không có đơn giao quá 5 ngày",
      action: "Cảnh báo thời gian chuẩn bị hàng và tối ưu phân tuyến giao vận.",
    },
    {
      id: "cart_dropoff",
      cause: "Bỏ giỏ hàng / Hết hàng trong giỏ",
      stage: "Trước mua",
      affectedUsers: cartDropUsers.size,
      evidence:
        cartDropUsers.size > 0
          ? `${cartDropUsers.size} khách còn sản phẩm trong giỏ (${outOfStockCartItems} dòng hết hàng)`
          : "Không có giỏ hàng tồn đọng",
      action: "Kiểm tra phí vận chuyển, tồn kho biến thể và giá cuối lúc thanh toán.",
    },
    {
      id: "browse_no_buy",
      cause: "Xem nhiều nhưng không thêm giỏ",
      stage: "Khám phá",
      affectedUsers: browseNoBuyUsers.size,
      evidence:
        browseNoBuyUsers.size > 0
          ? `${browseNoBuyUsers.size} khách xem từ 3 sản phẩm nhưng chưa thêm giỏ`
          : "Không có nhóm xem nhiều chưa thêm giỏ",
      action: "Tối ưu độ liên quan tìm kiếm/gợi ý, giá bán và thông tin sản phẩm.",
    },
  ];

  const totalCauseHits = rawCauses.reduce((s, c) => s + c.affectedUsers, 0);
  const causes = rawCauses
    .map((c) => ({
      ...c,
      sharePct: totalCauseHits > 0 ? Number(((c.affectedUsers / totalCauseHits) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.affectedUsers - a.affectedUsers);

  return {
    summary: {
      leftWebsiteCount,
      activeButStoppedBuyingCount,
      firstPurchaseDropoffCount: firstPurchaseDropoffSet.size,
      totalAtRiskOrDropped: lapsedOrderUsers.size + firstPurchaseDropoffSet.size,
    },
    causes,
    topReturnReasons,
  };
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

  // 1. Phễu 4 bước đồng nhất theo NGƯỜI DÙNG DUY NHẤT (Unique Users)
  const completedBuyerSet = new Set();
  for (const so of shopOrdersInRange) {
    if (["DELIVERED", "COMPLETED"].includes(so.status)) {
      const uid = Number(so.parentOrder?.user_id);
      if (uid > 0 && isCleanUser(uid)) completedBuyerSet.add(uid);
    }
  }
  for (const o of curOrders) {
    if (o.payment_status === "PAID" && o.user_id) completedBuyerSet.add(Number(o.user_id));
  }

  const checkoutUserSet = new Set(completedBuyerSet);
  for (const o of curOrders) if (o.user_id) checkoutUserSet.add(Number(o.user_id));

  const intentUserSet = new Set(checkoutUserSet);
  for (const c of curCarts) if (c.user_id) intentUserSet.add(Number(c.user_id));
  for (const w of curWishlists) if (w.user_id) intentUserSet.add(Number(w.user_id));

  const viewerUserSet = new Set(intentUserSet);
  for (const v of curViews) if (v.user_id) viewerUserSet.add(Number(v.user_id));

  // Kỳ trước
  const prevCompletedSet = new Set(prevOrders.filter((o) => o.payment_status === "PAID").map((o) => Number(o.user_id)).filter(Boolean));
  const prevBuyerSet = new Set([...prevCompletedSet, ...prevOrders.map((o) => Number(o.user_id)).filter(Boolean)]);
  const prevIntentSet = new Set([
    ...prevBuyerSet,
    ...prevCarts.map((c) => Number(c.user_id)).filter(Boolean),
    ...prevWishlists.map((w) => Number(w.user_id)).filter(Boolean),
  ]);
  const prevViewerSet = new Set([...prevIntentSet, ...prevViews.map((v) => Number(v.user_id)).filter(Boolean)]);

  const curUniqueViewers = viewerUserSet.size;
  const curUniqueIntent = intentUserSet.size;
  const curUniqueBuyers = checkoutUserSet.size;
  const curCompletedBuyers = completedBuyerSet.size;

  const pct = (val, base) => Number(((val / Math.max(1, base)) * 100).toFixed(1));
  const buildFunnelSteps = (v, intent, buy, comp) => [
    { stepNumber: 1, step: "Người dùng xem sản phẩm", count: v, rate: 100, dropoff: 0, description: "Số người dùng duy nhất đã xem sản phẩm trong kỳ" },
    { stepNumber: 2, step: "Người thêm giỏ hoặc yêu thích", count: intent, rate: pct(intent, v), dropoff: Number(Math.max(0, 100 - pct(intent, v)).toFixed(1)), description: "Số người dùng duy nhất thể hiện ý định mua (đã khử trùng)" },
    { stepNumber: 3, step: "Người tạo đơn hàng (Checkout)", count: buy, rate: pct(buy, v), dropoff: Number(Math.max(0, 100 - pct(buy, intent)).toFixed(1)), description: "Số người dùng duy nhất tiến hành đặt hàng" },
    { stepNumber: 4, step: "Người hoàn tất đơn / Đã thanh toán", count: comp, rate: pct(comp, v), dropoff: Number(Math.max(0, 100 - pct(comp, buy)).toFixed(1)), description: "Số người dùng duy nhất có đơn đã thanh toán hoặc giao thành công" },
  ];

  const funnel = buildFunnelSteps(curUniqueViewers, curUniqueIntent, curUniqueBuyers, curCompletedBuyers);
  const prevFunnel = buildFunnelSteps(prevViewerSet.size, prevIntentSet.size, prevBuyerSet.size, prevCompletedSet.size);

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
  if (top3GoldenHours.length > 0) {
    todos.push({
      severity: "info",
      text: `Khung giờ vàng chốt đơn mạnh nhất: ${top3GoldenHours.join(", ")} — ưu tiên lên lịch Flash Sale & thông báo đẩy vào các giờ này.`,
      targetTab: "hourly",
    });
  }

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
  const cacheKey = `analytics:dashboard:v4:${safeRange}:c${catKey}:s${shopKey}:${excludedUserIds.join(",")}`;
  return getOrSetCache(cacheKey, () => computeDashboardData(safeRange, filters, excludedUserIds), ttlSeconds);
};

export default {
  getVietnamHour,
  calcDeltaPct,
  computeRfmSegments,
  computeChurnDiagnostics,
  getDashboardData,
};
