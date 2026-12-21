import React, { useState, useEffect } from "react";
import {
  Truck,
  X,
  RefreshCw,
  Search,
  Printer,
  Calculator,
  Eye,
  RotateCcw,
  CornerDownLeft,
  XCircle,
  Package,
  MapPin,
  Copy,
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
  Send,
} from "lucide-react";
import { shipmentService, type Shipment, type GhnDetailSummary } from "@/services/shipmentService";

interface ShipmentDetailModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  order: any | null;
  shipmentData: Shipment | null;
  role?: "vendor" | "admin";
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onPrintFallback?: (order: any) => void;
}

const STATUS_LABELS: Record<string, string> = {
  WAITING_FOR_PACKING: "Chờ chuẩn bị hàng",
  AWAITING_PICKUP: "Chờ lấy hàng",
  PICKING_UP: "Đang lấy hàng",
  PICKUP_FAILED: "Lấy hàng thất bại",
  PICKED_UP: "Đã lấy hàng",
  IN_TRANSIT: "Đang trung chuyển",
  DELIVERING: "Đang giao hàng",
  DELIVERY_FAILED: "Giao hàng thất bại",
  REDELIVERY_REQUESTED: "Đã yêu cầu giao lại",
  RETURNING: "Đang chuyển hoàn",
  RETURNED: "Đã hoàn hàng về người gửi",
  DELIVERED: "Giao hàng thành công",
  CANCELLED: "Đã hủy vận đơn",
  LOST: "Hàng thất lạc",
  DAMAGED: "Hàng hư hỏng",
  EXCEPTION: "Trạng thái ngoại lệ cần xử lý",
  ready_to_pick: "Chờ lấy hàng",
  picking: "Đang đến lấy hàng",
  cancel: "Đã hủy vận đơn",
  money_collect_picking: "Đang thu tiền người gửi",
  picked: "Đã lấy hàng",
  storing: "Đang lưu kho UTE Express",
  transporting: "Đang luân chuyển",
  sorting: "Đang phân loại",
  delivering: "Đang giao hàng",
  money_collect_delivering: "Đang giao & thu hộ COD",
  delivered: "Giao hàng thành công",
  delivery_fail: "Giao hàng thất bại",
  waiting_to_return: "Chờ hoàn hàng",
  return: "Đang xử lý hoàn",
  return_transporting: "Đang vận chuyển hoàn",
  return_sorting: "Đang phân loại hoàn",
  returning: "Đang trả hàng về shop",
  returned: "Đã hoàn hàng về người gửi",
  damage: "Hàng hư hỏng",
  lost: "Hàng thất lạc",
  PENDING_PICKUP: "Chờ lấy hàng",
  OUT_FOR_DELIVERY: "Đang giao hàng",
  ORDER_PLACED: "Đơn hàng đã được tạo",
  CONFIRMED: "Đã xác nhận",
  PREPARING: "Đang chuẩn bị hàng",
  READY_FOR_PICKUP: "Sẵn sàng bàn giao",
  SHIPPING: "Đang giao vận",
  COMPLETED: "Hoàn tất",
  FAILED: "Giao hàng thất bại",
  RETURN_PENDING: "Đang chuyển hoàn",
};

const COD_STATUS_LABELS: Record<string, string> = {
  NOT_COD: "Không thu hộ (Đã thanh toán)",
  HELD_BY_SHIPPER: "Shipper đang giữ tiền COD",
  COLLECTED: "Đã thu hộ COD",
  SUBMITTED: "Đã nộp tiền COD",
  CONFIRMED: "Đã đối soát COD",
  MISMATCH: "Chênh lệch COD",
};

const getStatusLabel = (status?: string | null) => {
  if (!status) return "Chưa cập nhật";
  return STATUS_LABELS[status] || STATUS_LABELS[status.toLowerCase()] || status;
};

const fmtCurrency = (v?: number | null) =>
  `${new Intl.NumberFormat("vi-VN").format(Math.round(Number(v || 0)))}₫`;

