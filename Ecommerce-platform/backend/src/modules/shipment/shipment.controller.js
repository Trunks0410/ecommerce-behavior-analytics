import db from "../../database/models/index.js";
import notificationService from "../notification/notification.service.js";
import {
  UTE_STATES,
  UPDATE_SOURCES,
  SOURCE_LABELS,
  COD_RECONCILIATION_STATUS,
  COD_RECONCILIATION_LABELS,
  normalizeUteState,
  mapGhnStatusToUteState,
  getUteStateMeta,
  mapUteStateToShopOrderStatus,
  evaluateStateTransition,
} from "./uteStateMachine.js";
import {
  getGhnOrderDetail,
  getGhnOrderDetailByClientCode,
  getGhnProvinces,
  getGhnDistricts,
  getGhnWards,
  resolveGhnAddress,
  calculateGhnFeeDetail,
  getGhnAvailableServices,
  getGhnLeadtime,
  previewGhnShipment,
  createGhnShipment,
  printGhnOrderUrl,
  cancelGhnOrders,
  deliveryAgainGhnOrders,
  returnGhnOrders,
} from "./ghn.service.js";

const getRole = (user) => {
  if (user.role?.role_name) return user.role.role_name;
  const roleMap = { 1: "admin", 3: "vendor", 4: "shipper", 5: "user" };
  return roleMap[user.role_id] || "user";
};

const syncShopOrderFromShipment = async (shopOrder, shipment) => {
  if (!shopOrder || !shipment) return;
  const target = (shipment.status || "").toUpperCase();
  const carrierLabel = "UTE Express";

  if (target === "DELIVERED" && shopOrder.status === "SHIPPING") {
    const transaction = await db.sequelize.transaction();
    try {
      const updates = {
        status: "DELIVERED",
        delivered_at: shipment.deliveredAt || new Date(),
      };
      if (shopOrder.parentOrder?.payment_method === "COD") {
        updates.cod_amount_collected = shopOrder.final_amount;
        updates.cod_status = "HELD_BY_SHIPPER";
        await shopOrder.parentOrder.update({ payment_status: "PAID" }, { transaction });
      }
      await shopOrder.update(updates, { transaction });
      await db.ShopOrderStatusHistory.create(
        {
          shop_order_id: shopOrder.id,
          old_status: "SHIPPING",
          new_status: "DELIVERED",
          note: `Shipper ${carrierLabel} đã giao hàng thành công.`,
          changed_by: shopOrder.parentOrder?.user_id || 1,
        },
        { transaction }
      );
      await transaction.commit();
      shopOrder.status = "DELIVERED";

      try {
        const customerId = shopOrder.parentOrder?.user_id;
        const shop = await db.Shop.findByPk(shopOrder.shop_id, { attributes: ["vendor_id"] });
        if (customerId) {
          await notificationService.createNotification(
            customerId,
            "Giao hàng thành công",
            `Đơn hàng ${shopOrder.shop_order_code} đã được giao thành công. Vui lòng kiểm tra và bấm "Đã nhận hàng".`,
            "ORDER_UPDATE",
            { actionUrl: `/orders/${shopOrder.id}` }
          );
        }
        if (shop?.vendor_id) {
          await notificationService.createNotification(
            shop.vendor_id,
            "Đơn hàng đã giao thành công",
            `Đơn hàng ${shopOrder.shop_order_code} đã được shipper ${carrierLabel} giao thành công đến khách hàng.`,
            "ORDER_UPDATE",
            { actionUrl: "/vendor?tab=orders" }
          );
        }
      } catch (notifErr) {
        console.warn("Failed to create DELIVERED notification:", notifErr.message);
      }
    } catch (err) {
      await transaction.rollback();
      console.error("Failed to sync DELIVERED status to ShopOrder:", err.message);
    }
  } else if (
    target === "DELIVERY_FAILED" &&
    ["SHIPPING", "READY_FOR_PICKUP", "PICKED_UP", "IN_TRANSIT"].includes(shopOrder.status)
  ) {
    const transaction = await db.sequelize.transaction();
    try {
      const prevStatus = shopOrder.status;
      await shopOrder.update(
        {
          status: "FAILED",
          delivery_attempts: Number(shopOrder.delivery_attempts || 0) + 1,
        },
        { transaction }
      );
      await db.ShopOrderStatusHistory.create(
        {
          shop_order_id: shopOrder.id,
          old_status: prevStatus,
          new_status: "FAILED",
          note: shipment.lastFailureReason || `Shipper ${carrierLabel} giao hàng thất bại.`,
          changed_by: shopOrder.parentOrder?.user_id || 1,
        },
        { transaction }
      );
      await transaction.commit();
      shopOrder.status = "FAILED";

      try {
        const customerId = shopOrder.parentOrder?.user_id;
        const shop = await db.Shop.findByPk(shopOrder.shop_id, { attributes: ["vendor_id"] });
        if (customerId) {
          await notificationService.createNotification(
            customerId,
            "Giao hàng thất bại",
            `Đơn hàng ${shopOrder.shop_order_code} giao không thành công (${shipment.lastFailureReason || "Khách không nghe máy / sai hẹn"}).`,
            "ORDER_UPDATE",
            { actionUrl: `/orders/${shopOrder.id}` }
          );
        }
        if (shop?.vendor_id) {
          await notificationService.createNotification(
            shop.vendor_id,
            "Đơn hàng giao thất bại",
            `Đơn hàng ${shopOrder.shop_order_code} giao thất bại. Vui lòng kiểm tra và chọn phương án giao lại hoặc hoàn hàng.`,
            "ORDER_UPDATE",
            { actionUrl: "/vendor?tab=orders" }
          );
        }
      } catch (notifErr) {
        console.warn("Failed to create FAILED notification:", notifErr.message);
      }
    } catch (err) {
      await transaction.rollback();
      console.error("Failed to sync DELIVERY_FAILED status to ShopOrder:", err.message);
    }
  } else if (target === "RETURNED" && ["SHIPPING", "FAILED", "RETURN_PENDING"].includes(shopOrder.status)) {
    const transaction = await db.sequelize.transaction();
    try {
      const prevStatus = shopOrder.status;
      await shopOrder.update({ status: "RETURNED" }, { transaction });
      await db.ShopOrderStatusHistory.create(
        {
          shop_order_id: shopOrder.id,
          old_status: prevStatus,
          new_status: "RETURNED",
          note: `Đơn hàng đã hoàn về cửa hàng qua ${carrierLabel}.`,
          changed_by: shopOrder.parentOrder?.user_id || 1,
        },
        { transaction }
      );

      // Hoàn tồn kho khi đơn hoàn về Shop
      const orderItems = await db.OrderItem.findAll({
        where: { shop_order_id: shopOrder.id },
        transaction,
      });
      for (const item of orderItems) {
        if (item.variant_id) {
          await db.ProductVariant.increment("stock_quantity", {
            by: item.quantity,
            where: { id: item.variant_id },
            transaction,
          });
        }
      }

      // Quy đổi tiền đã thanh toán (VNPay/SePay) thành điểm thưởng (bản demo)
      let refundedPoints = 0;
      if (
        shopOrder.parentOrder &&
        shopOrder.parentOrder.payment_method !== "COD" &&
        shopOrder.parentOrder.payment_status === "PAID"
      ) {
        const redeemRateSetting = await db.SystemSetting.findOne({
          where: { setting_key: "LOYALTY_POINT_REDEEM_RATE" },
          transaction,
        });
        const redeemRate = redeemRateSetting ? Number(redeemRateSetting.setting_value) : 100;
        refundedPoints = Math.floor(Number(shopOrder.final_amount || 0) / redeemRate);
        if (refundedPoints > 0) {
          await db.User.increment("loyalty_points", {
            by: refundedPoints,
            where: { id: shopOrder.parentOrder.user_id },
            transaction,
          });
        }
        if (Number(shopOrder.points_used || 0) > 0) {
          await db.User.increment("loyalty_points", {
            by: Number(shopOrder.points_used),
            where: { id: shopOrder.parentOrder.user_id },
            transaction,
          });
        }
        await db.ParentOrder.update(
          { payment_status: "REFUNDED" },
          { where: { id: shopOrder.parent_order_id }, transaction }
        );
      }

      await transaction.commit();
      shopOrder.status = "RETURNED";

      try {
        const customerId = shopOrder.parentOrder?.user_id;
        const shop = await db.Shop.findByPk(shopOrder.shop_id, { attributes: ["vendor_id"] });
        if (customerId) {
          await notificationService.createNotification(
            customerId,
            "Đơn hàng đã hoàn trả",
            refundedPoints > 0
              ? `Đơn hàng ${shopOrder.shop_order_code} đã hoàn về cửa hàng. Bạn được hoàn ${refundedPoints.toLocaleString("vi-VN")} điểm vào tài khoản.`
              : `Đơn hàng ${shopOrder.shop_order_code} đã được hoàn về cửa hàng qua ${carrierLabel}.`,
            "ORDER_UPDATE",
            { actionUrl: `/orders/${shopOrder.id}` }
          );
        }
        if (shop?.vendor_id) {
          await notificationService.createNotification(
            shop.vendor_id,
            "Đơn hàng đã hoàn về shop",
            `Đơn hàng ${shopOrder.shop_order_code} đã được chuyển hoàn về cửa hàng.`,
            "ORDER_UPDATE",
            { actionUrl: "/vendor?tab=orders" }
          );
        }
      } catch (notifErr) {
        console.warn("Failed to create RETURNED notification:", notifErr.message);
      }
    } catch (err) {
      await transaction.rollback();
      console.error("Failed to sync RETURNED status to ShopOrder:", err.message);
    }
  }
};

const handleShipmentWebhook = async (req, res) => {
  try {
    const apiKey = req.headers["x-service-api-key"];
    const expectedKey = process.env.UTE_SHIPMENT_SERVICE_API_KEY;
    if (expectedKey && apiKey !== expectedKey) {
      return res.status(401).json({ message: "Unauthorized webhook" });
    }

    const { orderReference, status, deliveredAt } = req.body || {};
    if (!orderReference || !status) {
      return res.status(400).json({ message: "orderReference and status are required" });
    }

    const shopOrder = await db.ShopOrder.findOne({
      where: { shop_order_code: orderReference },
      include: [{ model: db.ParentOrder, as: "parentOrder" }],
    });
    if (!shopOrder) {
      return res.status(404).json({ message: "ShopOrder not found" });
    }

    await syncShopOrderFromShipment(shopOrder, { status, deliveredAt });
    return res.status(200).json({ message: "Synced", status: shopOrder.status });
  } catch (error) {
    console.error("Shipment webhook error:", error);
    return res.status(500).json({ message: "Webhook error" });
  }
};

const SELLER_STAGE_NOTES = {
  PENDING: "Đơn hàng đang chờ nhà bán hàng xác nhận.",
  CONFIRMED: "Nhà bán hàng đã xác nhận đơn hàng.",
  PREPARING: "Nhà bán hàng đang chuẩn bị và đóng gói sản phẩm.",
  READY_FOR_PICKUP: "Đơn hàng đã sẵn sàng bàn giao cho đơn vị vận chuyển.",
  SHIPPING: "Nhà bán hàng đã bàn giao đơn hàng cho đơn vị vận chuyển.",
  DELIVERED: "Đơn hàng đã được giao thành công đến người nhận.",
  COMPLETED: "Đơn hàng đã hoàn tất.",
  CANCELLED: "Đơn hàng đã bị hủy.",
  CANCEL_REQUESTED: "Người mua đã gửi yêu cầu hủy đơn hàng.",
  RETURN_PENDING: "Đơn hàng đang trong quá trình chuyển hoàn.",
  RETURNED: "Đơn hàng đã hoàn về cửa hàng.",
};

