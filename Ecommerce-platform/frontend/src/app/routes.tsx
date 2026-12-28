import { Navigate, RouteObject, useLocation } from "react-router-dom";
import React, { Component, lazy, Suspense } from "react";
import MainLayout from "@/shared/components/layout/MainLayout";
import AuthLayout from "@/shared/components/layout/AuthLayout";
import AuthGuard from "@/hocs/AuthGuard";
import NotFound from "@/pages/NotFound";
import { useWebsiteContent } from "@/hooks/useSystemSettings";
import { normalizePagePath } from "@/shared/config/websiteContent";
import { isAdminPortal, getAdminPortalUrl } from "@/shared/config/env";
import Login from "@/pages/auth/Login";
import Register from "@/pages/auth/Register";
import VerifyOTP from "@/pages/auth/VerifyOTP";
import ForgotPassword from "@/pages/auth/ForgotPassword";
import HomePage from "@/pages/shop/HomePage";
import ProductListPage from "@/pages/shop/ProductListPage";
import ProductDetailPage from "@/pages/shop/ProductDetailPage";
import Profile from "@/pages/user/Profile";

class RouteErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    const msg = error?.message || "";
    if (
      msg.includes("Failed to fetch dynamically imported module") ||
      msg.includes("Importing a module script failed") ||
      msg.includes("ChunkLoadError")
    ) {
      const key = "route_chunk_reload";
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[50vh] flex flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="text-sm font-bold text-slate-600">
            Trang vừa được cập nhật phiên bản mới hoặc gặp lỗi tải dữ liệu.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-[#ee4d2d] text-white text-xs font-black uppercase tracking-wider cursor-pointer"
          >
            Tải lại trang
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Loading Fallback spinner
const PageFallback = () => (
  <div className="min-h-[50vh] flex items-center justify-center">
    <div className="w-8 h-8 border-3 border-[#ee4d2d] border-t-transparent rounded-full animate-spin" />
  </div>
);

const ExternalAdminRedirect = () => {
  const location = useLocation();
  React.useEffect(() => {
    const subPath = location.pathname.replace(/^\/admin\/?/, "");
    const targetBase = getAdminPortalUrl();
    const targetPath = subPath ? `/${subPath}` : "";
    window.location.replace(`${targetBase}${targetPath}${location.search}`);
  }, [location.pathname, location.search]);
  return <PageFallback />;
};

const AdminPortalLegacyRedirect = () => {
  const location = useLocation();
  return <Navigate to={`/${location.search}${location.hash}`} replace />;
};

const withSuspense = (Component: React.ComponentType) => (
  <RouteErrorBoundary>
    <Suspense fallback={<PageFallback />}>
      <Component />
    </Suspense>
  </RouteErrorBoundary>
);

// Lazy-loaded secondary & heavy pages to optimize initial bundle size
const NotificationsPage = lazy(() => import("@/pages/user/NotificationsPage"));
const VoucherCenterPage = lazy(() => import("@/pages/shop/VoucherCenterPage"));
const CartPage = lazy(() => import("@/pages/shop/CartPage"));
const CheckoutPage = lazy(() => import("@/pages/shop/CheckoutPage"));
const VNPayReturn = lazy(() => import("@/pages/shop/VNPayReturn"));
const SePayReturn = lazy(() => import("@/pages/shop/SePayReturn"));
const VendorShopPage = lazy(() => import("@/pages/shop/VendorShopPage"));
const ShopListPage = lazy(() => import("@/pages/shop/ShopListPage"));
const DailyDiscoverPage = lazy(() => import("@/pages/shop/DailyDiscoverPage"));
const OrderHistoryPage = lazy(() => import("@/pages/user/OrderHistoryPage"));
const OrderDetailPage = lazy(() => import("@/pages/user/OrderDetailPage"));
const ReviewPage = lazy(() => import("@/pages/user/ReviewPage"));
const VoucherWalletPage = lazy(() => import("@/pages/user/VoucherWalletPage"));
const RegisterShopPage = lazy(() => import("@/pages/shop/RegisterShopPage"));
const BlogListPage = lazy(() => import("@/pages/shop/BlogListPage").then((m) => ({ default: m.BlogListPage })));
const BlogDetailPage = lazy(() => import("@/pages/shop/BlogDetailPage").then((m) => ({ default: m.BlogDetailPage })));
const InfoPage = lazy(() => import("@/pages/shop/InfoPage"));

const DynamicInfoRoute = () => {
  const location = useLocation();
  const websiteContent = useWebsiteContent();
  const normalized = normalizePagePath(location.pathname);

  const hasInfoPage = Boolean(websiteContent.infoPages[normalized]);
  const hasFooterLink = [
    ...websiteContent.footer.customerCareLinks,
    ...websiteContent.footer.aboutLinks,
    ...(websiteContent.footer.faqPath ? [{ path: websiteContent.footer.faqPath }] : []),
  ].some((link) => normalizePagePath(link.path) === normalized);

  if (hasInfoPage || hasFooterLink) {
    return (
      <Suspense fallback={<PageFallback />}>
        <InfoPage pagePath={normalized} />
      </Suspense>
    );
  }
  return <NotFound />;
};
const VendorDashboard = lazy(() => import("@/pages/vendor/VendorDashboard"));
const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const AdminLoginPage = lazy(() => import("@/pages/admin/AdminLoginPage"));

export const getRoutes = (_role: string = "GUEST"): RouteObject[] => {
  const publicRoutes: RouteObject[] = [
    {
      path: "/",
      element: <MainLayout />,
      children: [
        {
          index: true,
          element: <HomePage />,
        },
        {
          path: "vouchers",
          element: withSuspense(VoucherCenterPage),
        },
        {
          path: "products",
          element: <ProductListPage />,
        },
        {
          path: "daily-discover",
          element: withSuspense(DailyDiscoverPage),
        },
        {
          path: "products/:id",
          element: <ProductDetailPage />,
        },
        {
          path: "shop/:id",
          element: withSuspense(VendorShopPage),
        },
        {
          path: "shops",
          element: withSuspense(ShopListPage),
        },
        {
          path: "profile",
          element: (
            <AuthGuard>
              {withSuspense(Profile)}
            </AuthGuard>
          ),
        },
        {
          path: "notifications",
          element: (
            <AuthGuard>
              {withSuspense(NotificationsPage)}
            </AuthGuard>
          ),
        },
        {
          path: "user/vouchers",
          element: (
            <AuthGuard>
              {withSuspense(VoucherWalletPage)}
            </AuthGuard>
          ),
        },
        {
          path: "cart",
          element: withSuspense(CartPage),
        },
        {
          path: "checkout",
          element: (
            <AuthGuard>
              {withSuspense(CheckoutPage)}
            </AuthGuard>
          ),
        },
        {
          path: "payment/vnpay-return",
          element: withSuspense(VNPayReturn),
        },
        {
          path: "vnpay-return",
          element: withSuspense(VNPayReturn),
        },
        {
          path: "payment/sepay-return",
          element: withSuspense(SePayReturn),
        },
        {
          path: "register-shop",
          element: (
            <AuthGuard>
              {withSuspense(RegisterShopPage)}
            </AuthGuard>
          ),
        },
        {
          path: "orders",
          element: (
            <AuthGuard>
              {withSuspense(OrderHistoryPage)}
            </AuthGuard>
          ),
        },
        {
          path: "orders/:id",
          element: (
            <AuthGuard>
              {withSuspense(OrderDetailPage)}
            </AuthGuard>
          ),
        },
        {
          path: "reviews",
          element: (
            <AuthGuard>
              {withSuspense(ReviewPage)}
            </AuthGuard>
          ),
        },
        {
          path: "blogs",
          element: withSuspense(BlogListPage),
        },
        {
          path: "blogs/:slug",
          element: withSuspense(BlogDetailPage),
        },
        {
          path: "help",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/help" /></Suspense>,
        },
        {
          path: "guide/shopping",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/guide/shopping" /></Suspense>,
        },
        {
          path: "guide/payment",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/guide/payment" /></Suspense>,
        },
        {
          path: "guide/shipping",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/guide/shipping" /></Suspense>,
        },
        {
          path: "about",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/about" /></Suspense>,
        },
        {
          path: "terms",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/terms" /></Suspense>,
        },
        {
          path: "privacy",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/privacy" /></Suspense>,
        },
        {
          path: "faq",
          element: <Suspense fallback={<PageFallback />}><InfoPage pagePath="/faq" /></Suspense>,
        },
        {
          path: "*",
          element: <DynamicInfoRoute />,
        },
      ],
    },
    {
      path: "auth",
      element: <AuthLayout />,
      children: [
        {
          path: "login",
          element: <Login />,
        },
        {
          path: "register",
          element: <Register />,
        },
        {
          path: "verify-otp",
          element: <VerifyOTP />,
        },
        {
          path: "forgot-password",
          element: <ForgotPassword />,
        },
        {
          path: "logout",
        },
      ],
    },
    {
      path: "vendor",
      element: (
        <AuthGuard allowedRoles={["user", "vendor", "admin"]}>
          {withSuspense(VendorDashboard)}
        </AuthGuard>
      ),
    },
    {
      path: "admin/*",
      element: <ExternalAdminRedirect />,
    },
    {
      path: "admin",
      element: <ExternalAdminRedirect />,
    },
    {
      path: "login",
      element: <Navigate to="/auth/login" replace />,
    },
    {
      path: "register",
      element: <Navigate to="/auth/register" replace />,
    },
    {
      path: "*",
      element: <NotFound />,
    },
  ];

  // Khi truy cập trên domain quản trị riêng (admin.meemart.click hoặc VITE_APP_MODE=admin)
  if (isAdminPortal()) {
    return [
      {
        path: "/login",
        element: withSuspense(AdminLoginPage),
      },
      {
        path: "/admin/login",
        element: <Navigate to="/login" replace />,
      },
      {
        path: "/admin",
        element: <AdminPortalLegacyRedirect />,
      },
      {
        path: "/notifications",
        element: (
          <AuthGuard allowInternalStaff redirectTo="/login">
            {withSuspense(NotificationsPage)}
          </AuthGuard>
        ),
      },
      {
        path: "/",
        element: (
          <AuthGuard allowInternalStaff redirectTo="/login">
            {withSuspense(AdminDashboard)}
          </AuthGuard>
        ),
      },
      {
        path: "*",
        element: <Navigate to="/" replace />,
      },
    ];
  }

  return publicRoutes;
};
