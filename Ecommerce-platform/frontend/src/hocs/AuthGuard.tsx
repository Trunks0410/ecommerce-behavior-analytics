import { type PropsWithChildren } from "react";
import useAuth from "@/hooks/useAuth";
import { Navigate } from "react-router-dom";
import { isInternalAdminUser } from "@/shared/utils/iamPermissions";

export type AuthGuardProps = PropsWithChildren & {
  allowedRoles?: string[];
  allowInternalStaff?: boolean;
  redirectTo?: string;
};

const AuthGuard = ({ children, allowedRoles, allowInternalStaff = false, redirectTo = "/" }: AuthGuardProps) => {
  const { isAuthenticated, user, loading } = useAuth();
  const urlParams = new URLSearchParams(window.location.search);
  const hasTokenInUrl = !!urlParams.get("token");

  // Chỉ chặn render bằng màn hình loading khi chưa có phiên đăng nhập (lần tải đầu) hoặc đang nhận token từ URL
  if (hasTokenInUrl || (loading && (!isAuthenticated || !user))) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf9f6]">
        <div className="flex flex-col items-center gap-4">
          <span className="inline-block w-8 h-8 border-[3px] border-black border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-bold uppercase tracking-widest text-gray-500">
            Đang đồng bộ phiên đăng nhập...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  if (allowInternalStaff && user) {
    if (!isInternalAdminUser(user)) {
      return <Navigate to={redirectTo} replace />;
    }
  } else if (allowedRoles && user) {
    const userRoleName = typeof user.role === "object" && user.role !== null
      ? user.role.role_name
      : user.role;

    if (!userRoleName || !allowedRoles.map(r => r.toLowerCase()).includes(userRoleName.toLowerCase())) {
      return <Navigate to={redirectTo} replace />;
    }
  }

  return <div>{children}</div>;
};

export default AuthGuard;
