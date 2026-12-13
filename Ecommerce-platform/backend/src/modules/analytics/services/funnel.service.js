/**
 * Xây dựng Phễu chuyển đổi 4 bước đồng nhất theo Người dùng duy nhất (Unique Users)
 * kèm bóc tách chi tiết (breakdown) cho từng bước và so sánh kỳ trước.
 */
export const buildConversionFunnel = ({
  curOrders = [],
  prevOrders = [],
  shopOrdersInRange = [],
  curCarts = [],
  prevCarts = [],
  curWishlists = [],
  prevWishlists = [],
  curViews = [],
  prevViews = [],
  isCleanUser = () => true,
}) => {
  const deliveredUserSet = new Set();
  let deliveredShopOrderCount = 0;
  for (const so of shopOrdersInRange) {
    if (["DELIVERED", "COMPLETED"].includes(so.status)) {
      deliveredShopOrderCount += 1;
      const uid = Number(so.parentOrder?.user_id);
      if (uid > 0 && isCleanUser(uid)) deliveredUserSet.add(uid);
    }
  }

  const paidUserSet = new Set();
  let paidOrderCount = 0;
  const onlineOrderUserSet = new Set();
  let onlineOrderCount = 0;
  const codOrderUserSet = new Set();
  let codOrderCount = 0;

  for (const o of curOrders) {
    const uid = Number(o.user_id);
    if (o.payment_status === "PAID") {
      paidOrderCount += 1;
      if (uid > 0) paidUserSet.add(uid);
    }
    const method = String(o.payment_method || "COD").toUpperCase();
    if (method === "COD") {
      codOrderCount += 1;
      if (uid > 0) codOrderUserSet.add(uid);
    } else {
      onlineOrderCount += 1;
      if (uid > 0) onlineOrderUserSet.add(uid);
    }
  }

  const completedBuyerSet = new Set([...deliveredUserSet, ...paidUserSet]);
  const bothCompletedCount = [...paidUserSet].filter((uid) => deliveredUserSet.has(uid)).length;

  const checkoutUserSet = new Set(completedBuyerSet);
  for (const o of curOrders) if (o.user_id) checkoutUserSet.add(Number(o.user_id));

  const cartUserSet = new Set();
  for (const c of curCarts) if (c.user_id) cartUserSet.add(Number(c.user_id));
  const wishlistUserSet = new Set();
  for (const w of curWishlists) if (w.user_id) wishlistUserSet.add(Number(w.user_id));
  const bothIntentCount = [...cartUserSet].filter((uid) => wishlistUserSet.has(uid)).length;

  const intentUserSet = new Set([...checkoutUserSet, ...cartUserSet, ...wishlistUserSet]);
  const directCheckoutOnlyCount = [...checkoutUserSet].filter(
    (uid) => !cartUserSet.has(uid) && !wishlistUserSet.has(uid)
  ).length;

  const rawViewerSet = new Set();
  for (const v of curViews) if (v.user_id) rawViewerSet.add(Number(v.user_id));
  const viewerUserSet = new Set([...intentUserSet, ...rawViewerSet]);
  const indirectViewerCount = [...intentUserSet].filter((uid) => !rawViewerSet.has(uid)).length;

  // Kỳ trước
  const prevCompletedSet = new Set(
    prevOrders.filter((o) => o.payment_status === "PAID").map((o) => Number(o.user_id)).filter(Boolean)
  );
  const prevBuyerSet = new Set([
    ...prevCompletedSet,
    ...prevOrders.map((o) => Number(o.user_id)).filter(Boolean),
  ]);
  const prevIntentSet = new Set([
    ...prevBuyerSet,
    ...prevCarts.map((c) => Number(c.user_id)).filter(Boolean),
    ...prevWishlists.map((w) => Number(w.user_id)).filter(Boolean),
  ]);
  const prevViewerSet = new Set([
    ...prevIntentSet,
    ...prevViews.map((v) => Number(v.user_id)).filter(Boolean),
  ]);

  const curUniqueViewers = viewerUserSet.size;
  const curUniqueIntent = intentUserSet.size;
  const curUniqueBuyers = checkoutUserSet.size;
  const curCompletedBuyers = completedBuyerSet.size;

  const pct = (val, base) => Number(((val / Math.max(1, base)) * 100).toFixed(1));
  const buildFunnelSteps = (v, intent, buy, comp, breakdowns = null) => [
    {
      stepNumber: 1,
      step: "Xem sản phẩm",
      count: v,
      rate: 100,
      dropoff: 0,
      description: "Người dùng đã xem sản phẩm trong kỳ",
      breakdown: breakdowns ? breakdowns.step1 : [],
    },
    {
      stepNumber: 2,
      step: "Thêm giỏ hàng / Yêu thích",
      count: intent,
      rate: pct(intent, v),
      dropoff: Number(Math.max(0, 100 - pct(intent, v)).toFixed(1)),
      description: "Người dùng thêm giỏ hàng, lưu yêu thích hoặc mua ngay",
      breakdown: breakdowns ? breakdowns.step2 : [],
    },
    {
      stepNumber: 3,
      step: "Tạo đơn hàng (Checkout)",
      count: buy,
      rate: pct(buy, v),
      dropoff: Number(Math.max(0, 100 - pct(buy, intent)).toFixed(1)),
      description: "Người dùng đã tạo đơn hàng",
      breakdown: breakdowns ? breakdowns.step3 : [],
    },
    {
      stepNumber: 4,
      step: "Đã thanh toán / Hoàn tất đơn",
      count: comp,
      rate: pct(comp, v),
      dropoff: Number(Math.max(0, 100 - pct(comp, buy)).toFixed(1)),
      description: "Người dùng có đơn đã thanh toán hoặc giao thành công",
      breakdown: breakdowns ? breakdowns.step4 : [],
    },
  ];

  const curBreakdowns = {
    step1: [
      { label: "Xem trang chi tiết sản phẩm", users: rawViewerSet.size, count: curViews.length, unit: "lượt xem" },
      { label: "Thao tác giỏ / đơn không qua chi tiết", users: indirectViewerCount, count: null, unit: null },
    ],
    step2: [
      { label: "Thêm vào giỏ hàng", users: cartUserSet.size, count: curCarts.length, unit: "mục giỏ" },
      { label: "Lưu yêu thích (Wishlist)", users: wishlistUserSet.size, count: curWishlists.length, unit: "lượt lưu" },
      { label: "Thực hiện cả giỏ hàng và yêu thích", users: bothIntentCount, count: null, unit: null },
      { label: "Đặt mua trực tiếp (không qua giỏ / yêu thích)", users: directCheckoutOnlyCount, count: null, unit: null },
    ],
    step3: [
      { label: "Thanh toán khi nhận hàng (COD)", users: codOrderUserSet.size, count: codOrderCount, unit: "đơn" },
      { label: "Thanh toán trực tuyến (VNPay / SePay)", users: onlineOrderUserSet.size, count: onlineOrderCount, unit: "đơn" },
    ],
    step4: [
      { label: "Đã thanh toán (PAID)", users: paidUserSet.size, count: paidOrderCount, unit: "đơn" },
      { label: "Đã giao / Hoàn tất (DELIVERED / COMPLETED)", users: deliveredUserSet.size, count: deliveredShopOrderCount, unit: "đơn shop" },
      { label: "Đạt cả hai (Đã thanh toán & Đã giao)", users: bothCompletedCount, count: null, unit: null },
      { label: "Đã tạo đơn nhưng chưa thanh toán / chưa giao", users: Math.max(0, checkoutUserSet.size - completedBuyerSet.size), count: null, unit: null },
    ],
  };

  return {
    funnel: buildFunnelSteps(curUniqueViewers, curUniqueIntent, curUniqueBuyers, curCompletedBuyers, curBreakdowns),
    prevFunnel: buildFunnelSteps(prevViewerSet.size, prevIntentSet.size, prevBuyerSet.size, prevCompletedSet.size),
    viewerUserSet,
    intentUserSet,
    checkoutUserSet,
    completedBuyerSet,
    curUniqueViewers,
    curUniqueIntent,
    curUniqueBuyers,
    curCompletedBuyers,
    prevViewerSet,
    prevIntentSet,
    prevBuyerSet,
    prevCompletedSet,
  };
};

