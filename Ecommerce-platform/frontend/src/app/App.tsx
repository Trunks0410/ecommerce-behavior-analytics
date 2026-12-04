import { useEffect, useState } from "react";
import { useLocation, useRoutes } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { getRoutes } from "./routes";
import { initAuthThunk, logout, setToken, setUser } from "@/app/stores/slices/authSlice";
import { authService } from "@/services/authService";
import type { AppDispatch, RootState } from "@/app/stores/store";
import toast, { Toaster } from "react-hot-toast";

let pendingSsoExchange: Promise<any> | null = null;
let pendingSsoCodeValue: string | null = null;

// Override window.alert globally to replace native browser popups with beautiful toasts
if (typeof window !== "undefined") {
  window.alert = (message: any) => {
    const msgStr = String(message);
    const lower = msgStr.toLowerCase();
    const isSuccess = lower.includes("thành công") || lower.includes("success");
    const isError = lower.includes("lỗi") || lower.includes("thất bại") || lower.includes("error") || lower.includes("không hợp lệ") || lower.includes("bị khóa");

    if (isSuccess) {
      toast.success(msgStr, {
        duration: 4000,
        style: {
          border: "1px solid #bbf7d0",
          padding: "12px 16px",
          color: "#166534",
          background: "#f0fdf4",
          fontWeight: "600",
          borderRadius: "12px",
          boxShadow: "0 4px 12px -2px rgba(0, 0, 0, 0.08)",
          fontSize: "13px",
        },
      });
    } else if (isError) {
      toast.error(msgStr, {
        duration: 4000,
        style: {
          border: "1px solid #fecdd3",
          padding: "12px 16px",
          color: "#9f1239",
          background: "#fff1f2",
          fontWeight: "600",
          borderRadius: "12px",
          boxShadow: "0 4px 12px -2px rgba(0, 0, 0, 0.08)",
          fontSize: "13px",
        },
      });
    } else {
      toast(msgStr, {
        duration: 4000,
        icon: "ℹ️",
        style: {
          border: "1px solid #e2e8f0",
          padding: "12px 16px",
          color: "#1e293b",
          background: "#ffffff",
          fontWeight: "600",
          borderRadius: "12px",
          boxShadow: "0 4px 12px -2px rgba(0, 0, 0, 0.08)",
          fontSize: "13px",
        },
      });
    }
  };
}

function App() {
  const dispatch = useDispatch<AppDispatch>();
  const { initialized, accessToken, user } = useSelector(
    (state: RootState) => state.auth,
  );

  let roleName = "GUEST";
  if (user) {
    roleName = typeof user.role === "string"
      ? user.role.toUpperCase()
      : user.role?.role_name?.toUpperCase() || "GUEST";
  }

  const { pathname } = useLocation();
  const routing = useRoutes(getRoutes(roleName));

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname]);
  const [ssoExchanging, setSsoExchanging] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).has("sso_code");
  });

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const ssoCode = urlParams.get("sso_code");
    const legacyToken = urlParams.get("token");

    // Xóa ngay lập tức mọi tham số nhạy cảm khỏi thanh địa chỉ trước khi thực hiện bất kỳ request nào
    if (ssoCode || legacyToken) {
      urlParams.delete("sso_code");
      urlParams.delete("token");
      const remaining = urlParams.toString();
      const cleanUrl = window.location.pathname + (remaining ? `?${remaining}` : "");
      window.history.replaceState({}, document.title, cleanUrl);
    }

    if (ssoCode) {
      setSsoExchanging(true);
      if (pendingSsoCodeValue !== ssoCode || !pendingSsoExchange) {
        pendingSsoCodeValue = ssoCode;
        pendingSsoExchange = authService.exchangeSsoCode(ssoCode);
      }
      pendingSsoExchange
        .then((res) => {
          const exchangedToken = res.data?.data?.accessToken;
          const exchangedUser = res.data?.data?.user;
          if (exchangedToken) {
            dispatch(setToken({ accessToken: exchangedToken }));
            if (exchangedUser) {
              dispatch(setUser(exchangedUser));
            }
            return dispatch(initAuthThunk());
          }
        })
        .catch(() => {
          // Mã hết hạn hoặc đã dùng -> giữ trạng thái hiện có
        })
        .finally(() => {
          setSsoExchanging(false);
        });
      return;
    }

    if (accessToken && !user) {
      dispatch(initAuthThunk());
    }
  }, [dispatch, accessToken, user]);

  // Đồng bộ trạng thái đăng xuất giữa các tab cùng origin (vd: tab /admin và tab /)
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "persist:auth") {
        if (!e.newValue) {
          dispatch(logout());
          return;
        }
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed?.isAuthenticated === "false") {
            dispatch(logout());
          }
        } catch {
          // Bỏ qua nếu dữ liệu storage không hợp lệ
        }
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, [dispatch]);

  // Đang verify token hoặc đang đổi mã SSO → hiện loading để AuthGuard không redirect sớm về /admin/login
  if (!initialized || ssoExchanging) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#faf9f6]">
        <div className="flex flex-col items-center gap-4">
          <span className="inline-block w-8 h-8 border-[3px] border-black border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-bold uppercase tracking-widest text-gray-500">
            Đang tải...
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Toaster position="top-right" reverseOrder={false} />
      {routing}
    </>
  );
}

export default App;
