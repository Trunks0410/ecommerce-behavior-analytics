import { Op } from "sequelize";
import db from "../../database/models/index.js";
import cartService from "../cart/cart.service.js";
import notificationService from "../notification/notification.service.js";
import translateService from "../translate/translate.service.js";
import { createGhnShipment } from "../shipment/ghn.service.js";
import { calculateUnifiedShippingFee } from "../shipment/shipment.controller.js";
import { UTE_STATES, UPDATE_SOURCES, COD_RECONCILIATION_STATUS } from "../shipment/uteStateMachine.js";

const generateOrderCode = (prefix = "ORD") => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `${prefix}-${dateStr}-${random}`;
};

const getDescendantCategories = async (categoryId) => {
  const descendants = [categoryId];
  let currentLevel = [categoryId];

  while (currentLevel.length > 0) {
    const children = await db.Category.findAll({
      where: { parent_id: { [db.Sequelize.Op.in]: currentLevel } },
      attributes: ['id']
    });
    
    if (children.length > 0) {
      const childIds = children.map(c => c.id);
      descendants.push(...childIds);
      currentLevel = childIds;
    } else {
      currentLevel = [];
    }
  }

  return descendants;
};

const validateAndComputeCoupon = async ({ userId, coupon, code, subtotal, items, label }) => {
  if (!coupon || coupon.deleted_at) {
    throw new Error(`${label} ${code} không tồn tại hoặc không hợp lệ`);
  }

  const now = new Date();
  if (coupon.start_date && new Date(coupon.start_date) > now) {
    throw new Error(`${label} ${code} chưa đến thời gian sử dụng`);
  }
  if (coupon.end_date && new Date(coupon.end_date) < now) {
    throw new Error(`${label} ${code} đã hết hạn sử dụng`);
  }
  if (coupon.usage_limit !== null && coupon.usage_limit !== undefined && coupon.used_count >= coupon.usage_limit) {
    throw new Error(`${label} ${code} đã hết lượt sử dụng`);
  }

  const userCoupon = await db.UserCoupon.findOne({
    where: { user_id: userId, coupon_id: coupon.id },
  });
  if (userCoupon?.is_used) {
    throw new Error(`Bạn đã sử dụng ${label.toLowerCase()} ${code} rồi`);
  }
  if (!userCoupon) {
    throw new Error(`Bạn chưa lưu ${label.toLowerCase()} ${code}. Vui lòng lưu mã trước khi sử dụng.`);
  }

  const isNewUserVoucher = String(code || coupon.code || "").trim().toUpperCase() === "MEEMART50K";
  if (isNewUserVoucher) {
    const existingOrderCount = await db.ShopOrder.count({
      where: { status: { [Op.notIn]: ["CANCELLED", "FAILED"] } },
      include: [{
        model: db.ParentOrder,
        as: "parentOrder",
        required: true,
        where: { user_id: userId },
      }],
    });
    if (existingOrderCount > 0) {
      throw new Error(`Mã ${code} chỉ áp dụng cho đơn hàng đầu tiên của tài khoản mới`);
    }
  }

  let validSubtotal = subtotal;
  if (coupon.category_id) {
    validSubtotal = 0;
    const validCategoryIds = await getDescendantCategories(coupon.category_id);
    for (const item of items) {
      if (validCategoryIds.includes(item.category_id)) {
        validSubtotal += item.total_price;
      }
    }
    if (validSubtotal === 0) {
      throw new Error(`${label} ${code} không áp dụng cho danh mục sản phẩm bạn đang mua`);
    }
  }

  if (!isNewUserVoucher && validSubtotal < Number(coupon.min_order_amount || 0)) {
    throw new Error(`Đơn hàng chưa đạt mức tối thiểu ${Number(coupon.min_order_amount).toLocaleString("vi-VN")}₫ để áp dụng ${label.toLowerCase()} ${code}`);
  }

  const rawDiscount =
    coupon.discount_type === "PERCENT"
      ? (validSubtotal * Number(coupon.discount_value)) / 100
      : Number(coupon.discount_value);
  return coupon.max_discount ? Math.min(rawDiscount, Number(coupon.max_discount)) : rawDiscount;
};

const refundOrderCoupons = async (shopOrder) => {
  const userId = shopOrder?.parentOrder?.user_id;
  if (!userId) return;

  const refundSingleCoupon = async (couponId) => {
    if (!couponId) return;
    const [affected] = await db.UserCoupon.update(
      { is_used: false, used_at: null },
      { where: { user_id: userId, coupon_id: couponId, is_used: true } },
    );
    if (affected > 0) {
      await db.Coupon.decrement("used_count", {
        by: 1,
        where: { id: couponId, used_count: { [Op.gt]: 0 } },
      });
    }
  };

  if (shopOrder.shop_coupon_id) {
    await refundSingleCoupon(shopOrder.shop_coupon_id);
  }

  const platformCouponId = shopOrder.parentOrder?.platform_coupon_id;
  if (platformCouponId) {
    const activeSiblingCount = await db.ShopOrder.count({
      where: {
        parent_order_id: shopOrder.parent_order_id,
        id: { [Op.ne]: shopOrder.id },
        status: { [Op.notIn]: ["CANCELLED", "FAILED"] },
      },
    });
    if (activeSiblingCount === 0) {
      await refundSingleCoupon(platformCouponId);
    }
  }
};