/**
 * Đối chiếu tỷ lệ hủy đơn & hoàn trả theo phương thức thanh toán và việc sử dụng voucher sàn.
 */
export const buildCancelAnalysis = ({ curOrders = [], shopOrdersInRange = [] }) => {
  const cancelledParentIds = new Set();
  const returnedParentIds = new Set();

  for (const so of shopOrdersInRange) {
    const pid = Number(so.parent_order_id);
    if (!pid) continue;
    if (so.status === "CANCELLED") cancelledParentIds.add(pid);
    if (so.status === "RETURNED") returnedParentIds.add(pid);
  }

  const byMethodMap = new Map();
  const byVoucherMap = new Map([
    ["Có dùng voucher sàn", { group: "Có dùng voucher sàn", totalOrders: 0, cancelled: 0, returned: 0 }],
    ["Không dùng voucher", { group: "Không dùng voucher", totalOrders: 0, cancelled: 0, returned: 0 }],
  ]);

  for (const o of curOrders) {
    const pid = Number(o.id);
    const isCancelled = cancelledParentIds.has(pid);
    const isReturned = returnedParentIds.has(pid);

    const method = String(o.payment_method || "COD").toUpperCase();
    const mEntry = byMethodMap.get(method) || { method, totalOrders: 0, cancelled: 0, returned: 0 };
    mEntry.totalOrders += 1;
    if (isCancelled) mEntry.cancelled += 1;
    if (isReturned) mEntry.returned += 1;
    byMethodMap.set(method, mEntry);

    const vKey = o.platform_coupon_id ? "Có dùng voucher sàn" : "Không dùng voucher";
    const vEntry = byVoucherMap.get(vKey);
    vEntry.totalOrders += 1;
    if (isCancelled) vEntry.cancelled += 1;
    if (isReturned) vEntry.returned += 1;
  }

  const finalize = (row) => ({
    ...row,
    cancelRate: row.totalOrders > 0 ? Number(((row.cancelled / row.totalOrders) * 100).toFixed(1)) : 0,
    returnRate: row.totalOrders > 0 ? Number(((row.returned / row.totalOrders) * 100).toFixed(1)) : 0,
  });

  return {
    byPaymentMethod: Array.from(byMethodMap.values())
      .map(finalize)
      .sort((a, b) => b.totalOrders - a.totalOrders),
    byVoucher: Array.from(byVoucherMap.values()).map(finalize),
  };
};
