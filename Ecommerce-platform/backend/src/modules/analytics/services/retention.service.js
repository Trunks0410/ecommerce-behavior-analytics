import { VN_OFFSET_MS, maskEmail } from "./analytics.helpers.js";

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

export const buildRfmGrid5x5 = (orders = [], nowMs = Date.now()) => {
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

export const buildCohortRetention = (orders = []) => {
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
