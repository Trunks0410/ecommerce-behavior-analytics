export const getOrderStatusLabel = (
  status: string | undefined,
  language: "vi" | "en" = "vi",
): string => {
  if (!status) return "";
  if (language === "en") {
    const labels: Record<string, string> = {
      PENDING: "Pending confirmation",
      CONFIRMED: "Confirmed",
      PREPARING: "Preparing",
      READY_FOR_PICKUP: "Ready for pickup",
      SHIPPING: "Out for delivery",
      DELIVERING: "Out for delivery",
      DELIVERED: "Delivered",
      COMPLETED: "Completed",
      CANCEL_REQUESTED: "Cancellation requested",
      CANCELLED: "Cancelled",
      FAILED: "Delivery failed",
      RETURN_PENDING: "Returning",
      RETURNED: "Returned",
    };
    return labels[status] || status;
  }
  const labels: Record<string, string> = {
    PENDING: "Chờ xác nhận",
    CONFIRMED: "Đã xác nhận",
    'PREPARING': 'Đang chuẩn bị',
    'READY_FOR_PICKUP': 'Sẵn sàng giao',
    'SHIPPING': 'Đang đi giao',
    'DELIVERING': 'Đang đi giao',
    DELIVERED: "Giao thành công",
    COMPLETED: "Hoàn thành",
    CANCEL_REQUESTED: "Yêu cầu hủy",
    CANCELLED: "Đã hủy",
    FAILED: "Giao thất bại",
    RETURN_PENDING: "Đang chuyển hoàn",
    RETURNED: "Đã hoàn hàng",
  };
  return labels[status] || status;
};

export const getShipmentStatusLabel = (
  status: string | undefined,
  language: "vi" | "en" = "vi",
): string => {
  if (!status) return '';
  if (language === "en") {
    const labels: Record<string, string> = {
      ORDER_PLACED: "Order placed",
      PENDING: "Pending confirmation",
      CONFIRMED: "Seller confirmed order",
      PREPARING: "Seller preparing package",
      READY_FOR_PICKUP: "Ready for carrier handover",
      SHIPPING: "Handed over to UTE Express",
      COMPLETED: "Order completed",
      CANCEL_REQUESTED: "Cancellation requested",
      PENDING_ASSIGNMENT: "Awaiting courier assignment",
      ASSIGNED: "Courier assigned",
      ACCEPTED: "Courier accepted",
      PENDING_PICKUP: "Awaiting pickup",
      PICKED_UP: "Picked up",
      IN_TRANSIT: "In transit",
      OUT_FOR_DELIVERY: "Out for delivery",
      DELIVERED: "Delivered",
      DELIVERY_FAILED: "Delivery failed",
      FAILED: "Delivery failed",
      RETURN_PENDING: "Awaiting return",
      RETURNED: "Returned",
      CANCELLED: "Cancelled",
    };
    return labels[status] || status;
  }
  const labels: Record<string, string> = {
    ORDER_PLACED: "Đặt hàng thành công",
    PENDING: "Chờ xác nhận",
    CONFIRMED: "Nhà bán hàng đã xác nhận đơn",
    PREPARING: "Nhà bán hàng đang chuẩn bị hàng",
    READY_FOR_PICKUP: "Sẵn sàng bàn giao vận chuyển",
    SHIPPING: "Đã bàn giao cho UTE Express",
    COMPLETED: "Đơn hàng hoàn tất",
    CANCEL_REQUESTED: "Yêu cầu hủy đơn",
    'PENDING_ASSIGNMENT': 'Chờ phân công shipper',
    'ASSIGNED': 'Đã phân công shipper',
    'ACCEPTED': 'Shipper đã nhận đơn',
    'PENDING_PICKUP': 'Chờ shipper nhận',
    'PICKED_UP': 'Đã lấy hàng',
    'IN_TRANSIT': 'Đang luân chuyển',
    'OUT_FOR_DELIVERY': 'Đang đi giao',
    'DELIVERED': 'Giao thành công',
    'DELIVERY_FAILED': 'Giao thất bại',
    'FAILED': 'Giao thất bại',
    'RETURN_PENDING': 'Chờ chuyển hoàn',
    'RETURNED': 'Đã chuyển hoàn',
    'CANCELLED': 'Đã hủy',
  };
  return labels[status] || status;
};

export const getShopStatusLabel = (status: string | undefined): string => {
  if (!status) return "";
  const labels: Record<string, string> = {
    PENDING: "Chờ duyệt",
    APPROVED: "Đã duyệt",
    REJECTED: "Từ chối",
    BANNED: "Đã khóa",
  };
  return labels[status] || status;
};

export const getReconciliationStatusLabel = (
  status: string | undefined,
): string => {
  if (!status) return "";
  const labels: Record<string, string> = {
    PENDING: "Chờ xác nhận",
    APPROVED: "Đã hoàn tất",
    REJECTED: "Thiếu tiền / Đã khóa",
  };
  return labels[status] || status;
};
