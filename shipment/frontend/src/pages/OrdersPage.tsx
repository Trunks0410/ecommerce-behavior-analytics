import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import shipperApi, { ShopOrder } from "../api/shipperApi";
import StatusBadge from "../components/StatusBadge";
import ProofModal from "../components/ProofModal";
import FailModal from "../components/FailModal";
import WaybillDetailModal from "../components/WaybillDetailModal";

const isReturnOrder = (order: ShopOrder) => {
  const st = String(order.status || "").toUpperCase();
  const shipSt = String(order.shipment?.status || "").toUpperCase();
  const ordSt = String(order.order_status || "").toUpperCase();
  const hasPriorDelivered = (order.shipment?.histories || []).some(
    (h) => String(h?.status || "").toUpperCase() === "DELIVERED"
  );
  return (
    st.includes("RETURN") ||
    shipSt.includes("RETURN") ||
    ["RETURN_PENDING", "RETURNED"].includes(ordSt) ||
    hasPriorDelivered
  );
};

const getAdvanceAction = (order: ShopOrder) => {
  if (isReturnOrder(order) && order.status === "PICKED_UP") {
    return { label: "Chuyển hoàn", targetTab: "RETURNING", run: shipperApi.startShipment };
  }
  return ACTIONS[order.status];
};

const ACTIONS: Record<string, { label: string; targetTab: string; run: (id: number) => Promise<unknown> }> = {
  AWAITING_PICKUP: { label: "Bắt đầu lấy hàng", targetTab: "AWAITING_PICKUP", run: shipperApi.acceptShipment },
  ASSIGNED: { label: "Nhận đơn", targetTab: "AWAITING_PICKUP", run: shipperApi.acceptShipment },
  PICKING_UP: { label: "Xác nhận lấy hàng", targetTab: "AWAITING_PICKUP", run: shipperApi.pickupShipment },
  ACCEPTED: { label: "Xác nhận lấy hàng", targetTab: "AWAITING_PICKUP", run: shipperApi.pickupShipment },
  PICKED_UP: { label: "Trung chuyển", targetTab: "IN_TRANSIT", run: shipperApi.startShipment },
  IN_TRANSIT: { label: "Bắt đầu giao hàng", targetTab: "DELIVERING", run: shipperApi.markOutForDelivery },
  REDELIVERY_REQUESTED: { label: "Bắt đầu giao lại", targetTab: "DELIVERING", run: shipperApi.markOutForDelivery },
};

const STATUS_TABS = [
  { label: "Tất cả", value: "ALL" },
  { label: "Chờ lấy hàng", value: "AWAITING_PICKUP" },
  { label: "Đang trung chuyển", value: "IN_TRANSIT" },
  { label: "Đang giao", value: "DELIVERING" },
  { label: "Thành công", value: "DELIVERED" },
  { label: "Giao thất bại", value: "DELIVERY_FAILED" },
  { label: "Đang chuyển hoàn", value: "RETURNING" },
  { label: "Đã hoàn", value: "RETURNED" },
  { label: "Đã hủy", value: "CANCELLED" },
];