const GHN_STATUS_NOTES = {
  ready_to_pick: "UTE Express đã tiếp nhận vận đơn và đang chờ lấy hàng.",
  picking: "Bưu tá UTE Express đang đến cửa hàng lấy hàng.",
  cancel: "Vận đơn UTE Express đã bị hủy.",
  money_collect_picking: "UTE Express đang thu tiền người gửi khi lấy hàng.",
  picked: "UTE Express đã lấy hàng thành công.",
  storing: "Kiện hàng đang được lưu tại kho phân loại UTE Express.",
  transporting: "Kiện hàng đang được luân chuyển qua các bưu cục.",
  sorting: "Kiện hàng đang được phân loại tại trung tâm khai thác.",
  delivering: "Bưu tá UTE Express đang giao hàng đến người nhận.",
  money_collect_delivering: "Bưu tá UTE Express đang giao hàng và thu hộ COD.",
  delivered: "UTE Express đã giao hàng thành công đến người nhận.",
  delivery_fail: "UTE Express giao hàng thất bại.",
  waiting_to_return: "Đơn hàng đang chờ chuyển hoàn về cửa hàng.",
  return: "Đơn hàng đang được xử lý chuyển hoàn.",
  return_transporting: "Đơn hàng đang luân chuyển hoàn về cửa hàng.",
  return_sorting: "Đơn hàng hoàn đang được phân loại tại kho.",
  returning: "Bưu tá UTE Express đang trả hàng về cửa hàng.",
  returned: "Đơn hàng đã được hoàn trả về cửa hàng thành công.",
  damage: "Kiện hàng gặp sự cố hư hỏng.",
  lost: "Kiện hàng bị thất lạc.",
  exception: "Kiện hàng phát sinh trạng thái ngoại lệ cần xử lý.",
};

const GHN_STATUS_LABELS = {
  ready_to_pick: "Chờ lấy hàng",
  picking: "Đang lấy hàng",
  cancel: "Đã hủy vận đơn",
  money_collect_picking: "Đang thu tiền người gửi",
  picked: "Đã lấy hàng",
  storing: "Đang lưu kho GHN",
  transporting: "Đang trung chuyển",
  sorting: "Đang phân loại",
  delivering: "Đang giao hàng",
  money_collect_delivering: "Đang giao & thu hộ COD",
  delivered: "Đã giao thành công",
  delivery_fail: "Giao hàng thất bại",
  waiting_to_return: "Chờ chuyển hoàn",
  return: "Đang chuyển hoàn",
  return_transporting: "Đang trung chuyển hoàn",
  return_sorting: "Đang phân loại hàng hoàn",
  returning: "Đang trả hàng về shop",
  returned: "Đã hoàn trả về shop",
  damage: "Hàng bị hư hỏng",
  lost: "Hàng bị thất lạc",
};

const formatGhnStatusLabel = (status) => {
  const uteState = mapGhnStatusToUteState(status);
  return getUteStateMeta(uteState).label;
};

const isSimulatedTracking = (trackingNumber) => {
  const code = String(trackingNumber || "").trim().toUpperCase();
  return !code || code.startsWith("GHN-SIM-") || code.startsWith("UTEM") || code.startsWith("UTE-");
};

const computeAvailableActions = ({ trackingNumber, ghnStatus, uteStatus, orderStatus, vendorReturnConfirmedAt }) => {
  const actions = [];
  const normOrder = String(orderStatus || "").toUpperCase();
  const normUte = normalizeUteState(uteStatus || ghnStatus || normOrder);
  const isTerminalOrder = ["DELIVERED", "COMPLETED", "CANCELLED", "RETURNED", "CANCEL_REQUESTED"].includes(normOrder);
  const isTerminalUte = getUteStateMeta(normUte).isTerminal;

  if (trackingNumber) {
    actions.push("SYNC");
    if (!isSimulatedTracking(trackingNumber)) {
      actions.push("PRINT_A5");
      if (!isTerminalOrder && !isTerminalUte) {
        const s = String(ghnStatus || "").toLowerCase();
        if (["ready_to_pick", "picking", "money_collect_picking", "pending_pickup"].includes(s) || normUte === UTE_STATES.AWAITING_PICKUP || normUte === UTE_STATES.PICKING_UP) {
          actions.push("CANCEL");
        }
        if (["storing", "delivery_fail", "waiting_to_return", "return"].includes(s) || normUte === UTE_STATES.DELIVERY_FAILED) {
          actions.push("RETRY_DELIVERY");
        }
        if (["delivery_fail", "storing", "waiting_to_return", "return"].includes(s) || normUte === UTE_STATES.DELIVERY_FAILED) {
          actions.push("RETURN");
        }
      }
    }
  }

  if (
    (normUte === UTE_STATES.RETURNED || normOrder === "RETURNED") &&
    !vendorReturnConfirmedAt
  ) {
    actions.push("CONFIRM_RETURN");
  }

  return actions;
};

