import { type PropsWithChildren } from "react";
import useAuth from "@/hooks/useAuth";
import { Navigate } from "react-router-dom";

export type GuestGuardProps = PropsWithChildren & {};
const GuestGuard = ({ children }: GuestGuardProps) => {
  const { isAuthenticated, user } = useAuth();
  const roleName =
    typeof user?.role === "string"
      ? user.role.toLowerCase()
      : user?.role?.role_name?.toLowerCase();

  // Admin không tự động đăng nhập ở storefront nên vẫn được phép mở trang /auth/login và /auth/register
  if (isAuthenticated && roleName !== "admin") {
    return <Navigate to="/" replace />;
  }

  return <div>{children}</div>;
};
export default GuestGuard;