export const OrdersPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyShipmentId, setBusyShipmentId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedWaybill, setSelectedWaybill] = useState<ShopOrder | null>(null);
  const [selectedProofOrder, setSelectedProofOrder] = useState<ShopOrder | null>(null);
  const [selectedFailOrder, setSelectedFailOrder] = useState<ShopOrder | null>(null);
  const statusFilter = searchParams.get("status") || "ALL";

  const loadOrders = async (targetStatus?: string, silent = false) => {
    const activeStatus = targetStatus ?? statusFilter;
    try {
      if (!silent) setLoading(true);
      setError(null);
      const result = await shipperApi.getOrders({
        limit: 100,
        status: activeStatus === "ALL" ? undefined : activeStatus,
      });
      setOrders(result.orders);
    } catch (loadError) {
      console.error("Failed to load assigned shipments", loadError);
      setError("Không thể tải vận đơn từ UTE Express. Vui lòng kiểm tra kết nối và thử lại.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders(statusFilter, orders.length > 0);
  }, [statusFilter]);

  const handleTabChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === "ALL") next.delete("status");
    else next.set("status", value);
    setSearchParams(next);
  };

  const handleAdvance = async (order: ShopOrder) => {
    const shipmentId = order.shipment?.id;
    const action = getAdvanceAction(order);
    if (!shipmentId || !action) return;
    try {
      setBusyShipmentId(shipmentId);
      await action.run(shipmentId);
      if (statusFilter !== action.targetTab) {
        handleTabChange(action.targetTab);
      } else {
        await loadOrders(action.targetTab, true);
      }
    } catch (actionError: any) {
      alert(actionError.response?.data?.message || "Không thể cập nhật vận đơn.");
    } finally {
      setBusyShipmentId(null);
    }
  };

  const filtered = useMemo(() => {
    const query = searchTerm.trim().toLocaleLowerCase();
    if (!query) return orders;
    return orders.filter((order) => {
      const address = order.parentOrder?.shipping_address;
      const recipient = typeof address === "object" && address ? address.recipient_name : "";
      return [
        order.shipment?.tracking_number,
        order.shop_order_code,
        recipient,
        order.parentOrder?.shipping_address && typeof address !== "object" ? address : "",
      ].some((value) => String(value || "").toLocaleLowerCase().includes(query));
    });
  }, [orders, searchTerm]);

  return (
    <div className="orders-page-shell">
      <div className="page-head-card">
        <div>
          <span className="page-eyebrow">QUẢN LÝ VẬN HÀNH · UTE EXPRESS</span>
          <h1 className="page-title">Danh Sách Đơn Giao Hàng</h1>
          <p className="page-desc">Các vận đơn trên hệ thống UTE Express.</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={() => void loadOrders(statusFilter, false)} disabled={loading}>
          <span>↻ Làm mới dữ liệu</span>
        </button>
      </div>

      {error && <div className="notice notice--error" role="alert">{error}</div>}

      <div className="portal-panel filter-panel">
        <div className="filter-panel__top">
          <div className="filter-tab-bar">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                className={`tab-pill${statusFilter === tab.value ? " is-active" : ""}`}
                onClick={() => handleTabChange(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="filter-search-box">
            <input
              type="text"
              className="table-search-input"
              placeholder="Tìm mã vận đơn, mã đơn, khách hàng..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
            {searchTerm && (
              <button type="button" className="btn-clear-search" onClick={() => setSearchTerm("")}>✕</button>
            )}
          </div>
        </div>
      </div>

      <div className="portal-panel waybills-list-panel">
        <div className="table-responsive">
          <table className="orders-data-table">
            <thead>
              <tr>
                <th scope="col">Mã vận đơn</th>
                <th scope="col">Mã đơn sàn</th>
                <th scope="col">Khách hàng &amp; Địa chỉ</th>
                <th scope="col">Thu hộ (COD)</th>
                <th scope="col">Trạng thái</th>
                <th scope="col">Thời gian</th>
                <th scope="col" className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="table-empty-cell">Đang tải vận đơn...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={7} className="table-empty-cell">
                  {error ? "Không thể tải dữ liệu." : "Chưa có vận đơn phù hợp."}
                </td></tr>
              ) : filtered.map((order) => {
                const address = order.parentOrder?.shipping_address;
                const recipient = typeof address === "object" && address ? address.recipient_name : "Khách hàng";
                const addressLine = typeof address === "object" && address ? address.address_line : String(address || "");
                const returnFlow = isReturnOrder(order);
                const action = getAdvanceAction(order);
                const isInProgress = returnFlow
                  ? ["RETURNING", "IN_TRANSIT", "DELIVERING", "OUT_FOR_DELIVERY"].includes(order.status)
                  : order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERING";
                return (
                  <tr key={order.id} className="table-data-row" onClick={() => setSelectedWaybill(order)}>
                    <td className="cell-tracking text-mono">{order.shipment?.tracking_number}</td>
                    <td className="cell-code text-mono">{order.shop_order_code}</td>
                    <td className="cell-customer">
                      <strong className="customer-name">{recipient}</strong>
                      <span className="customer-address">{addressLine}</span>
                    </td>
                    <td className="cell-cod text-mono">
                      {order.parentOrder?.payment_method === "COD"
                        ? `${Number(order.final_amount).toLocaleString("vi-VN")} ₫`
                        : "0 ₫ (Đã thanh toán)"}
                    </td>
                    <td className="cell-status"><StatusBadge status={order.status} /></td>
                    <td className="cell-date text-mono">
                      {new Date(order.updated_at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="cell-actions text-right" onClick={(event) => event.stopPropagation()}>
                      <div className="inline-action-group">
                        <button type="button" className="btn-table-action" onClick={() => setSelectedWaybill(order)}>Chi tiết</button>
                        {action && (
                          <button
                            type="button"
                            className="btn-table-action is-primary"
                            disabled={busyShipmentId === order.shipment?.id}
                            onClick={() => void handleAdvance(order)}
                          >
                            {action.label}
                          </button>
                        )}
                        {isInProgress && (
                          <>
                            <button type="button" className="btn-table-action is-success" onClick={() => setSelectedProofOrder(order)}>
                              {returnFlow ? "Hoàn hàng xong" : "Giao xong"}
                            </button>
                            <button type="button" className="btn-table-action is-danger" onClick={() => setSelectedFailOrder(order)}>Báo thất bại</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel-footer-row">
          <span className="table-count-text text-mono">Tổng cộng: <strong>{filtered.length}</strong> vận đơn</span>
        </div>
      </div>

      {selectedWaybill && (
        <WaybillDetailModal
          order={selectedWaybill}
          onClose={() => setSelectedWaybill(null)}
          onStartDelivery={(order) => void handleAdvance(order)}
          onMarkSuccess={(order) => setSelectedProofOrder(order)}
          onMarkFail={(order) => setSelectedFailOrder(order)}
        />
      )}
      {selectedProofOrder && (
        <ProofModal
          order={selectedProofOrder}
          onClose={() => setSelectedProofOrder(null)}
          onSuccess={() => {
            const target = isReturnOrder(selectedProofOrder) ? "RETURNED" : "DELIVERED";
            if (statusFilter !== target) handleTabChange(target);
            else void loadOrders(target, true);
          }}
        />
      )}
      {selectedFailOrder && (
        <FailModal
          order={selectedFailOrder}
          onClose={() => setSelectedFailOrder(null)}
          onSuccess={() => {
            if (statusFilter !== "DELIVERY_FAILED") handleTabChange("DELIVERY_FAILED");
            else void loadOrders("DELIVERY_FAILED", true);
          }}
        />
      )}
    </div>
  );
};

export default OrdersPage;