const getShipmentByOrder = async (req, res) => {
  try {
    const shopOrder = await db.ShopOrder.findByPk(req.params.orderId, {
      include: [{ model: db.ParentOrder, as: "parentOrder" }],
    });
    if (!shopOrder) return res.status(404).json({ message: "Không tìm thấy đơn hàng." });

    const role = getRole(req.user);
    let hasAccess = role === "admin"
      || Number(shopOrder.parentOrder?.user_id) === Number(req.user.id);
    if (role === "vendor") {
      hasAccess = Boolean(await db.Shop.findOne({
        where: { id: shopOrder.shop_id, vendor_id: req.user.id },
        attributes: ["id"],
      }));
    }
    if (!hasAccess) return res.status(404).json({ message: "Không tìm thấy đơn hàng." });

    const [statusLogs, localShipment] = await Promise.all([
      db.ShopOrderStatusHistory.findAll({
        where: { shop_order_id: shopOrder.id },
        order: [["changed_at", "ASC"], ["id", "ASC"]],
      }),
      db.Shipment.findOne({
        where: { shop_order_id: shopOrder.id },
        include: [
          {
            model: db.ShipmentHistory,
            as: "histories",
            separate: true,
            order: [["event_time", "DESC"], ["created_at", "DESC"], ["id", "DESC"]],
          },
        ],
      }),
    ]);

    let ghnDetail = null;
    let syncLookupError = null;
    if (!isSimulatedTracking(localShipment?.tracking_number)) {
      try {
        ghnDetail = await getGhnOrderDetail(localShipment.tracking_number);
        if (ghnDetail?.status) {
          await syncShopOrderFromGhnDetail(shopOrder, ghnDetail, localShipment, {
            source: UPDATE_SOURCES.GHN_SYNC,
          });
        }
      } catch (err) {
        syncLookupError = err.message || "Không thể kết nối API vận chuyển.";
        console.warn("GHN detail lookup warning:", syncLookupError);
        await localShipment.update({ last_sync_error: syncLookupError }).catch(() => {});
      }
    }

    // 1. Lịch sử từ lúc đặt hàng & nhà bán hàng xử lý
    const sellerHistories = [
      {
        id: `order-placed-${shopOrder.id}`,
        shipment_id: localShipment?.id ?? null,
        status: "ORDER_PLACED",
        title: "Đơn hàng đã được đặt",
        description: "Đơn hàng đã được đặt thành công.",
        location: null,
        note: "Đơn hàng đã được đặt thành công.",
        source: UPDATE_SOURCES.INTERNAL,
        source_label: SOURCE_LABELS.INTERNAL,
        proof_image_url: null,
        event_time: shopOrder.created_at,
        created_at: shopOrder.created_at,
      },
    ];

    for (const log of statusLogs) {
      const statusCode = log.new_status;
      if (!statusCode || statusCode === "PENDING") continue;
      const stageTitle =
        statusCode === "SHIPPING"
          ? "Nhà bán hàng đã bàn giao đơn hàng cho đơn vị vận chuyển UTE Express."
          : SELLER_STAGE_NOTES[statusCode] || `Cập nhật trạng thái: ${statusCode}`;
      const normalizedNote =
        log.note && log.note.includes("GHN")
          ? log.note.replace(/GHN Express|GHN/g, "UTE Express")
          : log.note;
      sellerHistories.push({
        id: `order-hist-${log.id}`,
        shipment_id: localShipment?.id ?? null,
        status: statusCode,
        title: stageTitle,
        description: normalizedNote || stageTitle,
        location: null,
        note: normalizedNote || stageTitle,
        source: UPDATE_SOURCES.INTERNAL,
        source_label: SOURCE_LABELS.INTERNAL,
        proof_image_url: null,
        event_time: log.changed_at,
        created_at: log.changed_at,
      });
    }

    // 2. Lịch sử sự kiện lưu trong ShipmentHistory + log mới nhất từ GHN
    const dbHistories = (localShipment?.histories || []).map((h) => {
      const meta = getUteStateMeta(h.status);
      return {
        id: `ship-hist-${h.id}`,
        shipment_id: h.shipment_id,
        status: h.status,
        title: meta.label,
        description: h.description || h.note || meta.description,
        location: h.location || null,
        note: h.note || h.description || meta.label,
        source: h.source || UPDATE_SOURCES.INTERNAL,
        source_label: SOURCE_LABELS[h.source] || SOURCE_LABELS.INTERNAL,
        ...(role !== "user" ? { ghn_status: h.ghn_status || null } : {}),
        proof_image_url: h.proof_image_url || null,
        event_time: h.event_time || h.created_at,
        created_at: h.event_time || h.created_at,
      };
    });

    const ghnLogHistories = (ghnDetail?.log ?? []).map((entry, index) => {
      const ghnKey = String(entry.status || "").toLowerCase();
      const uteState = mapGhnStatusToUteState(ghnKey);
      const meta = getUteStateMeta(uteState);
      return {
        id: `ghn-log-${localShipment?.id || shopOrder.id}-${index}`,
        shipment_id: localShipment?.id ?? null,
        status: uteState,
        title: meta.label,
        description: GHN_STATUS_NOTES[ghnKey] || meta.description,
        location: null,
        note: GHN_STATUS_NOTES[ghnKey] || meta.label,
        source: UPDATE_SOURCES.GHN_SYNC,
        source_label: SOURCE_LABELS.GHN_SYNC,
        ...(role !== "user" ? { ghn_status: ghnKey } : {}),
        proof_image_url: null,
        event_time: entry.updated_date,
        created_at: entry.updated_date,
      };
    });

    // Gộp và loại trùng theo timestamp + status, sắp xếp mới nhất lên trên
    const dedupMap = new Map();
    for (const item of [...dbHistories, ...ghnLogHistories, ...sellerHistories]) {
      const ts = item.event_time ? new Date(item.event_time).toISOString().slice(0, 19) : "";
      const dedupKey = `${item.status}:${ts}:${item.title}`;
      if (!dedupMap.has(dedupKey)) {
        dedupMap.set(dedupKey, item);
      }
    }
    const combinedHistories = Array.from(dedupMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const resolvedProvider = "UTE_EXPRESS";
    const trackingNumber = localShipment?.tracking_number ?? null;
    const isTerminalOrder = ["DELIVERED", "COMPLETED", "CANCELLED", "RETURNED"].includes(shopOrder.status);
    const rawUteState = localShipment?.status
      ? normalizeUteState(localShipment.status)
      : shopOrder.status === "PREPARING" || shopOrder.status === "CONFIRMED" || shopOrder.status === "PENDING"
        ? UTE_STATES.WAITING_FOR_PACKING
        : normalizeUteState(shopOrder.status);
    const shipmentStatus = isTerminalOrder
      ? normalizeUteState(shopOrder.status === "COMPLETED" ? "DELIVERED" : shopOrder.status)
      : rawUteState;
    const stateMeta = getUteStateMeta(shipmentStatus);

    const isCodOrder = shopOrder.parentOrder?.payment_method === "COD";
    const codAmount = Number(
      localShipment?.cod_amount || (isCodOrder ? shopOrder.final_amount : 0) || 0
    );
    const codCollectedAmount = Number(
      localShipment?.cod_collected_amount ?? shopOrder.cod_amount_collected ?? 0
    );
    const codRemittedAmount = Number(localShipment?.cod_remitted_amount || 0);
    const codPendingAmount = Number(
      localShipment?.cod_pending_amount ??
        (isCodOrder && shipmentStatus === UTE_STATES.DELIVERED
          ? Math.max(0, codCollectedAmount - codRemittedAmount)
          : isCodOrder
            ? codAmount
            : 0)
    );
    const codDiscrepancyAmount = Number(localShipment?.cod_discrepancy_amount || 0);
    const codReconciliationStatus = isCodOrder
      ? localShipment?.cod_reconciliation_status ||
        (shipmentStatus === UTE_STATES.DELIVERED
          ? COD_RECONCILIATION_STATUS.REMITTANCE_PENDING
          : COD_RECONCILIATION_STATUS.PENDING)
      : COD_RECONCILIATION_STATUS.NOT_COD;

    const availableActions = computeAvailableActions({
      trackingNumber,
      ghnStatus: ghnDetail?.status ?? localShipment?.ghn_status,
      uteStatus: shipmentStatus,
      orderStatus: shopOrder.status,
      vendorReturnConfirmedAt: localShipment?.vendor_return_confirmed_at,
    });

    return res.status(200).json({
      message: "Success",
      data: {
        provider: resolvedProvider,
        provider_name: "UTE Express",
        tracking_number: trackingNumber,
        status: shipmentStatus,
        state_meta: {
          ...stateMeta,
          event_time: localShipment?.last_event_at || localShipment?.updated_at || shopOrder.updated_at,
          source: localShipment?.status_source || UPDATE_SOURCES.INTERNAL,
          source_label: SOURCE_LABELS[localShipment?.status_source] || SOURCE_LABELS.INTERNAL,
        },
        order_status: shopOrder.status,
        shipper_info: null,
        cod_amount: codAmount,
        cod_status: shopOrder.cod_status || "NOT_COD",
        cod_info: {
          is_cod: isCodOrder,
          cod_amount: codAmount,
          cod_collected_amount: codCollectedAmount,
          cod_remitted_amount: codRemittedAmount,
          cod_pending_amount: codPendingAmount,
          cod_discrepancy_amount: codDiscrepancyAmount,
          cod_reconciled_at: localShipment?.cod_reconciled_at || null,
          cod_reconciliation_status: codReconciliationStatus,
          cod_reconciliation_label:
            COD_RECONCILIATION_LABELS[codReconciliationStatus] || COD_RECONCILIATION_LABELS.PENDING,
        },
        delivery_attempts: Number(localShipment?.delivery_attempts ?? shopOrder.delivery_attempts ?? 0),
        failure_reason: localShipment?.failure_reason || null,
        delivered_at: localShipment?.delivered_at || shopOrder.delivered_at || null,
        delivery_proof: localShipment?.delivery_proof || null,
        delivery_failed_at: localShipment?.delivery_failed_at || null,
        return_requested_at: localShipment?.return_requested_at || null,
        returned_at: localShipment?.returned_at || null,
        vendor_return_confirmed_at: localShipment?.vendor_return_confirmed_at || null,
        cancelled_at: localShipment?.cancelled_at || null,
        status_source: localShipment?.status_source || UPDATE_SOURCES.INTERNAL,
        status_source_label: SOURCE_LABELS[localShipment?.status_source] || SOURCE_LABELS.INTERNAL,
        last_synced_at: localShipment?.last_synced_at || localShipment?.updated_at || null,
        last_sync_error: syncLookupError || localShipment?.last_sync_error || null,
        timeline: combinedHistories,
        available_actions: availableActions,
        id: localShipment?.id ?? `order-${shopOrder.id}`,
        shop_order_id: shopOrder.id,
        carrier: resolvedProvider,
        shipping_fee: Number(localShipment?.shipping_fee ?? shopOrder.shipping_fee ?? 0),
        estimated_delivery_date:
          ghnDetail?.leadtime ||
          ghnDetail?.expected_delivery_time ||
          localShipment?.estimated_delivery_date ||
          null,
        ...(role !== "user" && ghnDetail ? { ghn_detail: formatGhnDetailSummary(ghnDetail) } : {}),
        histories: combinedHistories,
      },
    });
  } catch (error) {
    console.error("Failed to load shipment:", error);
    const status = error.isAxiosError ? 502 : 500;
    return res.status(status).json({
      message: status === 502
        ? "Không thể tải thông tin vận đơn từ đơn vị vận chuyển."
        : "Đã xảy ra lỗi khi tải thông tin vận đơn.",
    });
  }
};

// =====================================================================
// GHN EXPRESS SANDBOX EXTENSIONS (PRIORITIES 1 - 7)
// =====================================================================

const processedGhnWebhooks = new Set();
const trackWebhookIdempotency = (key) => {
  if (!key) return false;
  if (processedGhnWebhooks.has(key)) return true;
  if (processedGhnWebhooks.size > 2000) {
    const firstKey = processedGhnWebhooks.values().next().value;
    processedGhnWebhooks.delete(firstKey);
  }
  processedGhnWebhooks.add(key);
  return false;
};

const formatGhnDetailSummary = (detail) => {
  if (!detail) return null;
  return {
    order_code: detail.order_code,
    client_order_code: detail.client_order_code,
    status: detail.status,
    sender: {
      name: detail.from_name,
      phone: detail.from_phone,
      address: detail.from_address,
    },
    receiver: {
      name: detail.to_name,
      phone: detail.to_phone,
      address: detail.to_address,
    },
    package: {
      weight: detail.weight,
      converted_weight: detail.converted_weight,
      length: detail.length,
      width: detail.width,
      height: detail.height,
      content: detail.content,
      cod_amount: Number(detail.cod_amount || 0),
      insurance_value: Number(detail.insurance_value || 0),
    },
    fee: {
      total_fee: Number(detail.total_fee || detail.fee?.total || 0),
      main_service: Number(detail.fee?.main_service || 0),
      insurance: Number(detail.fee?.insurance || 0),
      cod_fee: Number(detail.fee?.cod_fee || 0),
    },
    expected_delivery_time: detail.leadtime || detail.expected_delivery_time || null,
    created_date: detail.created_date || null,
    updated_date: detail.updated_date || null,
    finish_date: detail.finish_date || null,
    note: detail.note || null,
    required_note: detail.required_note || null,
    log: Array.isArray(detail.log) ? detail.log : [],
  };
};

const assertVendorOrAdminOrderAccess = async (user, orderId) => {
  const shopOrder = await db.ShopOrder.findByPk(orderId, {
    include: [
      { model: db.ParentOrder, as: "parentOrder" },
      { model: db.OrderItem, as: "items" },
      { model: db.Shop, as: "shop" },
    ],
  });
  if (!shopOrder) {
    const err = new Error("Không tìm thấy đơn hàng.");
    err.statusCode = 404;
    throw err;
  }
  const role = getRole(user);
  if (role === "admin") return shopOrder;
  if (role === "vendor" && Number(shopOrder.shop?.vendor_id) === Number(user.id)) {
    return shopOrder;
  }
  const err = new Error("Bạn không có quyền thao tác trên đơn hàng này.");
  err.statusCode = 403;
  throw err;
};

const buildOrderShipmentPayload = async (shopOrder, overrides = {}) => {
  const pickupAddress = shopOrder.shop
    ? await db.UserAddress.findOne({
        where: { user_id: shopOrder.shop.vendor_id },
        order: [["is_default", "DESC"], ["id", "ASC"]],
      })
    : null;
  if (!pickupAddress) {
    throw new Error("Cửa hàng cần có địa chỉ lấy hàng trong Cài đặt trước khi thao tác GHN.");
  }

  const recipientAddress = shopOrder.parentOrder?.address_id
    ? await db.UserAddress.findByPk(shopOrder.parentOrder.address_id)
    : null;
  const shippingAddress = shopOrder.parentOrder?.shipping_address || "";
  const addressParts = shippingAddress.split(",").map((p) => p.trim());
  const recipientName = recipientAddress?.receiver_name || addressParts[0] || "Khách hàng";
  const recipientPhone = recipientAddress?.phone || addressParts[1] || "0900000000";
  const recipientAddressText = recipientAddress
    ? [recipientAddress.street, recipientAddress.ward, recipientAddress.district, recipientAddress.province]
        .filter(Boolean)
        .join(", ")
    : addressParts.slice(2).filter(Boolean).join(", ");

  return {
    orderReference: shopOrder.shop_order_code,
    pickupName: pickupAddress.receiver_name || shopOrder.shop?.shop_name || "Gian hàng MeeMart",
    pickupPhone: pickupAddress.phone || "0909121345",
    pickupAddress: [pickupAddress.street, pickupAddress.ward, pickupAddress.district, pickupAddress.province]
      .filter(Boolean)
      .join(", "),
    pickupProvince: pickupAddress.province || "TP. Hồ Chí Minh",
    pickupDistrict: pickupAddress.district || "Quận 1",
    pickupWard: pickupAddress.ward || "Phường Bến Nghé",
    recipientName,
    recipientPhone,
    recipientAddress: recipientAddressText,
    recipientProvince: recipientAddress?.province || "",
    recipientDistrict: recipientAddress?.district || "",
    recipientWard: recipientAddress?.ward || "",
    note: overrides.note || shopOrder.parentOrder?.note || "Đơn hàng MeeMart",
    requiredNote: overrides.requiredNote || "CHOXEMHANGKHONGTHU",
    paymentMethod: shopOrder.parentOrder?.payment_method === "COD" ? "COD" : "PREPAID",
    codAmount:
      overrides.codAmount !== undefined
        ? Number(overrides.codAmount)
        : shopOrder.parentOrder?.payment_method === "COD"
          ? Number(shopOrder.final_amount)
          : 0,
    insuranceValue:
      overrides.insuranceValue !== undefined
        ? Number(overrides.insuranceValue)
        : Number(shopOrder.subtotal || shopOrder.final_amount || 0),
    weight: overrides.weight || 500,
    length: overrides.length || 20,
    width: overrides.width || 15,
    height: overrides.height || 10,
    serviceTypeId: overrides.serviceTypeId || 2,
    items: (shopOrder.items || []).map((it) => ({
      name: it.product_name,
      sku: it.sku,
      quantity: it.quantity,
      price: it.unit_price,
    })),
  };
};

const syncShopOrderFromGhnDetail = async (shopOrder, ghnDetail, localShipment, options = {}) => {
  if (!shopOrder || !ghnDetail?.status) return { synced: false };
  const ghnStatus = String(ghnDetail.status).toLowerCase();
  const nextUteState = mapGhnStatusToUteState(ghnStatus);
  const targetOrderStatus = mapUteStateToShopOrderStatus(nextUteState);
  const source = options.source || UPDATE_SOURCES.GHN_SYNC;
  const eventTime = options.eventTime
    ? new Date(options.eventTime)
    : ghnDetail.finish_date
      ? new Date(ghnDetail.finish_date)
      : ghnDetail.updated_date
        ? new Date(ghnDetail.updated_date)
        : new Date();
  const now = new Date();

  const currentUteState = localShipment?.status
    ? normalizeUteState(localShipment.status)
    : normalizeUteState(shopOrder.status);

  const transition = evaluateStateTransition({
    currentState: currentUteState,
    nextState: nextUteState,
    eventTime,
    lastEventAt: localShipment?.last_event_at,
  });

  if (!transition.allowed) {
    if (localShipment) {
      await localShipment.update({ last_synced_at: now, last_sync_error: null }).catch(() => {});
    }
    return {
      synced: false,
      skippedReason: transition.reason,
      currentState: transition.currentState,
      nextState: transition.nextState,
      orderStatus: shopOrder.status,
    };
  }

  const isCodOrder = shopOrder.parentOrder?.payment_method === "COD";
  const codAmount = Number(localShipment?.cod_amount || (isCodOrder ? shopOrder.final_amount : 0) || 0);
  const stateMeta = getUteStateMeta(nextUteState);

  if (localShipment) {
    const shipmentUpdates = {
      status: nextUteState,
      carrier_code: "GHN",
      ghn_status: ghnStatus,
      status_source: source,
      last_event_at: eventTime,
      last_synced_at: now,
      last_sync_error: null,
      estimated_delivery_date:
        ghnDetail.leadtime || ghnDetail.expected_delivery_time || localShipment.estimated_delivery_date,
    };
    if (Number(ghnDetail.total_fee) > 0) {
      shipmentUpdates.shipping_fee = Number(ghnDetail.total_fee);
    }

    if (nextUteState === UTE_STATES.DELIVERED) {
      shipmentUpdates.delivered_at = ghnDetail.finish_date ? new Date(ghnDetail.finish_date) : eventTime;
      if (options.deliveryProof || ghnDetail.delivery_proof) {
        shipmentUpdates.delivery_proof = options.deliveryProof || ghnDetail.delivery_proof;
      }
      if (isCodOrder && codAmount > 0) {
        const remitted = Number(localShipment.cod_remitted_amount || 0);
        shipmentUpdates.cod_amount = codAmount;
        shipmentUpdates.cod_collected_amount = codAmount;
        shipmentUpdates.cod_pending_amount = Math.max(0, codAmount - remitted);
        shipmentUpdates.cod_reconciliation_status =
          remitted >= codAmount
            ? COD_RECONCILIATION_STATUS.REMITTED
            : COD_RECONCILIATION_STATUS.REMITTANCE_PENDING;
      }
    } else if (nextUteState === UTE_STATES.DELIVERY_FAILED) {
      shipmentUpdates.delivery_failed_at = eventTime;
      shipmentUpdates.failure_reason =
        options.failureReason ||
        ghnDetail.reason ||
        "UTE Express giao hàng không thành công (khách hẹn lại / không liên hệ được).";
      if (currentUteState !== UTE_STATES.DELIVERY_FAILED) {
        shipmentUpdates.delivery_attempts = Number(localShipment.delivery_attempts || 0) + 1;
      }
    } else if (nextUteState === UTE_STATES.RETURNING && !localShipment.return_requested_at) {
      shipmentUpdates.return_requested_at = eventTime;
    } else if (nextUteState === UTE_STATES.RETURNED) {
      shipmentUpdates.returned_at = eventTime;
    } else if (nextUteState === UTE_STATES.CANCELLED) {
      shipmentUpdates.cancelled_at = eventTime;
    }

    await localShipment.update(shipmentUpdates);

    const shouldRecordHistory =
      transition.reason === "VALID_TRANSITION" || Boolean(options.idempotencyKey);
    if (shouldRecordHistory) {
      const historyNote =
        options.failureReason ||
        GHN_STATUS_NOTES[ghnStatus] ||
        stateMeta.description;
      const historyPayload = {
        shipment_id: localShipment.id,
        status: nextUteState,
        ghn_status: ghnStatus,
        source,
        note: historyNote,
        description: stateMeta.description,
        event_time: eventTime,
        idempotency_key: options.idempotencyKey || null,
      };
      if (options.idempotencyKey) {
        await db.ShipmentHistory.findOrCreate({
          where: { idempotency_key: options.idempotencyKey },
          defaults: historyPayload,
        }).catch(() => {});
      } else {
        await db.ShipmentHistory.create(historyPayload).catch(() => {});
      }
    }
  }

  // Sync ShopOrder status safely without breaking Ecommerce order rules
  if (targetOrderStatus === "DELIVERED" && shopOrder.status === "SHIPPING") {
    await syncShopOrderFromShipment(shopOrder, {
      status: "DELIVERED",
      deliveredAt: ghnDetail.finish_date || eventTime,
    });
  } else if (
    targetOrderStatus === "FAILED" &&
    ["SHIPPING", "READY_FOR_PICKUP", "PICKED_UP", "IN_TRANSIT"].includes(shopOrder.status)
  ) {
    await syncShopOrderFromShipment(shopOrder, {
      status: "DELIVERY_FAILED",
      lastFailureReason:
        options.failureReason ||
        ghnDetail.reason ||
        "UTE Express thông báo giao hàng thất bại.",
    });
  } else if (
    targetOrderStatus === "RETURN_PENDING" &&
    ["SHIPPING", "FAILED"].includes(shopOrder.status)
  ) {
    const oldStatus = shopOrder.status;
    await shopOrder.update({ status: "RETURN_PENDING" });
    await db.ShopOrderStatusHistory.create({
      shop_order_id: shopOrder.id,
      old_status: oldStatus,
      new_status: "RETURN_PENDING",
      note: GHN_STATUS_NOTES[ghnStatus] || "UTE Express chuyển trạng thái đang hoàn hàng.",
      changed_by: shopOrder.parentOrder?.user_id || 1,
    });
  } else if (
    targetOrderStatus === "RETURNED" &&
    ["SHIPPING", "FAILED", "RETURN_PENDING"].includes(shopOrder.status)
  ) {
    await syncShopOrderFromShipment(shopOrder, { status: "RETURNED" });
  } else if (
    targetOrderStatus === "CANCELLED" &&
    ["SHIPPING", "READY_FOR_PICKUP", "PREPARING"].includes(shopOrder.status)
  ) {
    const oldStatus = shopOrder.status;
    await shopOrder.update({ status: "CANCELLED" });
    await db.ShopOrderStatusHistory.create({
      shop_order_id: shopOrder.id,
      old_status: oldStatus,
      new_status: "CANCELLED",
      note: "Vận đơn UTE Express đã được hủy.",
      changed_by: shopOrder.parentOrder?.user_id || 1,
    });
  } else if (targetOrderStatus === "SHIPPING" && shopOrder.status === "FAILED") {
    await shopOrder.update({ status: "SHIPPING" });
    await db.ShopOrderStatusHistory.create({
      shop_order_id: shopOrder.id,
      old_status: "FAILED",
      new_status: "SHIPPING",
      note: "UTE Express đang tiến hành giao lại đơn hàng.",
      changed_by: shopOrder.parentOrder?.user_id || 1,
    });
  }

  return {
    synced: true,
    ghnStatus,
    shipmentStatus: nextUteState,
    orderStatus: shopOrder.status,
  };
};

// Helper tính phí vận chuyển thống nhất (dùng chung cho API /calculate-fee và order.service.js)
export const calculateUnifiedShippingFee = async ({
  address = {},
  fromAddress = {},
  shopId,
  items = [],
  weight,
  codAmount = 0,
  insuranceValue,
} = {}) => {
  const FALLBACK_FEE = 30000;
  try {
    const totalWeight =
      Number(weight) > 0
        ? Number(weight)
        : Array.isArray(items) && items.length > 0
          ? items.reduce((sum, it) => sum + Math.max(100, Number(it.weight || 500)) * Math.max(1, Number(it.quantity || 1)), 0)
          : 500;

    const totalGoodsValue =
      Number(insuranceValue) > 0
        ? Number(insuranceValue)
        : Array.isArray(items) && items.length > 0
          ? items.reduce((sum, it) => sum + Math.max(0, Number(it.price ?? it.unit_price ?? 0)) * Math.max(1, Number(it.quantity || 1)), 0)
          : Number(codAmount || 0);

    const toProvince = address?.province || "";
    const toDistrict = address?.district || "";
    const toWard = address?.ward || "";

    let fromProvince = fromAddress?.province || "TP. Hồ Chí Minh";
    let fromDistrict = fromAddress?.district || "Quận 1";
    let fromWard = fromAddress?.ward || "Phường Bến Nghé";

    if (shopId) {
      const shop = await db.Shop.findByPk(shopId, { attributes: ["id", "vendor_id"] });
      if (shop?.vendor_id) {
        const pickupAddr = await db.UserAddress.findOne({
          where: { user_id: shop.vendor_id },
          order: [["is_default", "DESC"], ["id", "ASC"]],
        });
        if (pickupAddr) {
          fromProvince = pickupAddr.province || fromProvince;
          fromDistrict = pickupAddr.district || fromDistrict;
          fromWard = pickupAddr.ward || fromWard;
        }
      }
    }

    const [fromResolved, toResolved] = await Promise.all([
      resolveGhnAddress({ province: fromProvince, district: fromDistrict, ward: fromWard }),
      resolveGhnAddress({ province: toProvince, district: toDistrict, ward: toWard, strict: true }),
    ]);

    if (!toResolved) {
      return {
        message: `Chưa ánh xạ được địa chỉ (${[toWard, toDistrict, toProvince].filter(Boolean).join(", ") || "trống"}), dùng phí tạm tính.`,
        fallback_fee: FALLBACK_FEE,
        data: {
          provider: "UTE_EXPRESS",
          provider_name: "UTE Express",
          shipping_fee: FALLBACK_FEE,
          expected_delivery_time: null,
          breakdown: { service_fee: FALLBACK_FEE, insurance_fee: 0, cod_fee: 0, is_fallback: true },
        },
      };
    }

    const feeParams = {
      fromDistrictId: fromResolved?.districtId || 1442,
      fromWardCode: fromResolved?.wardCode || "20101",
      toDistrictId: toResolved.districtId,
      toWardCode: toResolved.wardCode,
      weight: totalWeight,
      codAmount: Number(codAmount || 0),
      insuranceValue: totalGoodsValue,
    };

    const [feeDetail, expectedDeliveryTime] = await Promise.all([
      calculateGhnFeeDetail(feeParams),
      getGhnLeadtime(feeParams),
    ]);

    return {
      message: "Success",
      data: {
        provider: "UTE_EXPRESS",
        provider_name: "UTE Express",
        shipping_fee: Number(feeDetail.total || FALLBACK_FEE),
        expected_delivery_time: expectedDeliveryTime,
        breakdown: {
          service_fee: feeDetail.service_fee,
          insurance_fee: feeDetail.insurance_fee,
          cod_fee: feeDetail.cod_fee,
          pick_station_fee: feeDetail.pick_station_fee,
          r2s_fee: feeDetail.r2s_fee,
          coupon_value: feeDetail.coupon_value,
        },
        resolved_address: { fromResolved, toResolved },
      },
    };
  } catch (error) {
    return {
      message: error.message || "Không thể tính phí vận chuyển, áp dụng phí dự kiến.",
      fallback_fee: FALLBACK_FEE,
      data: {
        provider: "UTE_EXPRESS",
        provider_name: "UTE Express",
        shipping_fee: FALLBACK_FEE,
        expected_delivery_time: null,
        breakdown: { service_fee: FALLBACK_FEE, insurance_fee: 0, cod_fee: 0, is_fallback: true },
      },
    };
  }
};

// Unified Checkout Shipping Fee API (UTE Express sử dụng lõi GHN Sandbox)
const calculateUnifiedFeeController = async (req, res) => {
  const {
    address = {},
    fromAddress = {},
    shopId,
    items = [],
    weight,
    codAmount = 0,
    insuranceValue,
  } = req.body || {};

  const result = await calculateUnifiedShippingFee({
    address: {
      province: address.province || req.body?.toProvince || "",
      district: address.district || req.body?.toDistrict || "",
      ward: address.ward || req.body?.toWard || "",
    },
    fromAddress,
    shopId,
    items,
    weight,
    codAmount,
    insuranceValue,
  });

  return res.status(200).json(result);
};

// Master Data GHN
const getGhnProvincesController = async (_req, res) => {
  try {
    const data = await getGhnProvinces();
    return res.status(200).json({ message: "Success", data });
  } catch (error) {
    return res.status(502).json({ message: error.message || "Không thể lấy danh sách Tỉnh/Thành GHN." });
  }
};

const getGhnDistrictsController = async (req, res) => {
  try {
    const data = await getGhnDistricts(req.params.provinceId);
    return res.status(200).json({ message: "Success", data });
  } catch (error) {
    return res.status(502).json({ message: error.message || "Không thể lấy danh sách Quận/Huyện GHN." });
  }
};

const getGhnWardsController = async (req, res) => {
  try {
    const data = await getGhnWards(req.params.districtId);
    return res.status(200).json({ message: "Success", data });
  } catch (error) {
    return res.status(502).json({ message: error.message || "Không thể lấy danh sách Phường/Xã GHN." });
  }
};

// PRIORITY 2: Calculate Fee
const calculateGhnFeeController = async (req, res) => {
  try {
    const {
      orderId,
      fromDistrictId,
      fromWardCode,
      toDistrictId,
      toWardCode,
      weight,
      length,
      width,
      height,
      codAmount,
      insuranceValue,
      serviceTypeId,
    } = req.body || {};

    let feeParams = {
      fromDistrictId,
      fromWardCode,
      toDistrictId,
      toWardCode,
      weight,
      length,
      width,
      height,
      codAmount,
      insuranceValue,
      serviceTypeId,
    };

    let resolvedInfo = null;
    if (orderId) {
      const shopOrder = await assertVendorOrAdminOrderAccess(req.user, orderId);
      const payload = await buildOrderShipmentPayload(shopOrder, req.body || {});
      const [fromResolved, toResolved] = await Promise.all([
        resolveGhnAddress({
          province: payload.pickupProvince,
          district: payload.pickupDistrict,
          ward: payload.pickupWard,
        }),
        resolveGhnAddress({
          province: payload.recipientProvince,
          district: payload.recipientDistrict,
          ward: payload.recipientWard,
        }),
      ]);
      if (!fromResolved || !toResolved) {
        return res.status(400).json({
          message: "Không thể ánh xạ địa chỉ gửi/nhận sang mã Quận/Phường của GHN.",
        });
      }
      resolvedInfo = { fromResolved, toResolved };
      feeParams = {
        ...feeParams,
        fromDistrictId: fromResolved.districtId,
        fromWardCode: fromResolved.wardCode,
        toDistrictId: toResolved.districtId,
        toWardCode: toResolved.wardCode,
        weight: payload.weight,
        length: payload.length,
        width: payload.width,
        height: payload.height,
        codAmount: payload.codAmount,
        insuranceValue: payload.insuranceValue,
        serviceTypeId: payload.serviceTypeId,
      };
    }

    const [feeDetail, availableServices] = await Promise.all([
      calculateGhnFeeDetail(feeParams),
      feeParams.fromDistrictId && feeParams.toDistrictId
        ? getGhnAvailableServices({
            fromDistrictId: feeParams.fromDistrictId,
            toDistrictId: feeParams.toDistrictId,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    return res.status(200).json({
      message: "Success",
      data: {
        ...feeDetail,
        resolvedInfo,
        availableServices: Array.isArray(availableServices) ? availableServices : [],
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Không thể tính phí vận chuyển GHN cho tuyến đường này.",
    });
  }
};

// PRIORITY 3: Preview Order
const previewGhnOrderController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const payload = await buildOrderShipmentPayload(shopOrder, req.body || {});
    const preview = await previewGhnShipment(payload);
    return res.status(200).json({
      message: "Preview vận đơn GHN thành công (chưa tạo vận đơn chính thức).",
      data: preview,
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Dữ liệu đơn hàng không hợp lệ khi Preview GHN.",
    });
  }
};

// Create GHN Order explicitly from Order Detail
const createGhnOrderController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const existingShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!isSimulatedTracking(existingShipment?.tracking_number)) {
      return res.status(400).json({
        message: `Đơn hàng đã có mã vận đơn GHN: ${existingShipment.tracking_number}`,
      });
    }

    const payload = await buildOrderShipmentPayload(shopOrder, req.body || {});
    const ghnRes = await createGhnShipment(payload);
    const isCodOrder = shopOrder.parentOrder?.payment_method === "COD";
    const codAmount = isCodOrder ? Number(shopOrder.final_amount || 0) : 0;
    const now = new Date();

    let savedShipment = existingShipment;
    if (existingShipment) {
      await existingShipment.update({
        tracking_number: ghnRes.trackingNumber,
        status: UTE_STATES.AWAITING_PICKUP,
        carrier_code: "GHN",
        ghn_status: "ready_to_pick",
        status_source: UPDATE_SOURCES.INTERNAL,
        last_event_at: now,
        last_synced_at: now,
        last_sync_error: null,
        shipping_fee: ghnRes.shippingFee || Number(shopOrder.shipping_fee || 0),
        estimated_delivery_date: ghnRes.expectedDeliveryTime || null,
        cod_amount: codAmount,
        cod_reconciliation_status: isCodOrder
          ? COD_RECONCILIATION_STATUS.PENDING
          : COD_RECONCILIATION_STATUS.NOT_COD,
      });
    } else {
      savedShipment = await db.Shipment.create({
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
      });
    }

    await db.ShipmentHistory.create({
      shipment_id: savedShipment.id,
      status: UTE_STATES.AWAITING_PICKUP,
      ghn_status: "ready_to_pick",
      source: UPDATE_SOURCES.INTERNAL,
      note: `Đã tạo vận đơn UTE Express thành công (${ghnRes.trackingNumber}).`,
      description: "Đã tạo vận đơn UTE Express, chờ bưu tá đến lấy hàng.",
      event_time: now,
    }).catch(() => {});

    if (["CONFIRMED", "PREPARING"].includes(shopOrder.status)) {
      const oldStatus = shopOrder.status;
      await shopOrder.update({ status: "SHIPPING", shipping_provider: "UTE_EXPRESS" });
      await db.ShopOrderStatusHistory.create({
        shop_order_id: shopOrder.id,
        old_status: oldStatus,
        new_status: "SHIPPING",
        note: `Đã tạo vận đơn UTE Express thành công (${ghnRes.trackingNumber}).`,
        changed_by: req.user.id,
      });
    }

    return res.status(201).json({
      message: "Tạo vận đơn UTE Express thành công.",
      data: ghnRes,
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Không thể tạo vận đơn GHN.",
    });
  }
};

// PRIORITY 1: Lookup GHN Order Detail
const lookupGhnOrderController = async (req, res) => {
  try {
    const { orderCode, clientOrderCode, orderId } = req.body || {};
    if (!orderCode && !clientOrderCode) {
      return res.status(400).json({ message: "Vui lòng cung cấp mã vận đơn GHN hoặc mã đơn hàng." });
    }

    const detail = orderCode
      ? await getGhnOrderDetail(String(orderCode).trim())
      : await getGhnOrderDetailByClientCode(String(clientOrderCode).trim());

    if (!detail) {
      return res.status(404).json({ message: "Không tìm thấy vận đơn trên hệ thống GHN." });
    }

    let syncResult = null;
    if (orderId) {
      const shopOrder = await assertVendorOrAdminOrderAccess(req.user, orderId);
      const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
      syncResult = await syncShopOrderFromGhnDetail(shopOrder, detail, localShipment);
    }

    return res.status(200).json({
      message: "Tra cứu vận đơn GHN thành công.",
      data: {
        detail: formatGhnDetailSummary(detail),
        syncResult,
        last_synced_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Không thể tra cứu thông tin vận đơn GHN.",
    });
  }
};

// PRIORITY 4: Manual Sync Status
const syncGhnOrderController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment?.tracking_number) {
      return res.status(400).json({ message: "Đơn hàng này chưa có mã vận đơn GHN để đồng bộ." });
    }

    const detail = await getGhnOrderDetail(localShipment.tracking_number);
    if (!detail) {
      return res.status(404).json({ message: "Không lấy được thông tin vận đơn từ GHN." });
    }

    const syncResult = await syncShopOrderFromGhnDetail(shopOrder, detail, localShipment);
    const statusLabel = ["DELIVERED", "COMPLETED", "CANCELLED", "RETURNED"].includes(shopOrder.status)
      ? formatGhnStatusLabel(shopOrder.status === "DELIVERED" ? "delivered" : shopOrder.status === "CANCELLED" ? "cancel" : "returned")
      : formatGhnStatusLabel(detail.status);
    return res.status(200).json({
      message: `Đồng bộ trạng thái GHN thành công (${statusLabel}).`,
      data: {
        detail: formatGhnDetailSummary(detail),
        syncResult,
        last_synced_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 502).json({
      message: error.message || "Lỗi đồng bộ trạng thái từ GHN.",
    });
  }
};

// Print GHN Waybill (Official a5/gen-token)
const printGhnOrderController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (isSimulatedTracking(localShipment?.tracking_number)) {
      return res.status(400).json({ message: "Đơn hàng chưa có mã vận đơn GHN hợp lệ để in." });
    }
    const paperSize = req.body?.paperSize || "A5";
    const result = await printGhnOrderUrl([localShipment.tracking_number], paperSize);
    return res.status(200).json({ message: "Success", data: result });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Không thể tạo link in vận đơn GHN.",
    });
  }
};