const calculateCheckout = async (userId, { items, platformCouponCode, shopCoupons, usePoints, addressId, paymentMethod = "COD" }) => {
  // Fetch loyalty points settings once
  const earnRateSetting = await db.SystemSetting.findOne({ where: { setting_key: 'LOYALTY_POINT_EARN_RATE' } });
  const redeemRateSetting = await db.SystemSetting.findOne({ where: { setting_key: 'LOYALTY_POINT_REDEEM_RATE' } });
  const earnRate = earnRateSetting ? Number(earnRateSetting.setting_value) : 10000;
  const redeemRate = redeemRateSetting ? Number(redeemRateSetting.setting_value) : 100;

  let isCartCheckout = false;
  let rawItems = [];

  if (items && items.length > 0) {
    rawItems = items;
  } else {
    isCartCheckout = true;
    const cartData = await cartService.getCartByUserId(userId);
    if (!cartData.items || cartData.items.length === 0) throw new Error("Giỏ hàng trống");
    rawItems = cartData.items;
  }

  // 1. Fetch details & group by Shop
  const shopsData = {};
  let originalSubtotal = 0;

  for (const item of rawItems) {
    const product = await db.Product.findByPk(item.product_id, {
      include: [{ model: db.Shop, as: "shop" }]
    });
    if (!product || product.approval_status !== "APPROVED") throw new Error(`Sản phẩm ${item.product_id} không hợp lệ`);

    let variant = null;
    if (item.product_variant_id || item.variant_id) {
      variant = await db.ProductVariant.findByPk(item.product_variant_id || item.variant_id);
      if (!variant || variant.product_id !== product.id) throw new Error("Biến thể không hợp lệ");
    } else {
      variant = await db.ProductVariant.findOne({ where: { product_id: product.id } });
      if (!variant) throw new Error("Sản phẩm không có biến thể");
    }

    const originalPrice = Number(variant.price || product.price || 0);
    const rawSalePrice = variant.sale_price ?? product.sale_price;
    const salePrice = rawSalePrice !== null && rawSalePrice !== undefined ? Number(rawSalePrice) : null;
    const price = (salePrice !== null && salePrice > 0 && salePrice < originalPrice) ? salePrice : originalPrice;

    const shopId = product.shop_id;
    if (!shopsData[shopId]) {
      shopsData[shopId] = {
        shop_id: shopId,
        shop_name: product.shop.shop_name,
        items: [],
        subtotal: 0,
        shipping_fee: 30000, // Fixed logic for now
        shop_discount: 0,
        shop_coupon_id: null,
      };
    }

    const itemTotal = item.quantity * price;
    originalSubtotal += item.quantity * originalPrice;
    shopsData[shopId].subtotal += itemTotal;
    shopsData[shopId].items.push({
      cart_item_id: item.id || item.cart_item_id,
      product_id: product.id,
      variant_id: variant.id,
      product_name: product.name,
      sku: variant.sku,
      size: variant.size,
      color: variant.color,
      quantity: item.quantity,
      original_price: originalPrice,
      unit_price: price,
      total_price: itemTotal,
      category_id: product.category_id
    });
  }

  const productSaleDiscount = Math.max(0, originalSubtotal - Object.values(shopsData).reduce((sum, s) => sum + s.subtotal, 0));

  // 2. Apply Shop Coupons
  if (shopCoupons && Object.keys(shopCoupons).length > 0) {
    for (const [shopId, rawCode] of Object.entries(shopCoupons)) {
      const code = typeof rawCode === "string" ? rawCode.trim() : "";
      if (!code) continue;
      if (shopsData[shopId]) {
        const coupon = await db.Coupon.findOne({ where: { code, shop_id: shopId } });
        const discount = await validateAndComputeCoupon({
          userId,
          coupon,
          code,
          subtotal: shopsData[shopId].subtotal,
          items: shopsData[shopId].items,
          label: "Mã giảm giá",
        });
        shopsData[shopId].shop_discount = discount;
        shopsData[shopId].shop_coupon_id = coupon.id;
      }
    }
  }

  // 2.5. Tính phí vận chuyển động theo địa chỉ nhận hàng (đồng bộ với /api/shipments/calculate-fee)
  let resolvedAddress = null;
  if (addressId) {
    resolvedAddress = await db.UserAddress.findOne({
      where: { id: addressId, user_id: userId },
    });
  }
  if (resolvedAddress) {
    await Promise.all(
      Object.values(shopsData).map(async (shop) => {
        try {
          const feeRes = await calculateUnifiedShippingFee({
            address: {
              province: resolvedAddress.province || "",
              district: resolvedAddress.district || "",
              ward: resolvedAddress.ward || "",
            },
            shopId: shop.shop_id,
            items: shop.items.map((it) => ({
              weight: 500,
              quantity: it.quantity,
              price: it.unit_price,
            })),
            codAmount: paymentMethod === "COD" ? shop.subtotal : 0,
          });
          const dynamicFee = Number(feeRes?.data?.shipping_fee);
          if (Number.isFinite(dynamicFee) && dynamicFee >= 0) {
            shop.shipping_fee = dynamicFee;
          }
        } catch (err) {
          console.warn(`⚠️ [ORDER] Shipping fee fallback for shop ${shop.shop_id}:`, err.message);
        }
      })
    );
  }

  // 3. Calculate Parent totals
  let parentSubtotal = 0;
  let totalShippingFee = 0;
  let totalShopDiscount = 0;

  for (const shop of Object.values(shopsData)) {
    shop.final_amount = shop.subtotal + shop.shipping_fee - shop.shop_discount;
    parentSubtotal += shop.subtotal;
    totalShippingFee += shop.shipping_fee;
    totalShopDiscount += shop.shop_discount;
  }

  // 4. Apply Platform Coupon
  let platformDiscount = 0;
  let platformCouponObj = null;
  if (platformCouponCode && String(platformCouponCode).trim()) {
    const cleanPlatformCode = String(platformCouponCode).trim();
    platformCouponObj = await db.Coupon.findOne({ where: { code: cleanPlatformCode, shop_id: null } });
    const allItems = Object.values(shopsData).flatMap((s) => s.items);
    platformDiscount = await validateAndComputeCoupon({
      userId,
      coupon: platformCouponObj,
      code: cleanPlatformCode,
      subtotal: parentSubtotal,
      items: allItems,
      label: "Mã giảm giá sàn",
    });
  }

  // 5. Apply Points
  let pointsDiscount = 0;
  if (usePoints) {
    const user = await db.User.findByPk(userId);
    if (user && user.loyalty_points > 0) {
      pointsDiscount = user.loyalty_points * redeemRate; // Dynamically calculated
      // Ensure points don't exceed the total order amount
      const remainingTotal = parentSubtotal + totalShippingFee - totalShopDiscount - platformDiscount;
      if (pointsDiscount > remainingTotal) {
        pointsDiscount = remainingTotal;
      }
    }
  }

  const finalTotalAmount = parentSubtotal + totalShippingFee - totalShopDiscount - platformDiscount - pointsDiscount;

  // Check if user is blocked from COD payment (bom hàng >= 3 lần trong 1 tháng)
  const oneMonthAgo = new Date();
  oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
  const bomCount = await db.ShopOrderStatusHistory.count({
    where: {
      note: {
        [db.Sequelize.Op.like]: "BOM:%"
      },
      changed_at: {
        [db.Sequelize.Op.gte]: oneMonthAgo
      }
    },
    include: [{
      model: db.ShopOrder,
      as: "shopOrder",
      required: true,
      include: [{
        model: db.ParentOrder,
        as: "parentOrder",
        required: true,
        where: { user_id: userId }
      }]
    }]
  });
  const isCodBlocked = bomCount >= 3;

  return {
    shops: Object.values(shopsData),
    originalSubtotal,
    productSaleDiscount,
    parentSubtotal,
    totalShippingFee,
    totalShopDiscount,
    platformDiscount,
    pointsDiscount,
    platformCoupon: platformCouponObj ? { id: platformCouponObj.id, code: platformCouponObj.code } : null,
    totalAmount: finalTotalAmount > 0 ? finalTotalAmount : 0,
    isCartCheckout,
    earnRate,
    redeemRate,
    isCodBlocked
  };
};

