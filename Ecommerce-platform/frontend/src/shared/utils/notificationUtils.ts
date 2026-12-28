import type { Notification } from "@/services/notificationService";
import { isAdminPortal, getStorefrontUrl } from "@/shared/config/env";

export type NotificationCategory = "order" | "return" | "social" | "shop" | "system";

const POPUP_ONLY_TYPES = new Set([
  "SYSTEM",
  "ANNOUNCEMENT",
  "POLICY_UPDATE",
  "PROMOTION_INFO",
]);

export const getNotificationCategory = (type: string): NotificationCategory => {
  if (type === "NEW_ORDER" || type === "ORDER_UPDATE") return "order";
  if (type === "RETURN_REQUEST") return "return";
  if (type === "NEW_MESSAGE" || type === "NEW_COMMENT") return "social";
  if (type === "SHOP_STATUS" || type === "PRODUCT_STATUS" || type === "PAYOUT_STATUS") {
    return "shop";
  }
  return "system";
};

export const getNotificationCategoryLabel = (category: NotificationCategory): string => {
  switch (category) {
    case "order":
      return "Đơn hàng & Giao nhận";
    case "return":
      return "Hoàn / Trả hàng";
    case "social":
      return "Tin nhắn & Đánh giá";
    case "shop":
      return "Gian hàng & Sản phẩm";
    case "system":
      return "Hệ thống & Khác";
  }
};

export const resolveNotificationTarget = (
  notif: Pick<Notification, "type" | "action_url">,
  userRole?: string | { id: number; role_name: string } | null,
  pathname = ""
): string | null => {
  if (POPUP_ONLY_TYPES.has(notif.type)) {
    return null;
  }
  const adminPortalMode = isAdminPortal();

  if (notif.action_url && notif.action_url.startsWith("/")) {
    if (adminPortalMode) {
      if (/^\/admin(?=[/?#]|$)/.test(notif.action_url)) {
        const normalized = notif.action_url.replace(/^\/admin/, "");
        return normalized.startsWith("/") ? normalized : `/${normalized}`;
      }
      // Các đường dẫn mua sắm cá nhân (vd: /orders/:id) nằm ở cổng storefront
      if (/^\/(orders|products|shop|shops|cart|checkout|user\/vouchers|vendor)(\/|\?|$)/.test(notif.action_url)) {
        return `${getStorefrontUrl()}${notif.action_url}`;
      }
    }
    return notif.action_url;
  }

  const normalizedRole =
    typeof userRole === "string"
      ? userRole.toLowerCase()
      : userRole?.role_name?.toLowerCase();

  const inVendorPortal = !adminPortalMode && (pathname.startsWith("/vendor") || normalizedRole === "vendor");
  const inAdminPortal = adminPortalMode || pathname.startsWith("/admin") || normalizedRole === "admin";
  const adminBase = adminPortalMode ? "/" : "/admin";

  switch (notif.type) {
    case "NEW_ORDER":
    case "ORDER_UPDATE":
      if (inVendorPortal) return "/vendor?tab=orders";
      if (inAdminPortal) return `${adminBase}?tab=reconciliation`;
      return "/orders";
    case "RETURN_REQUEST":
      if (inVendorPortal) return "/vendor?tab=returns";
      if (inAdminPortal) return `${adminBase}?tab=disputes`;
      return "/orders";
    case "PRODUCT_STATUS":
      if (inVendorPortal) return "/vendor?tab=products";
      if (inAdminPortal) return `${adminBase}?tab=products`;
      return null;
    case "SHOP_STATUS":
      if (inVendorPortal) return "/vendor?tab=overview";
      if (inAdminPortal) return `${adminBase}?tab=vendors`;
      return null;
    case "PAYOUT_STATUS":
      if (inVendorPortal) return "/vendor?tab=finance";
      if (inAdminPortal) return `${adminBase}?tab=withdrawal_logs`;
      return null;
    case "NEW_COMMENT":
      if (inVendorPortal) return "/vendor?tab=interactions";
      return null;
    case "NEW_MESSAGE":
      if (inVendorPortal) return "/vendor?tab=chats";
      return null;
    default:
      return null;
  }
};

const NOTIFICATION_STATUS_MAP: Record<string, string> = {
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
  APPROVED: "Đã duyệt",
  REJECTED: "Đã từ chối",
};

export const formatNotificationText = (text?: string | null): string => {
  if (!text) return "";
  return text.replace(
    /\b(RETURN_PENDING|IN_TRANSIT|PICKED_UP|COMPLETED|DELIVERING|DELIVERED|PREPARING|CONFIRMED|CANCELLED|RETURNED|SHIPPING|APPROVED|REJECTED|PENDING|FAILED)\b/g,
    (match) => NOTIFICATION_STATUS_MAP[match] || match
  );
};