// Cancel Order via GHN API
const cancelGhnOrderController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment?.tracking_number) {
      return res.status(400).json({ message: "Đơn hàng chưa có mã vận đơn UTE Express." });
    }

    const currentUte = normalizeUteState(localShipment.status);
    if (
      ["DELIVERED", "COMPLETED", "CANCELLED", "RETURNED"].includes(shopOrder.status) ||
      getUteStateMeta(currentUte).isTerminal
    ) {
      return res.status(400).json({
        message: "Đơn hàng đã giao thành công hoặc đã kết thúc, không thể hủy vận đơn.",
      });
    }

    const detail = await getGhnOrderDetail(localShipment.tracking_number).catch(() => null);
    if (detail?.status) {
      const ghnLower = String(detail.status).toLowerCase();
      if (!["ready_to_pick", "picking", "money_collect_picking", "pending_pickup"].includes(ghnLower)) {
        return res.status(400).json({
          message: `Vận đơn đang ở trạng thái "${formatGhnStatusLabel(ghnLower)}", không thể hủy.`,
        });
      }
    }

    const result = await cancelGhnOrders([localShipment.tracking_number]);
    const now = new Date();
    const oldStatus = shopOrder.status;
    await localShipment.update({
      status: UTE_STATES.CANCELLED,
      ghn_status: "cancel",
      status_source: UPDATE_SOURCES.INTERNAL,
      last_event_at: now,
      cancelled_at: now,
    });
    await db.ShipmentHistory.create({
      shipment_id: localShipment.id,
      status: UTE_STATES.CANCELLED,
      ghn_status: "cancel",
      source: UPDATE_SOURCES.INTERNAL,
      note: `Đã hủy vận đơn UTE Express (${localShipment.tracking_number}).`,
      description: "Vận đơn đã được hủy thành công trên hệ thống vận chuyển.",
      event_time: now,
    }).catch(() => {});

    if (!["CANCELLED", "DELIVERED", "COMPLETED", "RETURNED"].includes(oldStatus)) {
      await shopOrder.update({ status: "CANCELLED" });
      await db.ShopOrderStatusHistory.create({
        shop_order_id: shopOrder.id,
        old_status: oldStatus,
        new_status: "CANCELLED",
        note: `Đã hủy vận đơn UTE Express (${localShipment.tracking_number}).`,
        changed_by: req.user.id,
      });
    }

    return res.status(200).json({
      message: "Đã hủy vận đơn UTE Express thành công.",
      data: result,
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Đơn vị vận chuyển từ chối hủy vận đơn này.",
    });
  }
};