const createOrder = async (userId, data) => {
  const {
    paymentMethod = "COD",
    addressId,
    platformCouponCode,
    shopCoupons,
    items,
    usePoints,
    note,
    shippingProvider = "UTE_EXPRESS",
  } = data;
  // Hợp nhất còn 1 đơn vị vận chuyển duy nhất: UTE Express (lõi GHN Sandbox)
  const resolvedShippingProvider = "UTE_EXPRESS";

  const address = await db.UserAddress.findOne({
    where: { id: addressId, user_id: userId },
  });
  if (!address) throw new Error("Địa chỉ không hợp lệ");

  const calcResult = await calculateCheckout(userId, {
    items,
    platformCouponCode,
    shopCoupons,
    usePoints,
    addressId,
    paymentMethod,
  });
  
  if (paymentMethod === "COD" && calcResult.isCodBlocked) {
    throw new Error("Tính năng thanh toán COD của bạn đã bị khóa tạm thời do từ chối nhận hàng (bom hàng) quá 3 lần trong vòng 30 ngày qua. Vui lòng thanh toán trực tuyến.");
  }

  const cleanAddrPart = (val) => {
    if (!val) return "";
    const trimmed = String(val).trim();
    return trimmed.toLowerCase() === "unknown" ? "" : trimmed;
  };
  const shippingParts = [];
  for (const part of [
    cleanAddrPart(address.receiver_name),
    cleanAddrPart(address.phone),
    cleanAddrPart(address.street),
    cleanAddrPart(address.ward),
    cleanAddrPart(address.district),
    cleanAddrPart(address.province),
  ]) {
    if (part && !shippingParts.includes(part)) {
      shippingParts.push(part);
    }
  }
  const shippingAddressStr = shippingParts.join(", ");

  const transaction = await db.sequelize.transaction();
  try {
    // 0. Pessimistic Inventory Lock (SELECT ... FOR UPDATE) + sort theo variant_id để chống Overselling & Deadlock
    const qtyByVariantId = new Map();
    const nameByVariantId = new Map();
    for (const shop of calcResult.shops) {
      for (const item of shop.items) {
        const vId = Number(item.variant_id);
        qtyByVariantId.set(vId, (qtyByVariantId.get(vId) || 0) + Number(item.quantity));
        nameByVariantId.set(vId, item.product_name);
      }
    }

    const sortedVariantIds = Array.from(qtyByVariantId.keys()).sort((a, b) => a - b);
    const lockedVariants = await db.ProductVariant.findAll({
      where: { id: { [Op.in]: sortedVariantIds } },
      order: [["id", "ASC"]],
      lock: transaction.LOCK.UPDATE,
      transaction,
    });
    const lockedMap = new Map(lockedVariants.map((v) => [Number(v.id), v]));

    for (const variantId of sortedVariantIds) {
      const reqQty = qtyByVariantId.get(variantId);
      const variant = lockedMap.get(variantId);
      if (!variant || Number(variant.stock_quantity) < reqQty) {
        throw new Error(
          `Sản phẩm "${nameByVariantId.get(variantId) || variantId}" chỉ còn ${variant ? variant.stock_quantity : 0} sản phẩm trong kho.`
        );
      }
    }

    for (const variantId of sortedVariantIds) {
      const reqQty = qtyByVariantId.get(variantId);
      const variant = lockedMap.get(variantId);
      await variant.update(
        { stock_quantity: Number(variant.stock_quantity) - reqQty },
        { transaction }
      );
    }

    // 1. Create Parent Order
    const parentOrder = await db.ParentOrder.create({
      user_id: userId,
      address_id: addressId,
      checkout_code: generateOrderCode("CHK"),
      total_amount: calcResult.totalAmount,
      payment_method: paymentMethod,
      payment_status: "UNPAID",
      shipping_address: shippingAddressStr,
      platform_coupon_id: calcResult.platformCoupon?.id || null,
      note: note || null,
    }, { transaction });

    // Calculate total points to be distributed
    const totalPointsToUse = calcResult.pointsDiscount > 0 ? Math.ceil(calcResult.pointsDiscount / calcResult.redeemRate) : 0;
    let pointsUsedRemaining = totalPointsToUse;

    // Deduct total used points from user immediately (since they are spending it now)
    if (totalPointsToUse > 0) {
      await db.User.decrement('loyalty_points', { by: totalPointsToUse, where: { id: userId }, transaction });
    }

    const totalGlobalDiscount = (calcResult.platformDiscount || 0) + (calcResult.pointsDiscount || 0);
    let remainingGlobalDiscount = totalGlobalDiscount;
    const totalOriginalFinalAmount = calcResult.shops.reduce((sum, s) => sum + s.final_amount, 0);

    // 2. Create Shop Orders
    const createdShopOrderIds = [];
    for (let i = 0; i < calcResult.shops.length; i++) {
      const shop = calcResult.shops[i];
      // Get commission rate
      const platformComm = await db.PlatformCommission.findOne({ where: { shop_id: shop.shop_id } });
      const commissionRate = platformComm ? Number(platformComm.commission_rate) : 10.0;
      // Chiết khấu/hoa hồng chỉ tính trên tiền sản phẩm sau khi trừ giảm giá của shop (không tính trên phí vận chuyển)
      const commissionBase = Math.max(0, shop.subtotal - shop.shop_discount);
      const commissionAmount = (commissionBase * commissionRate) / 100;

      // Distribute points_used (assign to first shop, or distribute proportionally)
      let shopPointsUsed = 0;
      if (pointsUsedRemaining > 0) {
        if (i === calcResult.shops.length - 1) {
          shopPointsUsed = pointsUsedRemaining;
        } else {
          shopPointsUsed = Math.floor(totalPointsToUse * (shop.final_amount / totalOriginalFinalAmount));
          pointsUsedRemaining -= shopPointsUsed;
        }
      }

      // Calculate earned points for THIS shop order
      const shopPointsEarned = Math.floor(shop.final_amount / calcResult.earnRate);

      // Distribute global discount (platform + points) proportionally to shop.final_amount
      let shopGlobalDiscount = 0;
      if (remainingGlobalDiscount > 0) {
        if (i === calcResult.shops.length - 1) {
          shopGlobalDiscount = remainingGlobalDiscount;
        } else {
          shopGlobalDiscount = Math.floor(totalGlobalDiscount * (shop.final_amount / totalOriginalFinalAmount));
          remainingGlobalDiscount -= shopGlobalDiscount;
        }
      }

      const totalShopAndGlobalDiscount = Number(shop.shop_discount || 0) + Number(shopGlobalDiscount || 0);
      const finalAmountAfterGlobalDiscount = Math.max(0, shop.subtotal + shop.shipping_fee - totalShopAndGlobalDiscount);

      const shopOrder = await db.ShopOrder.create({
        parent_order_id: parentOrder.id,
        shop_id: shop.shop_id,
        shop_order_code: generateOrderCode("SHOP"),
        shipping_provider: resolvedShippingProvider,
        subtotal: shop.subtotal,
        shipping_fee: shop.shipping_fee,
        discount_amount: totalShopAndGlobalDiscount,
        commission_rate: commissionRate,
        shop_coupon_id: shop.shop_coupon_id,
        points_used: shopPointsUsed,
        points_earned: shopPointsEarned,
        status: "PENDING",
      }, {
        fields: [
          "parent_order_id",
          "shop_id",
          "shop_order_code",
          "shipping_provider",
          "subtotal",
          "shipping_fee",
          "discount_amount",
          "commission_rate",
          "shop_coupon_id",
          "points_used",
          "points_earned",
          "status",
        ],
        transaction,
      });

      // Create Order Items
      createdShopOrderIds.push(shopOrder.id);
      const orderItems = shop.items.map(item => ({
        shop_order_id: shopOrder.id,
        variant_id: item.variant_id,
        product_name: item.product_name,
        sku: item.sku,
        size: item.size,
        color: item.color,
        quantity: item.quantity,
        unit_price: item.unit_price
      }));
      await db.OrderItem.bulkCreate(orderItems, { transaction });

      // Status History
      await db.ShopOrderStatusHistory.create({
        shop_order_id: shopOrder.id,
        new_status: "PENDING",
        note: "Đơn hàng mới được tạo",
      }, { transaction });

      // Gửi thông báo cho Vendor
      const shopObj = await db.Shop.findByPk(shop.shop_id, { transaction });
      if (shopObj && shopObj.vendor_id) {
        try {
          await notificationService.createNotification(
            shopObj.vendor_id,
            "Đơn hàng mới chờ xử lý",
            `Gian hàng của bạn nhận được đơn hàng mới mã ${shopOrder.shop_order_code} trị giá ${Number(finalAmountAfterGlobalDiscount).toLocaleString()}₫.`,
            "NEW_ORDER",
            { actionUrl: "/vendor?tab=orders&status=PENDING" }
          );
        } catch (notifErr) {
          console.error("Failed to create vendor order notification:", notifErr);
        }
      }
    }

    if (data.is_cart_checkout) {
      // Vì hiện tại frontend hỗ trợ thanh toán từng phần giỏ hàng, nên ta chỉ xóa các item đã được chọn
      const cartItemIds = calcResult.shops.flatMap(s => s.items.map(i => i.cart_item_id).filter(Boolean));
      if (cartItemIds.length > 0) {
        await db.CartItem.destroy({ where: { id: cartItemIds, user_id: userId }, transaction });
      }
    }

    // Tạo PaymentLog ban đầu
    await db.PaymentLog.create({
      order_code: parentOrder.checkout_code,
      gateway_name: paymentMethod,
      amount: parentOrder.total_amount,
      status: "UNPAID",
      message: paymentMethod === "COD" ? "Khởi tạo đơn hàng thanh toán khi nhận hàng" : "Đang chờ thanh toán trực tuyến",
    }, { transaction });

    // Tăng số lần sử dụng cho các mã khuyến mãi (Sàn & Shop)
    const appliedCouponIds = [];
    if (calcResult.platformCoupon && calcResult.platformCoupon.id) {
      appliedCouponIds.push(calcResult.platformCoupon.id);
    }
    calcResult.shops.forEach(shop => {
      if (shop.shop_coupon_id) {
        appliedCouponIds.push(shop.shop_coupon_id);
      }
    });

    if (appliedCouponIds.length > 0) {
      for (const couponId of appliedCouponIds) {
        const [affectedCoupon] = await db.Coupon.update(
          { used_count: db.Sequelize.literal("used_count + 1") },
          {
            where: {
              id: couponId,
              [Op.or]: [
                { usage_limit: null },
                { used_count: { [Op.lt]: db.Sequelize.col("usage_limit") } },
              ],
            },
            transaction,
          }
        );
        if (affectedCoupon === 0) {
          throw new Error("Mã giảm giá vừa hết lượt sử dụng. Vui lòng kiểm tra lại.");
        }

        const [affectedUserCoupon] = await db.UserCoupon.update(
          { is_used: true, used_at: new Date() },
          {
            where: {
              user_id: userId,
              coupon_id: couponId,
              is_used: false,
            },
            transaction,
          }
        );
        if (affectedUserCoupon === 0) {
          throw new Error("Mã giảm giá này đã được sử dụng hoặc chưa được lưu.");
        }
      }
    }

    await transaction.commit();

    // Gửi thông báo cho User (người mua) đặt hàng thành công
    try {
      await notificationService.createNotification(
        userId,
        "Đặt hàng thành công",
        `Bạn đã đặt thành công đơn hàng checkout ${parentOrder.checkout_code} trị giá ${Number(parentOrder.total_amount).toLocaleString()}₫. Vui lòng chờ shop xác nhận.`,
        "NEW_ORDER",
        {
          actionUrl:
            createdShopOrderIds.length === 1
              ? `/orders/${createdShopOrderIds[0]}`
              : "/orders",
        }
      );
    } catch (notifErr) {
      console.error("Failed to create user order notification:", notifErr);
    }

    return parentOrder;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

  const getUserOrders = async (userId, { page = 1, limit = 10, status }) => {
    const where = {};
    if (status) {
      if (typeof status === 'string' && status.includes(',')) {
        where.status = status.split(',');
      } else {
        where.status = status;
      }
    }

  // Find ParentOrders first
  const parentOrders = await db.ParentOrder.findAll({
    where: { user_id: userId },
    attributes: ['id']
  });
  const parentIds = parentOrders.map(p => p.id);

  if (parentIds.length > 0) {
    where.parent_order_id = { [db.Sequelize.Op.in]: parentIds };
  } else {
    return { total: 0, totalPages: 0, currentPage: Number.parseInt(page), orders: [] };
  }

  const offset = (page - 1) * limit;
  const { count, rows } = await db.ShopOrder.findAndCountAll({
    where,
    include: [
      {
        model: db.OrderItem,
        as: "items",
        include: [
          {
            model: db.ProductVariant,
            as: "variant",
            paranoid: false,
            include: [
              {
                model: db.Product,
                as: "product",
                paranoid: false,
                include: [{ model: db.ProductImage, as: "images" }]
              }
            ]
          }
        ]
      },
      { model: db.Shop, as: "shop", paranoid: false },
      { model: db.ParentOrder, as: "parentOrder", paranoid: false },
      { model: db.ProductReview, as: "reviews" },
      { model: db.ReturnRequest, as: "returnRequests" },
    ],
    order: [["created_at", "DESC"]],
    limit: Number.parseInt(limit),
    offset,
    distinct: true,
  });

  for (let shopOrder of rows) {
    if (
      ["VNPAY", "SEPAY"].includes(shopOrder.parentOrder?.payment_method) &&
      shopOrder.parentOrder?.payment_status === "UNPAID" &&
      shopOrder.status !== "CANCELLED"
    ) {
      const hoursDiff = (new Date() - new Date(shopOrder.created_at)) / (1000 * 60 * 60);
      if (hoursDiff > 24) {
        await shopOrder.update({ status: "CANCELLED" });
        shopOrder.status = "CANCELLED";
        // Hoàn điểm nếu có sử dụng
        if (shopOrder.points_used && shopOrder.points_used > 0) {
          await db.User.increment('loyalty_points', { by: shopOrder.points_used, where: { id: shopOrder.parentOrder.user_id } });
        }
        // Hoàn kho
        const orderItems = await db.OrderItem.findAll({ where: { shop_order_id: shopOrder.id } });
        for (const item of orderItems) {
          if (item.variant_id) {
            await db.ProductVariant.increment("stock_quantity", { by: item.quantity, where: { id: item.variant_id }, paranoid: false });
          }
        }
      }
    }
  }

  // Dịch tên sản phẩm & màu sắc trong order_items sang tiếng Việt để đồng bộ hiển thị
  const plainOrders = rows.map((r) => {
    const obj = typeof r.toJSON === "function" ? r.toJSON() : { ...r };
    if (obj.parentOrder) {
      obj.payment_method = obj.parentOrder.payment_method || obj.payment_method || "COD";
      obj.payment_status = obj.parentOrder.payment_status || obj.payment_status || "UNPAID";
    }
    return obj;
  });
  try {
    const textsToTranslate = [];
    const textTargets = [];
    plainOrders.forEach((ord) => {
      (ord.items || []).forEach((item) => {
        if (item.product_name && typeof item.product_name === "string") {
          textsToTranslate.push(item.product_name);
          textTargets.push({ item, field: "product_name" });
        }
        if (item.color && typeof item.color === "string" && item.color !== "Mặc định") {
          textsToTranslate.push(item.color);
          textTargets.push({ item, field: "color" });
        }
      });
    });

    if (textsToTranslate.length > 0) {
      const translated = await translateService.translateTexts(textsToTranslate, "vi");
      textTargets.forEach((target, idx) => {
        if (translated[idx]) {
          target.item[target.field] = translated[idx];
        }
      });
    }
  } catch (translateErr) {
    console.warn("Order items translation warning:", translateErr.message);
  }

  return {
    total: count,
    totalPages: Math.ceil(count / limit),
    currentPage: Number.parseInt(page),
    orders: plainOrders,
  };
};

const getUserOrderCounts = async (userId) => {
  const counts = await db.ShopOrder.findAll({
    attributes: [
      'status',
      [db.sequelize.fn('COUNT', db.sequelize.col('ShopOrder.id')), 'count']
    ],
    include: [{
      model: db.ParentOrder,
      as: "parentOrder",
      where: { user_id: userId },
      attributes: [],
      required: true,
    }],
    group: ['status'],
    raw: true,
  });

  const countMap = {
    ALL: 0,
    PENDING: 0,
    CONFIRMED: 0,
    PREPARING: 0,
    READY_FOR_PICKUP: 0,
    SHIPPING: 0,
    DELIVERING: 0,
    DELIVERED: 0,
    COMPLETED: 0,
    CANCELLED: 0,
    RETURN_PENDING: 0,
    RETURNED: 0,
    RETURNS: 0,
  };

  const deliveringStatuses = ["READY_FOR_PICKUP", "PICKED_UP", "IN_TRANSIT", "DELIVERING", "SHIPPING", "DELIVERED"];

  counts.forEach(c => {
    if (deliveringStatuses.includes(c.status)) {
      countMap.DELIVERING += Number(c.count);
      countMap.ALL += Number(c.count);
      if (countMap[c.status] !== undefined) {
        countMap[c.status] += Number(c.count);
      }
    } else if (countMap[c.status] !== undefined) {
      countMap[c.status] += Number(c.count);
      countMap.ALL += Number(c.count);
    }
  });

  // RETURNS includes RETURN_PENDING and RETURNED
  countMap.RETURNS = countMap.RETURN_PENDING + countMap.RETURNED;

  return countMap;
};

const autoAssignShipperByArea = async (shopOrderId) => {
  try {
    const shopOrder = await db.ShopOrder.findByPk(shopOrderId, {
      include: [{ model: db.ParentOrder, as: "parentOrder" }]
    });
    if (!shopOrder) return null;

    const address = shopOrder.parentOrder?.shipping_address || "";
    const shopId = shopOrder.shop_id;

    // Fetch active shippers
    const activeShippers = await db.User.findAll({
      where: { status: "ACTIVE" },
      include: [
        {
          model: db.Role,
          as: "role",
          where: { role_name: "shipper" }
        },
        {
          model: db.UserProfile,
          as: "profile"
        }
      ]
    });

    // All active shippers are eligible since they are platform-wide
    const eligibleShippers = activeShippers;

    if (eligibleShippers.length === 0) {
      console.log(`[AutoAssign] No eligible active shippers found for ShopOrder ${shopOrderId}`);
      return null;
    }

    // Get active workloads for eligible shippers
    const shipperIds = eligibleShippers.map(s => s.id);
    const activeOrders = await db.ShopOrder.findAll({
      where: {
        shipper_id: { [db.Sequelize.Op.in]: shipperIds },
        status: ["SHIPPING", "RETURN_PENDING"]
      },
      include: [{ model: db.ParentOrder, as: "parentOrder" }]
    });

    const cleanAddress = address.toLowerCase();
    const candidates = eligibleShippers.map(shipper => {
      let matchedAreas = [];
      try {
        const rawAreas = shipper.profile?.operating_areas;
        if (Array.isArray(rawAreas)) {
          matchedAreas = rawAreas;
        } else if (typeof rawAreas === "string") {
          matchedAreas = JSON.parse(rawAreas);
        }
      } catch (e) {
        console.error(`Error parsing operating_areas for user ${shipper.id}:`, e);
      }

      if (!Array.isArray(matchedAreas)) {
        matchedAreas = [];
      }

      // Find which registered areas are present in the shipping address
      const matched = matchedAreas.filter(area => area && cleanAddress.includes(area.toLowerCase().trim()));
      const hasAreaMatch = matched.length > 0;

      // Compute total workload (active orders assigned to this shipper)
      const shipperActiveOrders = activeOrders.filter(o => Number(o.shipper_id) === Number(shipper.id));
      const totalWorkload = shipperActiveOrders.length;

      // Compute same area workload (active orders in the same matched operating areas)
      let sameAreaActiveCount = 0;
      if (hasAreaMatch) {
        sameAreaActiveCount = shipperActiveOrders.filter(o => {
          const oAddr = (o.parentOrder?.shipping_address || "").toLowerCase();
          return matched.some(area => oAddr.includes(area.toLowerCase().trim()));
        }).length;
      }

      return {
        shipperId: shipper.id,
        hasAreaMatch,
        totalWorkload,
        sameAreaActiveCount
      };
    });

    const matchedCandidates = candidates.filter(c => c.hasAreaMatch);
    let selectedCandidate = null;

    if (matchedCandidates.length > 0) {
      matchedCandidates.sort((a, b) => {
        if (b.sameAreaActiveCount !== a.sameAreaActiveCount) {
          return b.sameAreaActiveCount - a.sameAreaActiveCount;
        }
        return a.totalWorkload - b.totalWorkload;
      });
      selectedCandidate = matchedCandidates[0];
      console.log(`[AutoAssign] Found area-matched shipper ${selectedCandidate.shipperId} for ShopOrder ${shopOrderId} (sameAreaActive: ${selectedCandidate.sameAreaActiveCount}, totalWorkload: ${selectedCandidate.totalWorkload})`);
    } else {
      candidates.sort((a, b) => a.totalWorkload - b.totalWorkload);
      selectedCandidate = candidates[0];
      console.log(`[AutoAssign] No area match for ShopOrder ${shopOrderId}. Falling back to least busy shipper ${selectedCandidate.shipperId} (totalWorkload: ${selectedCandidate.totalWorkload})`);
    }

    return selectedCandidate ? selectedCandidate.shipperId : null;
  } catch (error) {
    console.error(`[AutoAssign] Error in autoAssignShipperByArea for ShopOrder ${shopOrderId}:`, error);
    return null;
  }
};



const updateOrderStatus = async (shopOrderId, userId, newStatus, role, note = null, options = {}) => {
  const shopOrder = await db.ShopOrder.findByPk(shopOrderId, {
    include: [{ model: db.ParentOrder, as: "parentOrder" }, { model: db.OrderItem, as: "items" }]
  });
  if (!shopOrder) throw new Error("Không tìm thấy đơn hàng");

  if (role === "vendor") {
    const userShop = await db.Shop.findOne({ where: { vendor_id: userId } });
    if (!userShop || userShop.id !== shopOrder.shop_id) {
      throw new Error("Không có quyền cập nhật đơn hàng này");
    }
    if (newStatus === "PREPARING" && ["VNPAY", "SEPAY"].includes(shopOrder.parentOrder?.payment_method) && shopOrder.parentOrder?.payment_status === "UNPAID") {
      throw new Error("Đơn hàng thanh toán trực tuyến chưa hoàn tất thanh toán, không thể chuyển sang Đang chuẩn bị");
    }
  } else if (role === "user") {
    if (shopOrder.parentOrder.user_id !== userId) {
      throw new Error("Không có quyền cập nhật đơn hàng này");
    }
  } else if (role === "shipper") {
    throw new Error("Shipper phải sử dụng tính năng cập nhật Vận đơn");
  }

  if (newStatus === "DELIVERED" && ["vendor", "user"].includes(role)) {
    throw new Error("Trạng thái giao hàng thành công chỉ được cập nhật tự động từ đơn vị vận chuyển UTE Express.");
  }

  const oldStatus = shopOrder.status;
  const updateData = { status: newStatus };

  if (newStatus === "SHIPPING" && oldStatus !== "SHIPPING") {
    const provider = "UTE_EXPRESS";
    updateData.shipping_provider = provider;

    const shop = await db.Shop.findByPk(shopOrder.shop_id);
    const pickupAddress = shop
      ? await db.UserAddress.findOne({
          where: { user_id: shop.vendor_id },
          order: [["is_default", "DESC"], ["id", "ASC"]],
        })
      : null;
    if (!pickupAddress) {
      throw new Error("Cửa hàng cần có địa chỉ lấy hàng trước khi bàn giao đơn vị vận chuyển.");
    }

    const recipientAddress = shopOrder.parentOrder?.address_id
      ? await db.UserAddress.findByPk(shopOrder.parentOrder.address_id)
      : null;
    const shippingAddress = shopOrder.parentOrder?.shipping_address || "";
    const addressParts = shippingAddress.split(",").map((part) => part.trim());
    const recipientName = recipientAddress?.receiver_name || addressParts[0] || "Khách hàng";
    const recipientPhone = recipientAddress?.phone || addressParts[1] || "0900000000";
    const recipientAddressText = recipientAddress
      ? [recipientAddress.street, recipientAddress.ward, recipientAddress.district, recipientAddress.province]
          .filter(Boolean)
          .join(", ")
      : addressParts.slice(2).filter(Boolean).join(", ");

    const shipmentPayload = {
      orderReference: shopOrder.shop_order_code,
      pickupName: pickupAddress.receiver_name || shop.shop_name,
      pickupPhone: pickupAddress.phone || "0900000000",
      pickupAddress: [pickupAddress.street, pickupAddress.ward, pickupAddress.district, pickupAddress.province]
        .filter(Boolean)
        .join(", "),
      pickupProvince: pickupAddress.province || "TP. Hồ Chí Minh",
      pickupDistrict: pickupAddress.district || "Quận 1",
      pickupWard: pickupAddress.ward || "Phường Bến Nghé",
      pickupArea: pickupAddress.district || pickupAddress.ward || pickupAddress.province || "TP. Hồ Chí Minh",
      recipientName,
      recipientPhone,
      recipientAddress: recipientAddressText,
      recipientProvince: recipientAddress?.province || "",
      recipientDistrict: recipientAddress?.district || "",
      recipientWard: recipientAddress?.ward || "",
      deliveryNote: note || shopOrder.parentOrder?.note,
      note: note || shopOrder.parentOrder?.note,
      paymentMethod: shopOrder.parentOrder?.payment_method === "COD" ? "COD" : "PREPAID",
      codAmount: shopOrder.parentOrder?.payment_method === "COD" ? Number(shopOrder.final_amount) : 0,
      shippingFee: Number(shopOrder.shipping_fee),
      items: (shopOrder.items || []).map((it) => ({
        name: it.product_name,
        sku: it.sku,
        quantity: it.quantity,
        price: it.unit_price,
      })),
    };

    const ghnRes = await createGhnShipment(shipmentPayload);
    const isCodOrder = shopOrder.parentOrder?.payment_method === "COD";
    const codAmount = isCodOrder ? Number(shopOrder.final_amount || 0) : 0;
    const now = new Date();
    const [localShipment, created] = await db.Shipment.findOrCreate({
      where: { shop_order_id: shopOrder.id },
      defaults: {
        shop_order_id: shopOrder.id,
        tracking_number: ghnRes.trackingNumber,
        status: UTE_STATES.AWAITING_PICKUP,
        carrier_code: "GHN",
        ghn_status: "ready_to_pick",
        status_source: UPDATE_SOURCES.INTERNAL,
        last_event_at: now,
        last_synced_at: now,
        shipping_fee: ghnRes.shippingFee || Number(shopOrder.shipping_fee || 0),
        estimated_delivery_date: ghnRes.expectedDeliveryTime || null,
        cod_amount: codAmount,
        cod_reconciliation_status: isCodOrder
          ? COD_RECONCILIATION_STATUS.PENDING
          : COD_RECONCILIATION_STATUS.NOT_COD,
      },
    });
    if (!created) {
      await localShipment.update({
        tracking_number: ghnRes.trackingNumber,
        status: UTE_STATES.AWAITING_PICKUP,
        carrier_code: "GHN",
        ghn_status: "ready_to_pick",
        status_source: UPDATE_SOURCES.INTERNAL,
        last_event_at: now,
        last_synced_at: now,
        last_sync_error: null,
        shipping_fee: ghnRes.shippingFee || localShipment.shipping_fee,
        estimated_delivery_date: ghnRes.expectedDeliveryTime || localShipment.estimated_delivery_date,
        cod_amount: codAmount,
      });
    }
    await db.ShipmentHistory.create({
      shipment_id: localShipment.id,
      status: UTE_STATES.AWAITING_PICKUP,
      ghn_status: "ready_to_pick",
      source: UPDATE_SOURCES.INTERNAL,
      note: `Đã tạo vận đơn UTE Express thành công (${ghnRes.trackingNumber}).`,
      description: "Đã tạo vận đơn UTE Express, chờ bưu tá đến lấy hàng.",
      event_time: now,
    });
    updateData.shipper_id = null;
  }

  // Handle DELIVERED logic
  if (newStatus === "DELIVERED" && oldStatus !== "DELIVERED") {
    updateData.delivered_at = new Date();
    
    if (shopOrder.parentOrder.payment_method === "COD") {
      updateData.cod_amount_collected = shopOrder.final_amount;
      updateData.cod_status = "HELD_BY_SHIPPER";
      await shopOrder.parentOrder.update({ payment_status: "PAID" });
    }

    const settings = await db.SystemSetting.findAll({
      where: { setting_key: ['tax_rate', 'payment_gateway_fee'] }
    });
    const settingsMap = {};
    settings.forEach(s => settingsMap[s.setting_key] = s.setting_value);
    const taxRate = Number.parseFloat(settingsMap.tax_rate || "1.50");
    const gatewayFeeRate = Number.parseFloat(settingsMap.payment_gateway_fee || "5.00");

    const baseAmount = Math.max(0, Number(shopOrder.subtotal) - Number(shopOrder.discount_amount));
    const taxAmount = baseAmount * (taxRate / 100);
    
    let gatewayFeeAmount = 0;
    if (shopOrder.parentOrder.payment_method !== "COD") {
      gatewayFeeAmount = Number(shopOrder.final_amount) * (gatewayFeeRate / 100);
    }

    // Update ShopWallet: add to pending_balance
    const netEarning = baseAmount - Number(shopOrder.commission_amount) - taxAmount - gatewayFeeAmount;
    const [wallet] = await db.ShopWallet.findOrCreate({
      where: { shop_id: shopOrder.shop_id },
      defaults: { balance: 0.00, pending_balance: 0.00, total_earned: 0.00 }
    });
    await wallet.increment('pending_balance', { by: netEarning });
  }

  // Handle COMPLETED logic
  if (newStatus === "COMPLETED" && oldStatus !== "COMPLETED") {
    const settings = await db.SystemSetting.findAll({
      where: { setting_key: ['tax_rate', 'payment_gateway_fee'] }
    });
    const settingsMap = {};
    settings.forEach(s => settingsMap[s.setting_key] = s.setting_value);
    const taxRate = Number.parseFloat(settingsMap.tax_rate || "1.50");
    const gatewayFeeRate = Number.parseFloat(settingsMap.payment_gateway_fee || "5.00");

    const baseAmount = Math.max(0, Number(shopOrder.subtotal) - Number(shopOrder.discount_amount));
    const taxAmount = baseAmount * (taxRate / 100);
    
    let gatewayFeeAmount = 0;
    if (shopOrder.parentOrder.payment_method !== "COD") {
      gatewayFeeAmount = Number(shopOrder.final_amount) * (gatewayFeeRate / 100);
    }

    const netEarning = baseAmount - Number(shopOrder.commission_amount) - taxAmount - gatewayFeeAmount;
    const [wallet] = await db.ShopWallet.findOrCreate({
      where: { shop_id: shopOrder.shop_id },
      defaults: { balance: 0.00, pending_balance: 0.00, total_earned: 0.00 }
    });

    const deductAmount = Math.min(Number(wallet.pending_balance), netEarning);
    await wallet.update({
      pending_balance: Number(wallet.pending_balance) - deductAmount,
      balance: Number(wallet.balance) + netEarning,
      total_earned: Number(wallet.total_earned) + netEarning
    });

    if (shopOrder.parentOrder?.payment_method === "COD" && shopOrder.parentOrder?.payment_status !== "PAID") {
      await shopOrder.parentOrder.update({ payment_status: "PAID" });
    }

    // Add loyalty points when order is officially completed
    if (shopOrder.points_earned && shopOrder.points_earned > 0) {
      await db.User.increment('loyalty_points', { by: shopOrder.points_earned, where: { id: shopOrder.parentOrder.user_id } });
    }
  }

  await shopOrder.update(updateData);

  // Refund points and coupons when cancelled or failed
  const isCancelledOrFailed = (newStatus === "CANCELLED" || newStatus === "FAILED");
  const wasCancelledOrFailed = ["CANCELLED", "FAILED"].includes(oldStatus);
  if (isCancelledOrFailed && !wasCancelledOrFailed) {
    await refundOrderCoupons(shopOrder);
    if (shopOrder.points_used && shopOrder.points_used > 0) {
      await db.User.increment('loyalty_points', { by: shopOrder.points_used, where: { id: shopOrder.parentOrder.user_id } });
    }
    
    // CASH REFUND FOR CANCELLED OR RETURNED PREPAID ORDER (Convert to loyalty points)
    if ((newStatus === "CANCELLED" || newStatus === "RETURNED") && shopOrder.parentOrder && shopOrder.parentOrder.payment_method !== "COD") {
      if (shopOrder.parentOrder.payment_status !== "REFUNDED") {
        const redeemRateSetting = await db.SystemSetting.findOne({ where: { setting_key: 'LOYALTY_POINT_REDEEM_RATE' } });
        const redeemRate = redeemRateSetting ? Number(redeemRateSetting.setting_value) : 100;
        const refundAmount = Number(shopOrder.final_amount);
        const pointsToRefund = Math.floor(refundAmount / redeemRate);
        if (pointsToRefund > 0) {
          await db.User.increment('loyalty_points', { by: pointsToRefund, where: { id: shopOrder.parentOrder.user_id } });
        }
        await db.ParentOrder.update({ payment_status: "REFUNDED" }, { where: { id: shopOrder.parent_order_id } });
      }
    }
  }

  // Restore stock when cancelled or returned to vendor
  const isRestored = (newStatus === "CANCELLED" || newStatus === "RETURNED");
  const wasRestored = ["CANCELLED", "RETURNED"].includes(oldStatus);
  if (isRestored && !wasRestored) {
    let shouldRestockAll = true;
    let returnRequest = null;
    let returnService = null;

    if (newStatus === "RETURNED") {
      try {
        returnService = (await import("../return/return.service.js")).default;
        returnRequest = await db.ReturnRequest.findOne({
          where: { shop_order_id: shopOrderId, status: ["APPROVED_BY_SHOP", "RESOLVED_BY_ADMIN"] },
          include: [
            { model: db.ShopOrder, as: "shopOrder" },
            { model: db.ReturnItem, as: "items", include: [{ model: db.OrderItem, as: "orderItem" }]}
          ]
        });

        if (returnRequest) {
          shouldRestockAll = false; // We have specific return items to restock
          await returnService._processRestockOnly(returnRequest, null);
          
          // Process the refund (update shop wallet and user loyalty points)
          await returnService._processRefundOnly(returnRequest, null);
          
          // Đánh dấu yêu cầu trả hàng đã hoàn tất
          await returnRequest.update({ status: "COMPLETED" });
          
          // Đánh dấu parentOrder là đã hoàn tiền (Refunded)
          await db.ParentOrder.update({ payment_status: "REFUNDED" }, { where: { id: shopOrder.parent_order_id } });
        } else {
          // Không có returnRequest -> Khách từ chối nhận hàng ở cửa
          if (shopOrder.parentOrder && shopOrder.parentOrder.payment_method !== "COD") {
            const isBom = Number(shopOrder.shipping_fee) > 0;
            let refundAmount = Number(shopOrder.final_amount);
            let refundMsg = "";
            if (isBom) {
              const fee = Number(shopOrder.shipping_fee || 0);
              refundAmount = Math.max(0, refundAmount - fee);
              refundMsg = `BOM: Hoàn tiền ${refundAmount}đ (trừ ${fee}đ phí ship)`;
            } else {
              refundMsg = `Hoàn đủ tiền ${refundAmount}đ (không BOM)`;
            }
            
            if (shopOrder.parentOrder.payment_status !== "REFUNDED") {
              const redeemRateSetting = await db.SystemSetting.findOne({ where: { setting_key: 'LOYALTY_POINT_REDEEM_RATE' } });
              const redeemRate = redeemRateSetting ? Number(redeemRateSetting.setting_value) : 100;
              const pointsToRefund = Math.floor(refundAmount / redeemRate);
              if (pointsToRefund > 0) {
                await db.User.increment('loyalty_points', { by: pointsToRefund, where: { id: shopOrder.parentOrder.user_id } });
              }
              await db.ParentOrder.update({ payment_status: "REFUNDED" }, { where: { id: shopOrder.parent_order_id } });
            }
            // Add to note if possible
            note = note ? `${note} - ${refundMsg}` : refundMsg;
          }
        }
      } catch (err) {
        console.error("Lỗi khi xử lý trả hàng/hoàn tiền:", err);
      }
    }

    if (shouldRestockAll) {
      const orderItems = await db.OrderItem.findAll({ where: { shop_order_id: shopOrderId } });
      for (const item of orderItems) {
        if (item.variant_id) {
          await db.ProductVariant.increment("stock_quantity", {
            by: item.quantity,
            where: { id: item.variant_id },
            paranoid: false,
          });
        }
      }
    }
  }

  await db.ShopOrderStatusHistory.create({
    shop_order_id: shopOrderId,
    old_status: oldStatus,
    new_status: newStatus,
    changed_by: userId || null,
    note: note,
  });

  // Tạo thông báo khi cập nhật trạng thái đơn hàng
  try {
    const shopObj = await db.Shop.findByPk(shopOrder.shop_id);
    const vendorId = shopObj?.vendor_id;
    const customerId = shopOrder.parentOrder?.user_id;

    const ORDER_STATUS_LABELS_VI = {
      PENDING: "Chờ xác nhận",
      CONFIRMED: "Đã xác nhận",
      PREPARING: "Đang chuẩn bị hàng",
      SHIPPING: "Đang giao hàng",
      PICKED_UP: "Shipper đã lấy hàng",
      IN_TRANSIT: "Đang luân chuyển",
      DELIVERING: "Đang giao hàng",
      DELIVERED: "Đã giao hàng",
      COMPLETED: "Hoàn thành",
      CANCELLED: "Đã hủy",
      FAILED: "Giao thất bại",
      RETURN_PENDING: "Đang chuyển hoàn",
      RETURNED: "Đã hoàn trả",
    };
    const statusLabelVi = ORDER_STATUS_LABELS_VI[newStatus] || newStatus;

    // 1. Thông báo cho người thực hiện (userId)
    let actorTitle = "Cập nhật đơn hàng";
    let actorContent = `Bạn đã cập nhật đơn hàng ${shopOrder.shop_order_code} sang trạng thái ${statusLabelVi}.`;
    if (userId === vendorId) {
      if (newStatus === "CONFIRMED") {
        actorTitle = "Xác nhận đơn hàng";
        actorContent = `Bạn đã xác nhận đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "PREPARING") {
        actorTitle = "Chuẩn bị hàng";
        actorContent = `Bạn đã chuyển trạng thái chuẩn bị hàng cho đơn ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "RETURNED") {
        actorTitle = "Nhận hàng hoàn thành công";
        actorContent = `Bạn đã xác nhận nhận lại hàng hoàn cho đơn hàng ${shopOrder.shop_order_code}.`;
      }
    } else if (userId === customerId) {
      if (newStatus === "DELIVERED" || newStatus === "COMPLETED") {
        actorTitle = "Xác nhận đã nhận hàng";
        actorContent = `Bạn đã xác nhận nhận hàng thành công cho đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "CANCELLED") {
        actorTitle = "Hủy đơn hàng";
        actorContent = `Bạn đã hủy đơn hàng ${shopOrder.shop_order_code}.`;
      }
    } else if (shopOrder.shipper_id === userId) {
      if (newStatus === "SHIPPING") {
        actorTitle = "Bắt đầu giao hàng";
        actorContent = `Đơn hàng ${shopOrder.shop_order_code} đã được cập nhật sang trạng thái Đang giao.`;
      } else if (newStatus === "DELIVERED") {
        actorTitle = "Giao hàng thành công";
        actorContent = `Bạn đã giao thành công đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "FAILED") {
        actorTitle = "Giao hàng thất bại";
        actorContent = `Bạn đã cập nhật giao đơn hàng ${shopOrder.shop_order_code} thất bại. Lý do: ${note || "Không có lý do"}.`;
      } else if (newStatus === "RETURN_PENDING") {
        actorTitle = "Bắt đầu chuyển hoàn";
        actorContent = `Bạn đã bắt đầu chuyển hoàn đơn hàng ${shopOrder.shop_order_code} về cho cửa hàng.`;
      }
    }
    const actorActionUrl =
      userId === vendorId
        ? "/vendor?tab=orders"
        : userId === customerId
          ? `/orders/${shopOrder.id}`
          : null;
    await notificationService.createNotification(userId, actorTitle, actorContent, "ORDER_UPDATE", { actionUrl: actorActionUrl });

    // 2. Thông báo cho các bên liên quan (nếu người thực hiện không phải là họ)
    if (vendorId && userId !== vendorId) {
      let vendorTitle = "Cập nhật đơn hàng";
      let vendorContent = `Đơn hàng ${shopOrder.shop_order_code} của shop đã được cập nhật sang trạng thái ${statusLabelVi}.`;
      if (newStatus === "SHIPPING") {
        vendorTitle = "Đơn hàng đang giao";
        vendorContent = `Shipper đang giao đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "PICKED_UP") {
        vendorTitle = "Shipper đã lấy hàng";
        vendorContent = `Shipper đã lấy hàng thành công cho đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "IN_TRANSIT") {
        vendorTitle = "Đơn hàng đang luân chuyển";
        vendorContent = `Đơn hàng ${shopOrder.shop_order_code} đang được luân chuyển.`;
      } else if (newStatus === "DELIVERED") {
        vendorTitle = "Đơn hàng đã giao thành công";
        vendorContent = `Shipper đã giao thành công đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "COMPLETED") {
        vendorTitle = "Đơn hàng đã hoàn thành";
        vendorContent = `Khách hàng đã xác nhận nhận hàng thành công cho đơn hàng ${shopOrder.shop_order_code}.`;
      } else if (newStatus === "FAILED") {
        vendorTitle = "Giao hàng thất bại";
        vendorContent = `Shipper xác nhận giao đơn hàng ${shopOrder.shop_order_code} thất bại. Lý do: ${note || "Không có lý do"}.`;
      } else if (newStatus === "RETURN_PENDING") {
        vendorTitle = "Đơn hàng chuyển hoàn";
        vendorContent = `Đơn hàng ${shopOrder.shop_order_code} đang được chuyển hoàn về shop của bạn.`;
      } else if (newStatus === "CANCELLED") {
        vendorTitle = "Đơn hàng bị hủy";
        vendorContent = `Khách hàng đã hủy đơn hàng ${shopOrder.shop_order_code}.`;
      }
      await notificationService.createNotification(vendorId, vendorTitle, vendorContent, "ORDER_UPDATE", {
        actionUrl: "/vendor?tab=orders",
      });
    }

    if (customerId && userId !== customerId) {
      let customerTitle = "Trạng thái đơn hàng";
      let customerContent = `Đơn hàng ${shopOrder.shop_order_code} của bạn đã được cập nhật sang trạng thái ${statusLabelVi}.`;
      if (newStatus === "CONFIRMED") {
        customerTitle = "Đơn hàng được xác nhận";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} đã được người bán xác nhận.`;
      } else if (newStatus === "PREPARING") {
        customerTitle = "Đang chuẩn bị hàng";
        customerContent = `Người bán đang chuẩn bị hàng cho đơn ${shopOrder.shop_order_code} của bạn.`;
      } else if (newStatus === "SHIPPING") {
        customerTitle = "Đang giao hàng";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} đang trên đường giao tới bạn.`;
      } else if (newStatus === "PICKED_UP") {
        customerTitle = "Shipper đã lấy hàng";
        customerContent = `Shipper đã lấy đơn hàng ${shopOrder.shop_order_code} của bạn thành công.`;
      } else if (newStatus === "IN_TRANSIT") {
        customerTitle = "Đang luân chuyển";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} của bạn đang được luân chuyển giữa các kho.`;
      } else if (newStatus === "DELIVERING") {
        customerTitle = "Đang giao hàng";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} đang trên đường giao tới bạn.`;
      } else if (newStatus === "DELIVERED") {
        customerTitle = "Giao hàng thành công";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} đã được giao thành công. Cảm ơn bạn đã mua sắm!`;
      } else if (newStatus === "FAILED") {
        customerTitle = "Giao hàng thất bại";
        customerContent = `Giao đơn hàng ${shopOrder.shop_order_code} thất bại. Lý do: ${note || "Không có lý do"}.`;
      } else if (newStatus === "RETURN_PENDING") {
        customerTitle = "Đang chuyển hoàn";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} giao thất bại và đang trên đường chuyển hoàn về người bán.`;
      } else if (newStatus === "RETURNED") {
        customerTitle = "Đã chuyển hoàn xong";
        customerContent = `Đơn hàng ${shopOrder.shop_order_code} đã hoàn trả thành công về người bán.`;
      }
      await notificationService.createNotification(customerId, customerTitle, customerContent, "ORDER_UPDATE", {
        actionUrl: `/orders/${shopOrder.id}`,
      });
    }

    const actualShipperId = shopOrder.shipper_id || (role === "shipper" ? userId : null);
    if (actualShipperId && userId !== actualShipperId) {
      let shipperTitle = "Cập nhật trạng thái đơn";
      let shipperContent = `Đơn hàng ${shopOrder.shop_order_code} bạn đang nhận giao đã có cập nhật trạng thái mới sang ${newStatus}.`;
      if (newStatus === "RETURNED") {
        shipperTitle = "Chuyển hoàn hoàn tất";
        shipperContent = `Cửa hàng đã xác nhận nhận lại hàng hoàn cho đơn hàng ${shopOrder.shop_order_code}.`;
      }
      await notificationService.createNotification(actualShipperId, shipperTitle, shipperContent, "ORDER_UPDATE");
    }

  } catch (notifErr) {
    console.error("Failed to create order status update notification:", notifErr);
  }

  const plainOrder = typeof shopOrder.toJSON === "function" ? shopOrder.toJSON() : { ...shopOrder };
  if (plainOrder.parentOrder) {
    plainOrder.payment_method = plainOrder.parentOrder.payment_method || plainOrder.payment_method || "COD";
    plainOrder.payment_status = plainOrder.parentOrder.payment_status || plainOrder.payment_status || "UNPAID";
  }

  return plainOrder;
};

const bulkUpdateOrderStatus = async (shopOrderIds, userId, newStatus, role, options = {}) => {
  const results = [];
  const errors = [];

  for (const orderId of shopOrderIds) {
    try {
      const order = await updateOrderStatus(orderId, userId, newStatus, role, null, options);
      results.push(order);
    } catch (err) {
      errors.push({ orderId, message: err.message });
    }
  }

  if (results.length === 0 && errors.length > 0) {
    throw new Error(`Cập nhật thất bại: ${errors[0].message}`);
  }

  return { updated: results.length, errors };
};

const getShipperOrders = async (userId, { page = 1, limit = 10, status }) => {
  const where = {};

  if (status) {
    where.status = status;
    where.shipper_id = userId;
  } else {
    where.shipper_id = userId;
  }

  const offset = (page - 1) * limit;
  const { count, rows } = await db.ShopOrder.findAndCountAll({
    where,
    include: [
      { model: db.Shipment, as: "shipment" },
      {
        model: db.OrderItem,
        as: "items",
        include: [
          {
            model: db.ProductVariant,
            as: "variant",
            paranoid: false,
            include: [
              {
                model: db.Product,
                as: "product",
                paranoid: false,
                include: [{ model: db.ProductImage, as: "images" }]
              }
            ]
          }
        ]
      },
      { model: db.Shop, as: "shop", paranoid: false },
      {
        model: db.ParentOrder,
        as: "parentOrder",
        attributes: ['id', 'shipping_address', 'payment_method', 'payment_status', 'user_id', 'note']
      }
    ],
    order: [["updated_at", "DESC"]],
    limit: Number.parseInt(limit),
    offset,
    distinct: true,
  });

  // Dịch tên sản phẩm & màu sắc trong order_items sang tiếng Việt để đồng bộ hiển thị
  const plainOrders = rows.map((r) => {
    const obj = typeof r.toJSON === "function" ? r.toJSON() : { ...r };
    if (obj.parentOrder) {
      obj.payment_method = obj.parentOrder.payment_method || obj.payment_method || "COD";
      obj.payment_status = obj.parentOrder.payment_status || obj.payment_status || "UNPAID";
    }
    return obj;
  });
  try {
    const textsToTranslate = [];
    const textTargets = [];
    plainOrders.forEach((ord) => {
      (ord.items || []).forEach((item) => {
        if (item.product_name && typeof item.product_name === "string") {
          textsToTranslate.push(item.product_name);
          textTargets.push({ item, field: "product_name" });
        }
        if (item.color && typeof item.color === "string" && item.color !== "Mặc định") {
          textsToTranslate.push(item.color);
          textTargets.push({ item, field: "color" });
        }
      });
    });

    if (textsToTranslate.length > 0) {
      const translated = await translateService.translateTexts(textsToTranslate, "vi");
      textTargets.forEach((target, idx) => {
        if (translated[idx]) {
          target.item[target.field] = translated[idx];
        }
      });
    }
  } catch (translateErr) {
    console.warn("Order items translation warning:", translateErr.message);
  }

  return {
    total: count,
    totalPages: Math.ceil(count / limit),
    currentPage: Number.parseInt(page),
    orders: plainOrders,
  };
};

const getOrderDetail = async (shopOrderId, userId) => {
  const detailIncludes = [
    {
      model: db.OrderItem,
      as: "items",
      include: [
        {
          model: db.ProductVariant,
          as: "variant",
          paranoid: false,
          include: [
            {
              model: db.Product,
              as: "product",
              paranoid: false,
              include: [{ model: db.ProductImage, as: "images" }],
            },
          ],
        },
      ],
    },
    { model: db.Shop, as: "shop", paranoid: false },
    {
      model: db.ParentOrder,
      as: "parentOrder",
      attributes: ["id", "shipping_address", "payment_method", "payment_status", "user_id", "note"],
    },
    { model: db.ProductReview, as: "reviews" },
    { model: db.ReturnRequest, as: "returnRequests" },
  ];

  let shopOrder = await db.ShopOrder.findOne({
    where: { id: shopOrderId },
    include: detailIncludes,
  });

  // Fallback: hỗ trợ các thông báo cũ từng trỏ theo parent_order_id
  if (!shopOrder) {
    shopOrder = await db.ShopOrder.findOne({
      where: { parent_order_id: shopOrderId },
      include: [
        ...detailIncludes.filter((inc) => inc.as !== "parentOrder"),
        {
          model: db.ParentOrder,
          as: "parentOrder",
          where: { user_id: userId },
          required: true,
          attributes: ["id", "shipping_address", "payment_method", "payment_status", "user_id", "note"],
        },
      ],
      order: [["id", "ASC"]],
    });
  }

  if (!shopOrder) throw new Error("Không tìm thấy đơn hàng");
  if (shopOrder.parentOrder.user_id !== userId) throw new Error("Không có quyền xem đơn hàng này");

  if (
    ["VNPAY", "SEPAY"].includes(shopOrder.parentOrder.payment_method) &&
    shopOrder.parentOrder.payment_status === "UNPAID" &&
    shopOrder.status !== "CANCELLED"
  ) {
    const hoursDiff = (new Date() - new Date(shopOrder.created_at)) / (1000 * 60 * 60);
    if (hoursDiff > 24) {
      await shopOrder.update({ status: "CANCELLED" });
      shopOrder.status = "CANCELLED";
      if (shopOrder.points_used && shopOrder.points_used > 0) {
        await db.User.increment('loyalty_points', { by: shopOrder.points_used, where: { id: shopOrder.parentOrder.user_id } });
      }
      const orderItems = await db.OrderItem.findAll({ where: { shop_order_id: shopOrder.id } });
      for (const item of orderItems) {
        if (item.variant_id) {
          await db.ProductVariant.increment("stock_quantity", { by: item.quantity, where: { id: item.variant_id }, paranoid: false });
        }
      }
    }
  }

  const plainOrder = typeof shopOrder.toJSON === "function" ? shopOrder.toJSON() : { ...shopOrder };
  if (plainOrder.parentOrder) {
    plainOrder.payment_method = plainOrder.parentOrder.payment_method || plainOrder.payment_method || "COD";
    plainOrder.payment_status = plainOrder.parentOrder.payment_status || plainOrder.payment_status || "UNPAID";
  }

  return plainOrder;
};

const cancelOrder = async (shopOrderId, userId, reason) => {
  const shopOrder = await db.ShopOrder.findByPk(shopOrderId, {
    include: [{ model: db.ParentOrder, as: "parentOrder" }]
  });
  if (!shopOrder) throw new Error("Không tìm thấy đơn hàng");
  if (shopOrder.parentOrder.user_id !== userId) throw new Error("Không có quyền hủy đơn hàng này");

  const cancellableStatuses = ["PENDING", "CONFIRMED", "PREPARING"];
  if (!cancellableStatuses.includes(shopOrder.status)) {
    throw new Error("Đơn hàng ở trạng thái hiện tại không thể hủy");
  }

  const isPreparing = shopOrder.status === 'PREPARING';
  const newStatus = isPreparing ? 'CANCEL_REQUESTED' : 'CANCELLED';

  const oldStatus = shopOrder.status;
  await shopOrder.update({ status: newStatus });

  // Refund points and coupons when cancelled
  if (newStatus === "CANCELLED" && oldStatus !== "CANCELLED") {
    await refundOrderCoupons(shopOrder);
    if (shopOrder.points_used && shopOrder.points_used > 0) {
      await db.User.increment('loyalty_points', { by: shopOrder.points_used, where: { id: shopOrder.parentOrder.user_id } });
    }
    // Restore stock
    const orderItems = await db.OrderItem.findAll({ where: { shop_order_id: shopOrderId } });
    for (const item of orderItems) {
      if (item.variant_id) {
        await db.ProductVariant.increment("stock_quantity", {
          by: item.quantity,
          where: { id: item.variant_id },
          paranoid: false,
        });
      }
    }
    
    // CASH REFUND FOR CANCELLED (Convert to loyalty points)
    if (shopOrder.parentOrder && shopOrder.parentOrder.payment_method !== "COD") {
      if (shopOrder.parentOrder.payment_status !== "REFUNDED") {
        const redeemRateSetting = await db.SystemSetting.findOne({ where: { setting_key: 'LOYALTY_POINT_REDEEM_RATE' } });
        const redeemRate = redeemRateSetting ? Number(redeemRateSetting.setting_value) : 100;
        const refundAmount = Number(shopOrder.final_amount);
        const pointsToRefund = Math.floor(refundAmount / redeemRate);
        if (pointsToRefund > 0) {
          await db.User.increment('loyalty_points', { by: pointsToRefund, where: { id: shopOrder.parentOrder.user_id } });
        }
        await db.ParentOrder.update({ payment_status: "REFUNDED" }, { where: { id: shopOrder.parent_order_id } });
      }
    }
  }

  await db.ShopOrderStatusHistory.create({
    shop_order_id: shopOrderId,
    old_status: oldStatus,
    new_status: newStatus,
    note: reason || (isPreparing ? "Người dùng yêu cầu hủy" : "Người dùng hủy đơn"),
    changed_by: userId,
  });

  // Gửi thông báo
  try {
    // 1. Cho User (chính chủ)
    await notificationService.createNotification(
      userId,
      isPreparing ? "Yêu cầu hủy đơn hàng" : "Hủy đơn hàng thành công",
      isPreparing
        ? `Bạn đã gửi yêu cầu hủy đơn hàng ${shopOrder.shop_order_code}. Vui lòng chờ shop xác nhận.`
        : `Bạn đã hủy đơn hàng ${shopOrder.shop_order_code} thành công.`,
      "ORDER_UPDATE",
      { actionUrl: `/orders/${shopOrder.id}` }
    );

    // 2. Cho Vendor
    const shop = await db.Shop.findByPk(shopOrder.shop_id);
    if (shop && shop.vendor_id) {
      await notificationService.createNotification(
        shop.vendor_id,
        isPreparing ? "Yêu cầu hủy đơn từ khách" : "Khách hàng hủy đơn hàng",
        isPreparing
          ? `Khách hàng yêu cầu hủy đơn hàng ${shopOrder.shop_order_code} (đơn hàng đã ở trạng thái chuẩn bị hàng).`
          : `Khách hàng đã hủy đơn hàng ${shopOrder.shop_order_code}.`,
        "ORDER_UPDATE",
        { actionUrl: "/vendor?tab=orders" }
      );
    }
  } catch (notifErr) {
    console.error("Failed to create cancelOrder notifications:", notifErr);
  }

  const plainOrder = typeof shopOrder.toJSON === "function" ? shopOrder.toJSON() : { ...shopOrder };
  if (plainOrder.parentOrder) {
    plainOrder.payment_method = plainOrder.parentOrder.payment_method || plainOrder.payment_method || "COD";
    plainOrder.payment_status = plainOrder.parentOrder.payment_status || plainOrder.payment_status || "UNPAID";
  }

  return plainOrder;
};

const autoCompleteDeliveredOrders = async () => {
  try {
    const setting = await db.SystemSetting.findOne({ where: { setting_key: 'order_confirm_period_days' } });
    const periodDays = setting ? Number.parseFloat(setting.setting_value) : 15; // default 15 days if customer doesn't respond

    const deliveredOrders = await db.ShopOrder.findAll({
      where: { status: 'DELIVERED' },
      include: [{ model: db.ParentOrder, as: 'parentOrder' }]
    });

    const now = new Date();
    for (const order of deliveredOrders) {
      const deliveryTime = order.delivered_at || order.updated_at;
      const diffMs = now - new Date(deliveryTime);
      const diffDays = diffMs / (1000 * 60 * 60 * 24);

      if (diffDays >= periodDays) {
        await updateOrderStatus(
          order.id,
          null,
          'COMPLETED',
          'system',
          `Tự động xác nhận đã nhận hàng sau ${periodDays} ngày không phản hồi`
        );
      }
    }
  } catch (error) {
    console.error("Lỗi tự động hoàn tất đơn hàng:", error);
  }
};

export default { calculateCheckout, createOrder, getUserOrders, getUserOrderCounts, updateOrderStatus, getOrderDetail, cancelOrder, getShipperOrders, bulkUpdateOrderStatus, autoCompleteDeliveredOrders, autoAssignShipperByArea };