export const ShipmentDetailModal: React.FC<ShipmentDetailModalProps> = ({
  isOpen,
  loading,
  error,
  order,
  shipmentData,
  role = "vendor",
  onClose,
  onRefresh,
  onPrintFallback,
}) => {
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  const [weight, setWeight] = useState(500);
  const [length, setLength] = useState(20);
  const [width, setWidth] = useState(15);
  const [height, setHeight] = useState(10);
  const [feeResult, setFeeResult] = useState<any>(null);
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [lookupDetail, setLookupDetail] = useState<GhnDetailSummary | null>(null);

  // Reset state cục bộ mỗi khi mở modal hoặc chuyển sang đơn hàng khác (tránh rò rỉ thông báo/lỗi từ đơn trước)
  useEffect(() => {
    setFeedback(null);
    setFeeResult(null);
    setPreviewResult(null);
    setLookupDetail(null);
    setActionLoading(null);
  }, [order?.id, isOpen]);

  if (!isOpen || !order) return null;

  // Hợp nhất thương hiệu UTE Express (sử dụng lõi API GHN Express Sandbox)
  const trackingNumber = shipmentData?.tracking_number || order.shipment?.tracking_number || null;
  const ghnDetail: GhnDetailSummary | null = lookupDetail || shipmentData?.ghn_detail || null;
  const codInfo = shipmentData?.cod_info;
  const rawPaymentMethod = String(
    order.parentOrder?.payment_method || order.payment_method || "COD",
  ).toUpperCase();
  const rawPaymentStatus = String(
    order.parentOrder?.payment_status || order.payment_status || "UNPAID",
  ).toUpperCase();
  const isCodOrder = rawPaymentMethod === "COD";
  const codAmount = isCodOrder
    ? (codInfo?.cod_amount ?? shipmentData?.cod_amount ?? Number(order.final_amount || 0))
    : 0;
  const codStatus = shipmentData?.cod_status || order.cod_status || (isCodOrder ? "PENDING" : "NOT_COD");
  const getCodStatusDisplay = () => {
    if (!isCodOrder) {
      if (rawPaymentStatus === "PAID") return "Không thu hộ COD (Đã thanh toán)";
      if (rawPaymentStatus === "REFUNDED") return "Không thu hộ COD (Đã hoàn tiền)";
      return "Không thu hộ COD (Chưa thanh toán)";
    }
    if (!codStatus || codStatus === "NOT_COD" || codStatus === "PENDING") {
      return "Thu hộ COD (Chưa thu tiền)";
    }
    return COD_STATUS_LABELS[codStatus] || codStatus;
  };

  const availableActions: string[] = Array.isArray(shipmentData?.available_actions)
    ? shipmentData!.available_actions
    : [];
  const timeline = shipmentData?.timeline || shipmentData?.histories || [];

  const canCreateGhn =
    role === "vendor" &&
    !trackingNumber &&
    ["PREPARING", "READY_FOR_PICKUP"].includes(order.status);

  const handleConfirmVendorReturn = () => {
    if (!window.confirm("Xác nhận bạn đã nhận lại kiện hàng hoàn từ UTE Express?")) return;
    void runAction("confirm-return", async () => {
      const res = await shipmentService.confirmVendorReturn(order.id);
      await onRefresh();
      setFeedback({ type: "success", text: res.message || "Đã xác nhận nhận lại hàng hoàn." });
    });
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setFeedback(null);
    setActionLoading(key);
    try {
      await fn();
    } catch (err: any) {
      setFeedback({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Thao tác vận chuyển thất bại.",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleCalculateFee = () =>
    runAction("fee", async () => {
      const res = await shipmentService.calculateGhnFee({
        orderId: order.id,
        weight,
        length,
        width,
        height,
      });
      setFeeResult(res);
      setFeedback({ type: "success", text: `Phí vận chuyển dự kiến GHN: ${fmtCurrency(res?.total)}` });
    });

  const handlePreviewOrder = () =>
    runAction("preview", async () => {
      const res = await shipmentService.previewGhnOrder(order.id, {
        weight,
        length,
        width,
        height,
      });
      setPreviewResult(res.data);
      setFeedback({
        type: "success",
        text: "Thông tin vận đơn GHN hợp lệ (chưa tạo mã vận đơn chính thức).",
      });
    });

  const handleCreateGhnOrder = () => {
    if (!window.confirm(`Xác nhận tạo vận đơn GHN chính thức cho đơn #${order.shop_order_code}?`)) return;
    void runAction("create", async () => {
      const res = await shipmentService.createGhnOrder(order.id, { weight, length, width, height });
      setFeedback({
        type: "success",
        text: `Đã tạo vận đơn GHN thành công: ${res?.data?.trackingNumber}`,
      });
      await onRefresh();
    });
  };

  const handleLookupGhn = () =>
    runAction("lookup", async () => {
      const res = await shipmentService.lookupGhnOrder({
        orderCode: trackingNumber || undefined,
        clientOrderCode: !trackingNumber ? order.shop_order_code : undefined,
        orderId: order.id,
      });
      setLookupDetail(res?.data?.detail || null);
      setFeedback({ type: "success", text: "Đã tra cứu thông tin chi tiết từ GHN." });
      await onRefresh();
    });

  const handleSyncGhn = () =>
    runAction("sync", async () => {
      const res = await shipmentService.syncGhnOrder(order.id);
      if (res?.data?.detail) setLookupDetail(res.data.detail);
      setFeedback({
        type: "success",
        text: res?.message || "Đã đồng bộ trạng thái từ GHN.",
      });
      await onRefresh();
    });

  const handlePrintGhnA5 = () =>
    runAction("print", async () => {
      if (!trackingNumber || trackingNumber.startsWith("GHN-SIM-")) {
        onPrintFallback?.(order);
        return;
      }
      const res = await shipmentService.printGhnOrder(order.id, "A5");
      window.open(res.printUrl, "_blank", "noopener,noreferrer");
      setFeedback({ type: "info", text: "Đã mở trang in vận đơn chính thức của GHN (khổ A5)." });
    });

  const handleCancelGhn = () => {
    if (!window.confirm(`Xác nhận HỦY vận đơn GHN ${trackingNumber}? Thao tác này không thể hoàn tác.`)) {
      return;
    }
    void runAction("cancel", async () => {
      const res = await shipmentService.cancelGhnOrder(order.id);
      setFeedback({ type: "success", text: res?.message || "Đã hủy vận đơn GHN." });
      await onRefresh();
    });
  };

  const handleDeliveryAgain = () => {
    if (!window.confirm(`Xác nhận yêu cầu GHN giao lại đơn hàng ${trackingNumber}?`)) return;
    void runAction("delivery-again", async () => {
      const res = await shipmentService.deliveryAgainGhnOrder(order.id);
      if (res?.data?.detail) setLookupDetail(res.data.detail);
      setFeedback({ type: "success", text: res?.message || "Đã gửi yêu cầu giao lại cho GHN." });
      await onRefresh();
    });
  };

  const handleReturnOrder = () => {
    if (!window.confirm(`Xác nhận yêu cầu GHN chuyển hoàn đơn hàng ${trackingNumber} về cửa hàng?`)) return;
    void runAction("return", async () => {
      const res = await shipmentService.returnGhnOrder(order.id);
      if (res?.data?.detail) setLookupDetail(res.data.detail);
      setFeedback({ type: "success", text: res?.message || "Đã gửi yêu cầu chuyển hoàn cho GHN." });
      await onRefresh();
    });
  };

  const copyText = (val: string) => {
    void navigator.clipboard.writeText(val);
    setFeedback({ type: "info", text: `Đã sao chép: ${val}` });
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-white shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-base md:text-lg font-bold text-[#1E293B]">
                Chi tiết vận chuyển · #{order.shop_order_code}
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide bg-[#F97316] text-white">
                UTE Express
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Trạng thái đơn sàn:{" "}
              <strong className="text-[#F97316]">{getStatusLabel(shipmentData?.order_status || order.status)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-[#1E293B] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-6 py-5 space-y-5 text-xs">
          {feedback && (
            <div
              className={`p-3 rounded-xl border flex items-center gap-2 font-medium ${
                feedback.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : feedback.type === "error"
                    ? "bg-rose-50 border-rose-200 text-rose-700"
                    : "bg-orange-50 border-orange-200 text-[#F97316]"
              }`}
            >
              {feedback.type === "error" ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
              <span>{feedback.text}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 size={26} className="animate-spin text-[#F97316]" />
              <span>Đang đồng bộ dữ liệu vận chuyển...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
              {error}
            </div>
          ) : (
            <>
              {/* A. Thông tin vận chuyển */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-orange-50 border border-orange-200 text-[#F97316]">
                      <Truck size={18} />
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Mã vận đơn UTE Express
                      </div>
                      <div className="flex items-center gap-2 font-mono font-bold text-sm text-[#1E293B]">
                        <span>{trackingNumber || "Chưa tạo vận đơn"}</span>
                        {trackingNumber && (
                          <button
                            type="button"
                            onClick={() => copyText(trackingNumber)}
                            className="text-slate-400 hover:text-[#F97316] cursor-pointer"
                            title="Sao chép mã vận đơn"
                          >
                            <Copy size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <span className="px-3 py-1 rounded-full bg-[#1E293B] text-white font-semibold text-xs">
                    UTE Express:{" "}
                    {shipmentData?.state_meta?.label ||
                      getStatusLabel(
                        ["DELIVERED", "COMPLETED", "CANCELLED", "RETURNED"].includes(order.status)
                          ? (shipmentData?.status || order.status)
                          : (shipmentData?.status || ghnDetail?.status || order.status)
                      )}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200">
                  <div>
                    <div className="text-slate-500">Phí vận chuyển</div>
                    <div className="font-bold text-[#1E293B] mt-0.5">
                      {fmtCurrency(ghnDetail?.fee?.total_fee || shipmentData?.shipping_fee || order.shipping_fee)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Tiền thu hộ (COD)</div>
                    <div className="font-bold text-[#1E293B] mt-0.5">{fmtCurrency(codAmount)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Trạng thái COD</div>
                    <div className="font-semibold text-[#1E293B] mt-0.5">
                      {getCodStatusDisplay()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Đồng bộ gần nhất</div>
                    <div className="font-semibold text-[#1E293B] mt-0.5">
                      {shipmentData?.last_synced_at
                        ? new Date(shipmentData.last_synced_at).toLocaleTimeString("vi-VN")
                        : "Vừa đồng bộ"}
                    </div>
                  </div>
                </div>

                {/* Thông tin giao thất bại / số lần giao / lỗi đồng bộ / COD đối soát */}
                {shipmentData?.failure_reason && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-0.5">
                    <div className="font-bold">Lý do giao hàng thất bại (Lần {shipmentData.delivery_attempts || 1})</div>
                    <div>{shipmentData.failure_reason}</div>
                  </div>
                )}

                {shipmentData?.last_sync_error && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800">
                    Cảnh báo đồng bộ gần nhất: {shipmentData.last_sync_error}
                  </div>
                )}

                {codInfo && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 bg-white rounded-xl p-3">
                    <div>
                      <div className="text-slate-500">COD cần thu</div>
                      <div className="font-bold text-[#1E293B] mt-0.5">{fmtCurrency(codInfo.cod_amount)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">COD đã thu</div>
                      <div className="font-bold text-emerald-700 mt-0.5">{fmtCurrency(codInfo.cod_collected_amount)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">COD đã chuyển</div>
                      <div className="font-bold text-[#1E293B] mt-0.5">{fmtCurrency(codInfo.cod_remitted_amount)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Đối soát COD</div>
                      <div className="font-semibold text-[#F97316] mt-0.5">{codInfo.cod_reconciliation_label}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* B. Thao tác vận chuyển UTE Express */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="font-bold text-sm text-[#1E293B]">
                  Thao tác vận chuyển UTE Express
                </div>

                {false ? (
                  <div />
                ) : (
                  /* GHN EXPRESS SANDBOX ACTIONS */
                  <>
                    {!trackingNumber && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Khối lượng (g)</label>
                          <input
                            type="number"
                            min={100}
                            value={weight}
                            onChange={(e) => setWeight(Number(e.target.value) || 500)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#1E293B] font-semibold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Dài (cm)</label>
                          <input
                            type="number"
                            min={1}
                            value={length}
                            onChange={(e) => setLength(Number(e.target.value) || 20)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#1E293B] font-semibold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Rộng (cm)</label>
                          <input
                            type="number"
                            min={1}
                            value={width}
                            onChange={(e) => setWidth(Number(e.target.value) || 15)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#1E293B] font-semibold"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-500 block mb-1">Cao (cm)</label>
                          <input
                            type="number"
                            min={1}
                            value={height}
                            onChange={(e) => setHeight(Number(e.target.value) || 10)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#1E293B] font-semibold"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {!trackingNumber && (
                        <>
                          <button
                            type="button"
                            onClick={handleCalculateFee}
                            disabled={!!actionLoading}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#1E293B] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {actionLoading === "fee" ? <Loader2 size={13} className="animate-spin" /> : <Calculator size={13} />}
                            <span>Tính phí dự kiến</span>
                          </button>

                          <button
                            type="button"
                            onClick={handlePreviewOrder}
                            disabled={!!actionLoading}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#1E293B] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {actionLoading === "preview" ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
                            <span>Xem trước vận đơn</span>
                          </button>

                          {canCreateGhn && (
                            <button
                              type="button"
                              onClick={handleCreateGhnOrder}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "create" ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                              <span>Tạo vận đơn & Bàn giao</span>
                            </button>
                          )}
                        </>
                      )}

                      {trackingNumber && (
                        <>
                          <button
                            type="button"
                            onClick={handleLookupGhn}
                            disabled={!!actionLoading}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#1E293B] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {actionLoading === "lookup" ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                            <span>Tra cứu vận đơn</span>
                          </button>

                          {availableActions.includes("SYNC") && (
                            <button
                              type="button"
                              onClick={handleSyncGhn}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "sync" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                              <span>Đồng bộ trạng thái</span>
                            </button>
                          )}

                          {availableActions.includes("PRINT_A5") && (
                            <button
                              type="button"
                              onClick={handlePrintGhnA5}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#1E293B] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "print" ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
                              <span>In phiếu giao (A5)</span>
                            </button>
                          )}

                          {availableActions.includes("CONFIRM_RETURN") && role === "vendor" && (
                            <button
                              type="button"
                              onClick={handleConfirmVendorReturn}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "confirm-return" ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                              <span>Xác nhận nhận hàng hoàn</span>
                            </button>
                          )}

                          {availableActions.includes("RETRY_DELIVERY") && (
                            <button
                              type="button"
                              onClick={handleDeliveryAgain}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "delivery-again" ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                              <span>Yêu cầu giao lại</span>
                            </button>
                          )}

                          {availableActions.includes("RETURN") && (
                            <button
                              type="button"
                              onClick={handleReturnOrder}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "return" ? <Loader2 size={13} className="animate-spin" /> : <CornerDownLeft size={13} />}
                              <span>Chuyển hoàn</span>
                            </button>
                          )}

                          {availableActions.includes("CANCEL") && (
                            <button
                              type="button"
                              onClick={handleCancelGhn}
                              disabled={!!actionLoading}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {actionLoading === "cancel" ? <Loader2 size={13} className="animate-spin" /> : <XCircle size={13} />}
                              <span>Hủy vận đơn</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    {feeResult && (
                      <div className="p-3.5 rounded-xl bg-orange-50/60 border border-orange-200 space-y-1.5">
                        <div className="font-bold text-[#1E293B]">Kết quả tính phí GHN</div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div>Cước chính: <strong>{fmtCurrency(feeResult.service_fee)}</strong></div>
                          <div>Phí bảo hiểm: <strong>{fmtCurrency(feeResult.insurance_fee)}</strong></div>
                          <div>Phí COD: <strong>{fmtCurrency(feeResult.cod_fee)}</strong></div>
                          <div>Tổng phí: <strong className="text-[#F97316]">{fmtCurrency(feeResult.total)}</strong></div>
                        </div>
                      </div>
                    )}

                    {previewResult && (
                      <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                        <div className="font-bold text-emerald-800">Kết quả xem trước vận đơn GHN (Hợp lệ)</div>
                        <div className="flex flex-wrap gap-4 text-[11px] text-emerald-900">
                          <span>Phí dự kiến: <strong>{fmtCurrency(previewResult.totalFee)}</strong></span>
                          <span>
                            Giao dự kiến:{" "}
                            <strong>
                              {previewResult.expectedDeliveryTime
                                ? new Date(previewResult.expectedDeliveryTime).toLocaleString("vi-VN")
                                : "Theo tuyến GHN"}
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* D. Thông tin kiện hàng UTE Express */}
              {ghnDetail && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="font-bold text-sm text-[#1E293B] flex items-center gap-2">
                    <Package size={15} className="text-[#F97316]" />
                    Chi tiết kiện hàng &amp; Địa chỉ
                  </div>

                  {(() => {
                    const ordSt = String(shipmentData?.order_status || order.status || "").toUpperCase();
                    const shipSt = String(shipmentData?.shipment_status || "").toUpperCase();
                    const isReturnLeg =
                      ["RETURN_PENDING", "RETURNED", "RETURNING"].includes(ordSt) ||
                      shipSt.includes("RETURN");
                    const fromInfo = isReturnLeg ? ghnDetail.receiver : ghnDetail.sender;
                    const toInfo = isReturnLeg ? ghnDetail.sender : ghnDetail.receiver;
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                          <div className="font-semibold text-slate-500 uppercase text-[11px] flex items-center gap-1">
                            <MapPin size={11} /> Người gửi
                          </div>
                          <div className="font-bold text-[#1E293B]">
                            {fromInfo?.name} · {fromInfo?.phone}
                          </div>
                          <div className="text-slate-600">{fromInfo?.address}</div>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                          <div className="font-semibold text-slate-500 uppercase text-[11px] flex items-center gap-1">
                            <MapPin size={11} /> Người nhận
                          </div>
                          <div className="font-bold text-[#1E293B]">
                            {toInfo?.name} · {toInfo?.phone}
                          </div>
                          <div className="text-slate-600">{toInfo?.address}</div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-[11px]">
                    <div>
                      <span className="text-slate-500">Khối lượng: </span>
                      <strong className="text-[#1E293B]">{ghnDetail.package?.weight || 0}g</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Kích thước: </span>
                      <strong className="text-[#1E293B]">
                        {ghnDetail.package?.length || 0}×{ghnDetail.package?.width || 0}×{ghnDetail.package?.height || 0} cm
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Tạo trên GHN: </span>
                      <strong className="text-[#1E293B]">
                        {ghnDetail.created_date ? new Date(ghnDetail.created_date).toLocaleString("vi-VN") : "—"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Cập nhật GHN: </span>
                      <strong className="text-[#1E293B]">
                        {ghnDetail.updated_date ? new Date(ghnDetail.updated_date).toLocaleString("vi-VN") : "—"}
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {/* C. Hành trình vận chuyển */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="font-bold text-sm text-[#1E293B] flex items-center gap-2">
                  <Clock size={15} className="text-[#F97316]" />
                  Hành trình vận chuyển
                </div>

                {timeline.length === 0 ? (
                  <p className="text-slate-500">Chưa có sự kiện vận chuyển nào được ghi nhận.</p>
                ) : (
                  <div className="space-y-3 border-l-2 border-slate-200 pl-4 ml-2">
                    {timeline.map((ev: any, idx: number) => (
                      <div key={ev.id || idx} className="relative">
                        <span
                          className={`absolute -left-[22px] top-1 w-3 h-3 rounded-full border-2 border-white ${
                            idx === 0 ? "bg-[#F97316]" : "bg-slate-400"
                          }`}
                        />
                        <div className="font-bold text-[#1E293B]">
                          {ev.title || getStatusLabel(ev.status)}
                          {ev.location ? ` · ${ev.location}` : ""}
                        </div>
                        {ev.note && ev.note !== ev.title && (
                          <div className="text-slate-600 mt-0.5">{ev.note}</div>
                        )}
                        {ev.created_at && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(ev.created_at).toLocaleString("vi-VN")}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ShipmentDetailModal;