// PRIORITY 6: Delivery Again
const deliveryAgainGhnController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment?.tracking_number) {
      return res.status(400).json({ message: "Đơn hàng chưa có mã vận đơn UTE Express." });
    }

    const detail = await getGhnOrderDetail(localShipment.tracking_number);
    const currentGhnStatus = String(detail?.status || "").toLowerCase();
    const allowedStatuses = ["storing", "delivery_fail", "waiting_to_return", "return"];
    if (!allowedStatuses.includes(currentGhnStatus)) {
      return res.status(400).json({
        message: `Trạng thái hiện tại (${formatGhnStatusLabel(currentGhnStatus)}) chưa hỗ trợ yêu cầu giao lại.`,
      });
    }

    const result = await deliveryAgainGhnOrders([localShipment.tracking_number]);
    const now = new Date();
    await localShipment.update({
      status: UTE_STATES.REDELIVERY_REQUESTED,
      status_source: UPDATE_SOURCES.INTERNAL,
      last_event_at: now,
      last_synced_at: now,
      last_sync_error: null,
    });
    await db.ShipmentHistory.create({
      shipment_id: localShipment.id,
      status: UTE_STATES.REDELIVERY_REQUESTED,
      ghn_status: currentGhnStatus,
      source: UPDATE_SOURCES.INTERNAL,
      note: "Đã gửi yêu cầu giao lại tới UTE Express.",
      description: getUteStateMeta(UTE_STATES.REDELIVERY_REQUESTED).description,
      event_time: now,
    }).catch(() => {});

    return res.status(200).json({
      message: "Đã gửi yêu cầu giao lại thành công. Đang chờ đơn vị vận chuyển cập nhật trạng thái tiếp theo.",
      data: { result },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Không thể gửi yêu cầu giao lại đơn hàng.",
    });
  }
};

