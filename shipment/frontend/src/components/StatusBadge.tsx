import React from "react";

const SHIPMENT_EVENT_LABELS: Record<string, string> = {
  WAITING_FOR_PACKING: "Chờ chuẩn bị hàng",
  AWAITING_PICKUP: "Chờ lấy hàng",
  PICKING_UP: "Đang lấy hàng",
  PICKUP_FAILED: "Lấy hàng thất bại",
  PENDING_ASSIGNMENT: "Chờ phân công shipper",
  CHUA_PHAN_CONG: "Chờ phân công shipper",
  ASSIGNED: "Đã phân công shipper",
  DA_PHAN_CONG: "Đã phân công shipper",
  ACCEPTED: "Shipper đã nhận đơn",
  PENDING_PICKUP: "Chờ lấy hàng",
  CHO_LAY_HANG: "Chờ lấy hàng",
  PICKED_UP: "Đã lấy hàng",
  IN_TRANSIT: "Đang trung chuyển",
  DELIVERING: "Đang giao hàng",
  OUT_FOR_DELIVERY: "Đang giao hàng",
  SHIPPING: "Đang giao hàng",
  DANG_GIAO: "Đang giao hàng",
  DELIVERED: "Giao hàng thành công",
  THANH_CONG: "Giao hàng thành công",
  FAILED: "Giao hàng thất bại",
  DELIVERY_FAILED: "Giao hàng thất bại",
  REDELIVERY_REQUESTED: "Đã yêu cầu giao lại",
  THAT_BAI: "Giao hàng thất bại",
  RETURNING: "Đang chuyển hoàn",
  RETURN_PENDING: "Đang chuyển hoàn",
  CHO_HOAN: "Đang chuyển hoàn",
  RETURNED: "Đã hoàn hàng về người gửi",
  DA_HOAN: "Đã hoàn hàng về người gửi",
  CANCELLED: "Đã hủy vận đơn",
  LOST: "Hàng thất lạc",
  DAMAGED: "Hàng hư hỏng",
  EXCEPTION: "Trạng thái ngoại lệ",
};

export const getShipmentEventLabel = (status?: string): string => {
  const norm = (status || "").toUpperCase();
  return SHIPMENT_EVENT_LABELS[norm] || (status || "").replace(/_/g, " ");
};

interface StatusBadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className = "" }) => {
  const norm = (status || "").toUpperCase();

  switch (norm) {
    case "PENDING_ASSIGNMENT":
    case "CHUA_PHAN_CONG":
      return (
        <span className={`status-pill status-pill--unassigned ${className}`}>
          <span className="status-pill__dot" />
          <span>Chờ phân công</span>
        </span>
      );
    case "ASSIGNED":
    case "DA_PHAN_CONG":
      return (
        <span className={`status-pill status-pill--assigned ${className}`}>
          <span className="status-pill__dot" />
          <span>Đã phân công</span>
        </span>
      );
    case "AWAITING_PICKUP":
    case "PICKING_UP":
    case "PENDING_PICKUP":
    case "ACCEPTED":
    case "CHO_LAY_HANG":
      return (
        <span className={`status-pill status-pill--pickup ${className}`}>
          <span className="status-pill__dot" />
          <span>{norm === "PICKING_UP" ? "Đang lấy hàng" : norm === "ACCEPTED" ? "Đã nhận đơn" : "Chờ lấy hàng"}</span>
        </span>
      );
    case "PICKED_UP":
      return (
        <span className={`status-pill status-pill--pickup ${className}`}>
          <span className="status-pill__dot" />
          <span>Đã lấy hàng</span>
        </span>
      );
    case "SHIPPING":
    case "IN_TRANSIT":
    case "DELIVERING":
    case "OUT_FOR_DELIVERY":
    case "REDELIVERY_REQUESTED":
    case "DANG_GIAO":
      return (
        <span className={`status-pill status-pill--transit ${className}`}>
          <span className="status-pill__dot" />
          <span>{norm === "IN_TRANSIT" ? "Đang trung chuyển" : norm === "REDELIVERY_REQUESTED" ? "Chờ giao lại" : "Đang giao"}</span>
        </span>
      );
    case "DELIVERED":
    case "THANH_CONG":
      return (
        <span className={`status-pill status-pill--delivered ${className}`}>
          <span className="status-pill__dot" />
          <span>Thành công</span>
        </span>
      );
    case "FAILED":
    case "DELIVERY_FAILED":
    case "THAT_BAI":
      return (
        <span className={`status-pill status-pill--failed ${className}`}>
          <span className="status-pill__dot" />
          <span>Giao thất bại</span>
        </span>
      );
    case "RETURNING":
    case "RETURN_PENDING":
    case "CHO_HOAN":
      return (
        <span className={`status-pill status-pill--return ${className}`}>
          <span className="status-pill__dot" />
          <span>Đang chuyển hoàn</span>
        </span>
      );
    case "RETURNED":
    case "DA_HOAN":
      return (
        <span className={`status-pill status-pill--neutral ${className}`}>
          <span className="status-pill__dot" />
          <span>Đã hoàn trả</span>
        </span>
      );
    default:
      return (
        <span className={`status-pill status-pill--neutral ${className}`}>
          <span className="status-pill__dot" />
          <span>{status || "Chưa cập nhật"}</span>
        </span>
      );
  }
};

export default StatusBadge;
