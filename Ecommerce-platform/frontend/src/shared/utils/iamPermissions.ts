import type { User } from "@/app/stores/slices/authSlice";

export const EXTERNAL_ROLES = new Set(["user", "customer", "vendor", "shipper"]);
export const NON_STAFF_ROLES = new Set(["admin", "user", "customer", "vendor", "shipper"]);

export const isStaffRoleName = (roleName?: string | null): boolean => {
  const normalized = String(roleName || "").toLowerCase();
  return Boolean(normalized) && !NON_STAFF_ROLES.has(normalized);
};

export type TabPermissionRule = string[] | "ANY_ADMIN_ACTION" | "ROOT_ADMIN_ONLY";

/**
 * Từ điển ánh xạ giữa Tab trên Admin Dashboard và các IAM Action tương ứng.
 * Hỗ trợ wildcard AWS IAM: '*', 'service:*' (vd: 'product:*' tự động khớp 'product:read'), hoặc exact action.
 */
export const ADMIN_TAB_PERMISSIONS: Record<string, TabPermissionRule> = {
  users: ["user:read"],
  iam: "ROOT_ADMIN_ONLY",
  vendors: ["shop:read"],
  products: ["product:read", "product:approve", "product:reject"],
  shipping_partners: ["system:settings:read"],
  disputes: ["dispute:read", "return:read"],
  shop_wallets: ["finance:disburse"],
  finance: ["finance:report:read"],
  reconciliation: ["finance:reconciliation:read"],
  withdrawal_logs: ["finance:logs:read"],
  marketing: ["voucher:read", "campaign:read", "marketing:*"],
  blogs: ["blog:read", "blog:manage", "system:settings:update"],
  website_content: ["system:settings:update"],
  settings: ["system:settings:read", "system:settings:update"],
};

export const getRoleName = (user?: User | null): string => {
  if (!user?.role) return "";
  if (typeof user.role === "string") return user.role.toLowerCase();
  return (user.role.role_name || "").toLowerCase();
};

export const isRootAdminUser = (user?: User | null): boolean => {
  return getRoleName(user) === "admin";
};

export const isInternalAdminUser = (user?: User | null): boolean => {
  const roleName = getRoleName(user);
  return Boolean(roleName) && !EXTERNAL_ROLES.has(roleName);
};

export const evaluatePermissionAction = (
  permissions: string[] | undefined,
  requiredAction: string
): boolean => {
  if (!permissions || permissions.length === 0) return false;
  if (permissions.includes("*") || permissions.includes(requiredAction)) {
    return true;
  }
  if (requiredAction.includes(":")) {
    const [service] = requiredAction.split(":");
    if (permissions.includes(`${service}:*`)) return true;
  }
  return false;
};

export const hasAnyAdminPermission = (
  user: User | null | undefined,
  requiredActions: TabPermissionRule
): boolean => {
  if (!user) return false;
  if (isRootAdminUser(user)) return true;

  if (requiredActions === "ROOT_ADMIN_ONLY") return false;

  const perms = user.permissions || [];
  if (requiredActions === "ANY_ADMIN_ACTION") {
    return perms.length > 0;
  }

  return requiredActions.some((act) => evaluatePermissionAction(perms, act));
};