// PRIORITY 7: Return Order
const returnGhnController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment?.tracking_number) {
      return res.status(400).json({ message: "Đơn hàng chưa có mã vận đơn UTE Express." });
    }

    const detail = await getGhnOrderDetail(localShipment.tracking_number);
    const currentGhnStatus = String(detail?.status || "").toLowerCase();
    const allowedStatuses = ["delivery_fail", "storing", "waiting_to_return", "return"];
    if (!allowedStatuses.includes(currentGhnStatus)) {
      return res.status(400).json({
        message: `Trạng thái hiện tại (${formatGhnStatusLabel(currentGhnStatus)}) không cho phép chuyển hoàn.`,
      });
    }

    const result = await returnGhnOrders([localShipment.tracking_number]);
    const now = new Date();
    await localShipment.update({
      status: UTE_STATES.RETURNING,
      status_source: UPDATE_SOURCES.INTERNAL,
      last_event_at: now,
      last_synced_at: now,
      return_requested_at: now,
      last_sync_error: null,
    });
    await db.ShipmentHistory.create({
      shipment_id: localShipment.id,
      status: UTE_STATES.RETURNING,
      ghn_status: currentGhnStatus,
      source: UPDATE_SOURCES.INTERNAL,
      note: "Nhà bán hàng đã yêu cầu chuyển hoàn hàng về cửa hàng.",
      description: getUteStateMeta(UTE_STATES.RETURNING).description,
      event_time: now,
    }).catch(() => {});

    if (["SHIPPING", "FAILED"].includes(shopOrder.status)) {
      const oldStatus = shopOrder.status;
      await shopOrder.update({ status: "RETURN_PENDING" });
      await db.ShopOrderStatusHistory.create({
        shop_order_id: shopOrder.id,
        old_status: oldStatus,
        new_status: "RETURN_PENDING",
        note: "Đã gửi yêu cầu chuyển hoàn hàng về cửa hàng qua UTE Express.",
        changed_by: req.user.id,
      });
    }

    return res.status(200).json({
      message: "Đã gửi yêu cầu chuyển hoàn hàng về cửa hàng thành công.",
      data: { result },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Đơn vị vận chuyển từ chối yêu cầu chuyển hoàn.",
    });
  }
};

// Vendor xác nhận đã nhận lại hàng hoàn
const confirmVendorReturnController = async (req, res) => {
  try {
    const shopOrder = await assertVendorOrAdminOrderAccess(req.user, req.params.orderId);
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment) {
      return res.status(404).json({ message: "Không tìm thấy vận đơn của đơn hàng này." });
    }
    if (localShipment.vendor_return_confirmed_at) {
      return res.status(400).json({ message: "Nhà bán hàng đã xác nhận nhận lại hàng hoàn trước đó." });
    }
    const currState = normalizeUteState(localShipment.status);
    if (currState !== UTE_STATES.RETURNED && shopOrder.status !== "RETURNED") {
      return res.status(400).json({ message: "Shipper chưa hoàn tất quy trình trả hàng về shop để xác nhận nhận lại." });
    }

    const now = new Date();
    await localShipment.update({
      status: UTE_STATES.RETURNED,
      returned_at: localShipment.returned_at || now,
      vendor_return_confirmed_at: now,
      status_source: UPDATE_SOURCES.INTERNAL,
      last_event_at: now,
    });
    await db.ShipmentHistory.create({
      shipment_id: localShipment.id,
      status: UTE_STATES.RETURNED,
      source: UPDATE_SOURCES.INTERNAL,
      note: "Nhà bán hàng xác nhận đã nhận lại kiện hàng hoàn.",
      description: "Hoàn tất quy trình chuyển hoàn: nhà bán hàng đã nhận lại hàng.",
      event_time: now,
    }).catch(() => {});

    if (shopOrder.status !== "RETURNED") {
      await syncShopOrderFromShipment(shopOrder, { status: "RETURNED" });
    }

    // Đánh dấu yêu cầu trả hàng/hoàn tiền liên quan là COMPLETED và đồng bộ total_earned của ví shop
    await db.ReturnRequest.update(
      { status: "COMPLETED" },
      {
        where: {
          shop_order_id: shopOrder.id,
          status: { [db.Sequelize.Op.in]: ["PENDING", "APPROVED_BY_SHOP", "RESOLVED_BY_ADMIN"] },
        },
      }
    ).catch(() => {});

    const shopWallet = await db.ShopWallet.findOne({ where: { shop_id: shopOrder.shop_id } });
    if (shopWallet) {
      const approvedWithdrawals = Number(
        (await db.ShopPayout.sum("amount", {
          where: {
            shop_id: shopOrder.shop_id,
            status: { [db.Sequelize.Op.in]: ["COMPLETED", "APPROVED", "PENDING_APPROVAL", "PROCESSING"] },
          },
        })) || 0
      );
      const expectedTotalEarned = Math.max(0, Number(shopWallet.balance || 0) + approvedWithdrawals);
      if (Number(shopWallet.total_earned || 0) > expectedTotalEarned) {
        await shopWallet.update({ total_earned: expectedTotalEarned });
      }
    }

    return res.status(200).json({
      message: "Đã xác nhận nhận lại hàng hoàn thành công.",
      data: {
        status: UTE_STATES.RETURNED,
        vendor_return_confirmed_at: now.toISOString(),
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      message: error.message || "Không thể xác nhận nhận lại hàng hoàn.",
    });
  }
};

// Admin ghi nhận đối soát COD khi có xác nhận chuyển tiền từ GHN
const reconcileCodController = async (req, res) => {
  try {
    if (getRole(req.user) !== "admin") {
      return res.status(403).json({ message: "Chỉ Quản trị viên mới có quyền đối soát COD." });
    }
    const shopOrder = await db.ShopOrder.findByPk(req.params.orderId, {
      include: [{ model: db.ParentOrder, as: "parentOrder" }],
    });
    if (!shopOrder) return res.status(404).json({ message: "Không tìm thấy đơn hàng." });

    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment) {
      return res.status(404).json({ message: "Không tìm thấy vận đơn để đối soát COD." });
    }

    const remittedAmount = Number(req.body?.remitted_amount ?? 0);
    if (!Number.isFinite(remittedAmount) || remittedAmount < 0) {
      return res.status(400).json({ message: "Số tiền COD đối soát không hợp lệ." });
    }

    const codAmount = Number(localShipment.cod_amount || (shopOrder.parentOrder?.payment_method === "COD" ? shopOrder.final_amount : 0));
    const collectedAmount = Number(localShipment.cod_collected_amount || codAmount);
    const discrepancy = Number((collectedAmount - remittedAmount).toFixed(2));
    const pendingAmount = Math.max(0, discrepancy);
    const nextCodStatus =
      discrepancy === 0 && remittedAmount > 0
        ? COD_RECONCILIATION_STATUS.REMITTED
        : COD_RECONCILIATION_STATUS.RECONCILIATION_REQUIRED;

    const now = new Date();
    await localShipment.update({
      cod_remitted_amount: remittedAmount,
      cod_pending_amount: pendingAmount,
      cod_discrepancy_amount: discrepancy,
      cod_reconciled_at: now,
      cod_reconciliation_status: nextCodStatus,
    });
    await shopOrder.update({
      cod_status: discrepancy === 0 ? "CONFIRMED" : "MISMATCH",
    });

    return res.status(200).json({
      message: discrepancy === 0 ? "Đối soát COD khớp thành công." : "Đã ghi nhận chênh lệch COD cần kiểm tra.",
      data: {
        cod_amount: codAmount,
        cod_collected_amount: collectedAmount,
        cod_remitted_amount: remittedAmount,
        cod_pending_amount: pendingAmount,
        cod_discrepancy_amount: discrepancy,
        cod_reconciled_at: now.toISOString(),
        cod_reconciliation_status: nextCodStatus,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Lỗi khi đối soát COD." });
  }
};

// PRIORITY 5: GHN Order Status Callback Webhook (DB-backed Idempotent + Chronological Guard + Retry)
const processGhnWebhookPayload = async (payload, idempotencyKey) => {
  const orderCode = payload.OrderCode;
  const clientOrderCode = payload.ClientOrderCode;
  const eventType = payload.Type || "switch_status";
  const ghnStatus = payload.Status;
  const eventTime = payload.Time ? new Date(payload.Time) : new Date();

  let localShipment = orderCode
    ? await db.Shipment.findOne({ where: { tracking_number: orderCode } })
    : null;

  let shopOrder = localShipment
    ? await db.ShopOrder.findByPk(localShipment.shop_order_id, {
        include: [{ model: db.ParentOrder, as: "parentOrder" }],
      })
    : clientOrderCode
      ? await db.ShopOrder.findOne({
          where: { shop_order_code: clientOrderCode },
          include: [{ model: db.ParentOrder, as: "parentOrder" }],
        })
      : null;

  if (!shopOrder) {
    return { status: "IGNORED_NOT_FOUND", message: "Order not found in MeeMart, acknowledged" };
  }

  if (!localShipment && orderCode) {
    localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
  }

  if (eventType === "update_fee" && localShipment && Number(payload.TotalFee) > 0) {
    await localShipment.update({ shipping_fee: Number(payload.TotalFee) });
  }

  if (ghnStatus) {
    const syncRes = await syncShopOrderFromGhnDetail(
      shopOrder,
      {
        status: ghnStatus,
        total_fee: payload.TotalFee,
        finish_date: payload.Time || null,
        reason: payload.Reason || payload.ReasonCode || null,
        delivery_proof: payload.DeliveryProof || null,
      },
      localShipment,
      {
        source: UPDATE_SOURCES.GHN_WEBHOOK,
        eventTime,
        idempotencyKey,
        failureReason: payload.Reason || null,
        deliveryProof: payload.DeliveryProof || null,
      }
    );
    if (syncRes?.skippedReason) {
      return { status: "IGNORED_STALE", message: `Skipped (${syncRes.skippedReason})` };
    }
  }

  return { status: "PROCESSED", message: "OK" };
};

const handleGhnWebhook = async (req, res) => {
  const payload = req.body || {};
  const orderCode = payload.OrderCode;
  const clientOrderCode = payload.ClientOrderCode;
  const eventType = payload.Type || "switch_status";
  const ghnStatus = payload.Status || null;
  const eventTimeRaw = payload.Time || "";
  const idempotencyKey = `${orderCode || clientOrderCode || "unknown"}:${eventType}:${ghnStatus || "none"}:${eventTimeRaw}`;

  if (!orderCode && !clientOrderCode) {
    return res.status(200).json({ code: 200, message: "Ignored: missing OrderCode" });
  }

  if (trackWebhookIdempotency(idempotencyKey)) {
    return res.status(200).json({ code: 200, message: "Duplicate callback ignored" });
  }

  let webhookLog = null;
  try {
    const [record, created] = await db.ShipmentWebhookLog.findOrCreate({
      where: { idempotency_key: idempotencyKey },
      defaults: {
        idempotency_key: idempotencyKey,
        order_code: orderCode || null,
        client_order_code: clientOrderCode || null,
        event_type: eventType,
        ghn_status: ghnStatus,
        event_time: eventTimeRaw ? new Date(eventTimeRaw) : new Date(),
        payload,
        status: "PENDING",
      },
    });
    webhookLog = record;
    if (!created && ["PROCESSED", "DUPLICATE", "IGNORED_STALE"].includes(record.status)) {
      return res.status(200).json({ code: 200, message: "Duplicate callback ignored" });
    }
  } catch (dbErr) {
    console.warn("[GHN Webhook] Log init warning:", dbErr.message);
  }

  console.info(
    `[GHN Webhook] OrderCode=${orderCode || "N/A"} ClientOrderCode=${clientOrderCode || "N/A"} Type=${eventType} Status=${ghnStatus || "N/A"} Time=${eventTimeRaw}`
  );

  try {
    const outcome = await processGhnWebhookPayload(payload, idempotencyKey);
    if (webhookLog) {
      await webhookLog.update({
        status: outcome.status,
        processed_at: new Date(),
        error_message: null,
        next_retry_at: null,
      }).catch(() => {});
    }
    return res.status(200).json({ code: 200, message: outcome.message });
  } catch (error) {
    console.error("[GHN Webhook] Processing error:", error.message);
    if (webhookLog) {
      const nextRetry = Number(webhookLog.retry_count || 0) + 1;
      await webhookLog.update({
        status: nextRetry >= 5 ? "FAILED" : "RETRY_PENDING",
        retry_count: nextRetry,
        next_retry_at: nextRetry >= 5 ? null : new Date(Date.now() + 2 * 60 * 1000),
        error_message: String(error.message || "Webhook processing failed").slice(0, 950),
      }).catch(() => {});
    }
    return res.status(200).json({ code: 200, message: "Acknowledged with retry scheduled" });
  }
};

// Cron/Manual: Retry failed webhooks
export const retryFailedWebhooks = async () => {
  const { Op } = db.Sequelize;
  const pendingLogs = await db.ShipmentWebhookLog.findAll({
    where: {
      status: "RETRY_PENDING",
      [Op.or]: [{ next_retry_at: null }, { next_retry_at: { [Op.lte]: new Date() } }],
    },
    limit: 25,
    order: [["created_at", "ASC"]],
  });

  let retried = 0;
  let succeeded = 0;
  for (const log of pendingLogs) {
    retried += 1;
    try {
      const outcome = await processGhnWebhookPayload(log.payload || {}, log.idempotency_key);
      await log.update({
        status: outcome.status,
        processed_at: new Date(),
        error_message: null,
        next_retry_at: null,
      });
      succeeded += 1;
    } catch (err) {
      const nextRetry = Number(log.retry_count || 0) + 1;
      await log.update({
        status: nextRetry >= 5 ? "FAILED" : "RETRY_PENDING",
        retry_count: nextRetry,
        next_retry_at: nextRetry >= 5 ? null : new Date(Date.now() + 5 * 60 * 1000),
        error_message: String(err.message || "Retry failed").slice(0, 950),
      });
    }
  }
  return { retried, succeeded };
};

// Cron/Manual: Đồng bộ định kỳ các vận đơn chưa ở trạng thái kết thúc
export const syncPendingGhnShipments = async () => {
  const { Op } = db.Sequelize;
  const activeShipments = await db.Shipment.findAll({
    where: {
      tracking_number: { [Op.ne]: null },
      status: { [Op.notIn]: ["DELIVERED", "RETURNED", "CANCELLED", "LOST", "DAMAGED"] },
    },
    include: [
      {
        model: db.ShopOrder,
        as: "shopOrder",
        include: [{ model: db.ParentOrder, as: "parentOrder" }],
      },
    ],
    limit: 30,
    order: [["last_synced_at", "ASC"]],
  });

  let synced = 0;
  let failed = 0;
  for (const shipment of activeShipments) {
    if (isSimulatedTracking(shipment.tracking_number)) continue;
    try {
      const detail = await getGhnOrderDetail(shipment.tracking_number);
      if (detail?.status && shipment.shopOrder) {
        await syncShopOrderFromGhnDetail(shipment.shopOrder, detail, shipment, {
          source: UPDATE_SOURCES.GHN_SYNC,
        });
        synced += 1;
      }
    } catch (err) {
      failed += 1;
      await shipment.update({
        last_sync_error: String(err.message || "Sync failed").slice(0, 480),
        last_synced_at: new Date(),
      }).catch(() => {});
    }
  }
  return { checked: activeShipments.length, synced, failed };
};

const syncPendingShipmentsController = async (req, res) => {
  if (getRole(req.user) !== "admin") {
    return res.status(403).json({ message: "Chỉ Quản trị viên mới có quyền đồng bộ hàng loạt." });
  }
  const result = await syncPendingGhnShipments();
  return res.status(200).json({ message: "Hoàn tất đồng bộ các vận đơn đang xử lý.", data: result });
};

const retryWebhooksController = async (req, res) => {
  if (getRole(req.user) !== "admin") {
    return res.status(403).json({ message: "Chỉ Quản trị viên mới có quyền chạy lại webhook." });
  }
  const result = await retryFailedWebhooks();
  return res.status(200).json({ message: "Hoàn tất xử lý lại các webhook lỗi.", data: result });
};

// =====================================================================
// INTERNAL BRIDGE CHO UTE EXPRESS PORTAL (:5174 / :8090)
// =====================================================================
const assertPortalServiceKey = (req, res) => {
  const expectedKey = process.env.UTE_SHIPMENT_SERVICE_API_KEY || "";
  const providedKey = req.headers["x-service-api-key"] || "";
  if (expectedKey && providedKey !== expectedKey) {
    res.status(401).json({ message: "Unauthorized service key" });
    return false;
  }
  return true;
};

const formatPortalOrder = (shopOrder, localShipment) => {
  const uteState = localShipment?.status
    ? normalizeUteState(localShipment.status)
    : normalizeUteState(shopOrder.status);
  const shippingAddr = shopOrder.parentOrder?.shipping_address || "";
  const parts = String(shippingAddr).split(",").map((p) => p.trim());
  const recipientName = parts[0] || "Khách hàng";
  const addressLine = parts.slice(2).join(", ") || shippingAddr;
  const histories = (localShipment?.histories || []).map((h) => ({
    id: h.id,
    shipment_id: h.shipment_id,
    status: h.status,
    location: h.location || null,
    note: h.note || getUteStateMeta(h.status).label,
    proof_image_url: h.proof_image_url || null,
    created_at: h.event_time || h.created_at,
  }));

  const isCodOrder = shopOrder.parentOrder?.payment_method === "COD";
  const codAmount = Number(localShipment?.cod_amount || (isCodOrder ? shopOrder.final_amount : 0) || 0);
  const codCollected = Number(localShipment?.cod_collected_amount ?? shopOrder.cod_amount_collected ?? 0);
  const codRemitted = Number(localShipment?.cod_remitted_amount || 0);
  const codPending = Number(
    localShipment?.cod_pending_amount ??
      (isCodOrder && uteState === UTE_STATES.DELIVERED
        ? Math.max(0, codCollected - codRemitted)
        : isCodOrder
          ? codAmount
          : 0)
  );
  const codDiscrepancy = Number(localShipment?.cod_discrepancy_amount || 0);
  const codReconciliationStatus = isCodOrder
    ? localShipment?.cod_reconciliation_status ||
      (uteState === UTE_STATES.DELIVERED
        ? COD_RECONCILIATION_STATUS.REMITTANCE_PENDING
        : COD_RECONCILIATION_STATUS.PENDING)
    : COD_RECONCILIATION_STATUS.NOT_COD;

  const availableActions = computeAvailableActions({
    trackingNumber: localShipment?.tracking_number,
    ghnStatus: localShipment?.ghn_status,
    uteStatus: uteState,
    orderStatus: shopOrder.status,
    vendorReturnConfirmedAt: localShipment?.vendor_return_confirmed_at,
  });

  return {
    id: shopOrder.id,
    shop_order_code: shopOrder.shop_order_code,
    status: uteState,
    state_label: getUteStateMeta(uteState).label,
    order_status: shopOrder.status,
    subtotal: Number(shopOrder.subtotal || 0),
    shipping_fee: Number(localShipment?.shipping_fee ?? shopOrder.shipping_fee ?? 0),
    discount_amount: Number(shopOrder.discount_amount || 0),
    final_amount: Number(shopOrder.final_amount || 0),
    cod_status: shopOrder.cod_status || "NOT_COD",
    cod_amount_collected: codCollected,
    cod_info: {
      is_cod: isCodOrder,
      cod_amount: codAmount,
      cod_collected_amount: codCollected,
      cod_remitted_amount: codRemitted,
      cod_pending_amount: codPending,
      cod_discrepancy_amount: codDiscrepancy,
      cod_reconciled_at: localShipment?.cod_reconciled_at || null,
      cod_reconciliation_status: codReconciliationStatus,
      cod_reconciliation_label:
        COD_RECONCILIATION_LABELS[codReconciliationStatus] || COD_RECONCILIATION_LABELS.PENDING,
    },
    delivery_attempts: Number(localShipment?.delivery_attempts ?? shopOrder.delivery_attempts ?? 0),
    failure_reason: localShipment?.failure_reason || null,
    delivered_at: localShipment?.delivered_at || shopOrder.delivered_at || null,
    delivery_failed_at: localShipment?.delivery_failed_at || null,
    returned_at: localShipment?.returned_at || null,
    last_synced_at: localShipment?.last_synced_at || localShipment?.updated_at || null,
    last_sync_error: localShipment?.last_sync_error || null,
    status_source_label: SOURCE_LABELS[localShipment?.status_source] || SOURCE_LABELS.INTERNAL,
    available_actions: availableActions,
    parent_order_id: shopOrder.parent_order_id,
    created_at: shopOrder.created_at,
    updated_at: localShipment?.updated_at || shopOrder.updated_at,
    shipment: localShipment
      ? {
          id: shopOrder.id,
          shop_order_id: shopOrder.id,
          tracking_number: localShipment.tracking_number,
          trackingNumber: localShipment.tracking_number,
          status: uteState,
          ghn_status: localShipment.ghn_status,
          shipping_fee: Number(localShipment.shipping_fee || 0),
          histories,
        }
      : undefined,
    shop: shopOrder.shop
      ? {
          id: shopOrder.shop.id,
          shop_name: shopOrder.shop.shop_name,
        }
      : undefined,
    parentOrder: shopOrder.parentOrder
      ? {
          id: shopOrder.parentOrder.id,
          checkout_code: shopOrder.parentOrder.checkout_code,
          shipping_address: {
            recipient_name: recipientName,
            address_line: addressLine,
          },
          payment_method: shopOrder.parentOrder.payment_method,
          payment_status: shopOrder.parentOrder.payment_status,
          note: shopOrder.parentOrder.note,
        }
      : undefined,
    items: (shopOrder.items || []).map((it) => ({
      id: it.id,
      quantity: it.quantity,
      price: Number(it.unit_price || 0),
      variant: {
        id: it.variant_id || it.id,
        title: [it.size, it.color].filter(Boolean).join(" / ") || "Mặc định",
        product: {
          id: it.id,
          name: it.product_name,
        },
      },
    })),
  };
};

const portalListOrdersController = async (req, res) => {
  if (!assertPortalServiceKey(req, res)) return;
  try {
    const { page = 1, limit = 100, status, search } = req.query || {};
    const { Op } = db.Sequelize;
    const shipments = await db.Shipment.findAll({
      where: { tracking_number: { [Op.ne]: null } },
      include: [
        {
          model: db.ShopOrder,
          as: "shopOrder",
          required: true,
          include: [
            { model: db.ParentOrder, as: "parentOrder" },
            { model: db.Shop, as: "shop", attributes: ["id", "shop_name"] },
            { model: db.OrderItem, as: "items" },
          ],
        },
        {
          model: db.ShipmentHistory,
          as: "histories",
          separate: true,
          order: [["event_time", "DESC"], ["created_at", "DESC"], ["id", "DESC"]],
        },
      ],
      order: [["updated_at", "DESC"]],
      limit: Math.min(200, Number(limit) || 100),
    });

    let mapped = shipments.map((s) => formatPortalOrder(s.shopOrder, s));

    if (status && status !== "ALL") {
      const target = String(status).toUpperCase();
      mapped = mapped.filter((o) => {
        if (target === "OUT_FOR_DELIVERY") return o.status === "DELIVERING";
        if (target === "AWAITING_PICKUP" || target === "PENDING_ASSIGNMENT" || target === "ASSIGNED") {
          return ["AWAITING_PICKUP", "PICKING_UP", "PICKED_UP"].includes(o.status);
        }
        return o.status === target;
      });
    }

    if (search) {
      const q = String(search).trim().toLowerCase();
      mapped = mapped.filter(
        (o) =>
          String(o.shop_order_code || "").toLowerCase().includes(q) ||
          String(o.shipment?.tracking_number || "").toLowerCase().includes(q)
      );
    }

    return res.status(200).json({
      message: "Success",
      data: {
        total: mapped.length,
        totalPages: 1,
        currentPage: Number(page) || 1,
        orders: mapped,
      },
    });
  } catch (error) {
    console.error("Portal list orders error:", error);
    return res.status(500).json({ message: error.message || "Không thể tải danh sách vận đơn." });
  }
};

const portalActionOrderController = async (req, res) => {
  if (!assertPortalServiceKey(req, res)) return;
  try {
    const orderId = Number(req.params.orderId);
    const { action, proofImageUrl, note, reason } = req.body || {};
    const shopOrder = await db.ShopOrder.findByPk(orderId, {
      include: [{ model: db.ParentOrder, as: "parentOrder" }],
    });
    if (!shopOrder) return res.status(404).json({ message: "Không tìm thấy đơn hàng." });
    const localShipment = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    if (!localShipment?.tracking_number) {
      return res.status(400).json({ message: "Đơn hàng chưa có mã vận đơn." });
    }

    if (action === "sync") {
      const detail = await getGhnOrderDetail(localShipment.tracking_number);
      const syncResult = detail
        ? await syncShopOrderFromGhnDetail(shopOrder, detail, localShipment, {
            source: UPDATE_SOURCES.GHN_SYNC,
          })
        : null;
      return res.status(200).json({ message: "Đã đồng bộ từ GHN Sandbox.", data: syncResult });
    }

    if (action === "print-a5") {
      const result = await printGhnOrderUrl([localShipment.tracking_number], "A5");
      return res.status(200).json({ message: "Success", data: result });
    }

    if (action === "retry-delivery") {
      const detail = await getGhnOrderDetail(localShipment.tracking_number);
      const currentGhnStatus = String(detail?.status || "").toLowerCase();
      if (!["storing", "delivery_fail", "waiting_to_return", "return"].includes(currentGhnStatus)) {
        return res.status(400).json({
          message: `Trạng thái hiện tại (${formatGhnStatusLabel(currentGhnStatus)}) chưa đủ điều kiện yêu cầu giao lại trên GHN.`,
        });
      }
      const result = await deliveryAgainGhnOrders([localShipment.tracking_number]);
      const now = new Date();
      await localShipment.update({
        status: UTE_STATES.REDELIVERY_REQUESTED,
        status_source: UPDATE_SOURCES.INTERNAL,
        last_event_at: now,
        last_synced_at: now,
      });
      await db.ShipmentHistory.create({
        shipment_id: localShipment.id,
        status: UTE_STATES.REDELIVERY_REQUESTED,
        ghn_status: currentGhnStatus,
        source: UPDATE_SOURCES.INTERNAL,
        note: "Quản trị viên vận hành UTE Express đã gửi yêu cầu giao lại tới GHN.",
        description: getUteStateMeta(UTE_STATES.REDELIVERY_REQUESTED).description,
        event_time: now,
      }).catch(() => {});
      return res.status(200).json({ message: "Đã gửi yêu cầu giao lại thành công.", data: result });
    }

    if (action === "return-order") {
      const detail = await getGhnOrderDetail(localShipment.tracking_number);
      const currentGhnStatus = String(detail?.status || "").toLowerCase();
      if (!["delivery_fail", "storing", "waiting_to_return", "return"].includes(currentGhnStatus)) {
        return res.status(400).json({
          message: `Trạng thái hiện tại (${formatGhnStatusLabel(currentGhnStatus)}) chưa đủ điều kiện chuyển hoàn trên GHN.`,
        });
      }
      const result = await returnGhnOrders([localShipment.tracking_number]);
      const now = new Date();
      await localShipment.update({
        status: UTE_STATES.RETURNING,
        status_source: UPDATE_SOURCES.INTERNAL,
        last_event_at: now,
        last_synced_at: now,
        return_requested_at: now,
      });
      await db.ShipmentHistory.create({
        shipment_id: localShipment.id,
        status: UTE_STATES.RETURNING,
        ghn_status: currentGhnStatus,
        source: UPDATE_SOURCES.INTERNAL,
        note: "Quản trị viên vận hành UTE Express đã yêu cầu chuyển hoàn trên GHN.",
        description: getUteStateMeta(UTE_STATES.RETURNING).description,
        event_time: now,
      }).catch(() => {});
      if (["SHIPPING", "FAILED"].includes(shopOrder.status)) {
        const oldStatus = shopOrder.status;
        await shopOrder.update({ status: "RETURN_PENDING" });
        await db.ShopOrderStatusHistory.create({
          shop_order_id: shopOrder.id,
          old_status: oldStatus,
          new_status: "RETURN_PENDING",
          note: "Đã gửi yêu cầu chuyển hoàn hàng qua UTE Express.",
          changed_by: shopOrder.parentOrder?.user_id || 1,
        });
      }
      return res.status(200).json({ message: "Đã gửi yêu cầu chuyển hoàn thành công.", data: result });
    }

    if (action === "cancel-order") {
      const currentUte = normalizeUteState(localShipment.status);
      if (["DELIVERED", "COMPLETED", "CANCELLED", "RETURNED"].includes(shopOrder.status) || getUteStateMeta(currentUte).isTerminal) {
        return res.status(400).json({ message: "Vận đơn đã kết thúc, không thể hủy." });
      }
      const detail = await getGhnOrderDetail(localShipment.tracking_number).catch(() => null);
      const ghnLower = String(detail?.status || "").toLowerCase();
      if (ghnLower && !["ready_to_pick", "picking", "money_collect_picking", "pending_pickup"].includes(ghnLower)) {
        return res.status(400).json({
          message: `Vận đơn đang ở trạng thái "${formatGhnStatusLabel(ghnLower)}", không thể hủy.`,
        });
      }
      const result = await cancelGhnOrders([localShipment.tracking_number]);
      const now = new Date();
      const oldStatus = shopOrder.status;
      await localShipment.update({
        status: UTE_STATES.CANCELLED,
        ghn_status: "cancel",
        status_source: UPDATE_SOURCES.INTERNAL,
        last_event_at: now,
        cancelled_at: now,
      });
      await db.ShipmentHistory.create({
        shipment_id: localShipment.id,
        status: UTE_STATES.CANCELLED,
        ghn_status: "cancel",
        source: UPDATE_SOURCES.INTERNAL,
        note: `Đã hủy vận đơn (${localShipment.tracking_number}).`,
        description: getUteStateMeta(UTE_STATES.CANCELLED).description,
        event_time: now,
      }).catch(() => {});
      if (!["CANCELLED", "DELIVERED", "COMPLETED", "RETURNED"].includes(oldStatus)) {
        await shopOrder.update({ status: "CANCELLED" });
        await db.ShopOrderStatusHistory.create({
          shop_order_id: shopOrder.id,
          old_status: oldStatus,
          new_status: "CANCELLED",
          note: `Đã hủy vận đơn UTE Express (${localShipment.tracking_number}).`,
          changed_by: shopOrder.parentOrder?.user_id || 1,
        });
      }
      return res.status(200).json({ message: "Đã hủy vận đơn thành công.", data: result });
    }

    if (action === "reconcile-cod") {
      const remittedAmount = Number(req.body?.remitted_amount ?? 0);
      if (!Number.isFinite(remittedAmount) || remittedAmount < 0) {
        return res.status(400).json({ message: "Số tiền COD đối soát không hợp lệ." });
      }
      const isCodOrder = shopOrder.parentOrder?.payment_method === "COD";
      const codAmount = Number(localShipment.cod_amount || (isCodOrder ? shopOrder.final_amount : 0));
      const collectedAmount = Number(localShipment.cod_collected_amount || codAmount);
      const discrepancy = Number((collectedAmount - remittedAmount).toFixed(2));
      const pendingAmount = Math.max(0, discrepancy);
      const nextCodStatus =
        discrepancy === 0 && remittedAmount > 0
          ? COD_RECONCILIATION_STATUS.REMITTED
          : COD_RECONCILIATION_STATUS.RECONCILIATION_REQUIRED;
      const now = new Date();
      await localShipment.update({
        cod_remitted_amount: remittedAmount,
        cod_pending_amount: pendingAmount,
        cod_discrepancy_amount: discrepancy,
        cod_reconciled_at: now,
        cod_reconciliation_status: nextCodStatus,
      });
      await shopOrder.update({ cod_status: discrepancy === 0 ? "CONFIRMED" : "MISMATCH" });
      return res.status(200).json({
        message: discrepancy === 0 ? "Đối soát COD khớp thành công." : "Đã ghi nhận chênh lệch COD cần kiểm tra.",
        data: { cod_reconciliation_status: nextCodStatus, cod_discrepancy_amount: discrepancy },
      });
    }

    const isReturnOrder =
      ["RETURN_PENDING", "RETURNED"].includes(String(shopOrder.status || "").toUpperCase()) ||
      ["RETURNING", "RETURNED"].includes(normalizeUteState(localShipment.status));

    const actionToGhnStatus = isReturnOrder
      ? {
          accept: "picking",
          pickup: "picked",
          start: "returning",
          "out-for-delivery": "returning",
          complete: "returned",
          fail: "delivery_fail",
        }
      : {
          accept: "picking",
          pickup: "picked",
          start: "storing",
          "out-for-delivery": "delivering",
          complete: "delivered",
          fail: "delivery_fail",
        };

    const targetGhnStatus = actionToGhnStatus[action];
    if (!targetGhnStatus) {
      return res.status(400).json({ message: `Hành động không hợp lệ: ${action}` });
    }

    const nowIso = new Date().toISOString();
    const idempotencyKey = `portal:${localShipment.tracking_number}:${targetGhnStatus}:${nowIso}`;
    const outcome = await processGhnWebhookPayload(
      {
        OrderCode: localShipment.tracking_number,
        ClientOrderCode: shopOrder.shop_order_code,
        Type: "switch_status",
        Status: targetGhnStatus,
        Time: nowIso,
        Reason: reason || note || null,
        DeliveryProof: proofImageUrl ? { proof_image_url: proofImageUrl, note: note || null } : null,
      },
      idempotencyKey
    );

    if (outcome.status === "IGNORED_STALE") {
      return res.status(400).json({ message: "Không thể chuyển sang trạng thái này do thứ tự trạng thái không hợp lệ." });
    }

    const refreshed = await db.Shipment.findOne({ where: { shop_order_id: shopOrder.id } });
    return res.status(200).json({
      message: "Đã cập nhật trạng thái vận đơn UTE Express.",
      data: {
        id: shopOrder.id,
        tracking_number: localShipment.tracking_number,
        status: refreshed?.status || targetGhnStatus,
      },
    });
  } catch (error) {
    console.error("Portal action error:", error);
    return res.status(500).json({ message: error.message || "Không thể cập nhật vận đơn." });
  }
};

const portalOverviewController = async (req, res) => {
  if (!assertPortalServiceKey(req, res)) return;
  try {
    const adminService = (await import("../admin/admin.service.js")).default;
    const stats = await adminService.getShippingPartnersStats();
    return res.status(200).json({ message: "Success", data: stats });
  } catch (error) {
    console.error("Portal overview error:", error);
    return res.status(500).json({ message: error.message || "Không thể tải tổng quan vận chuyển." });
  }
};

const portalGlobalActionController = async (req, res) => {
  if (!assertPortalServiceKey(req, res)) return;
  try {
    const { action } = req.body || {};
    if (action === "sync-pending") {
      const data = await syncPendingGhnShipments();
      return res.status(200).json({ message: "Hoàn tất đồng bộ các vận đơn đang xử lý.", data });
    }
    if (action === "retry-webhooks") {
      const data = await retryFailedWebhooks();
      return res.status(200).json({ message: "Hoàn tất chạy lại các webhook lỗi.", data });
    }
    return res.status(400).json({ message: `Hành động không hợp lệ: ${action}` });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Không thể thực hiện tác vụ." });
  }
};

export default {
  getShipmentByOrder,
  handleShipmentWebhook,
  syncShopOrderFromShipment,
  calculateUnifiedFeeController,
  getGhnProvincesController,
  getGhnDistrictsController,
  getGhnWardsController,
  calculateGhnFeeController,
  previewGhnOrderController,
  createGhnOrderController,
  lookupGhnOrderController,
  syncGhnOrderController,
  printGhnOrderController,
  cancelGhnOrderController,
  deliveryAgainGhnController,
  returnGhnController,
  confirmVendorReturnController,
  reconcileCodController,
  syncPendingShipmentsController,
  retryWebhooksController,
  portalOverviewController,
  portalListOrdersController,
  portalActionOrderController,
  portalGlobalActionController,
  handleGhnWebhook,
};
