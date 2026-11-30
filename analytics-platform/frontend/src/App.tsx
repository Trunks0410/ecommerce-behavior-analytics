import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AlertCircle } from 'lucide-react';
import { analyticsService, ECOMMERCE_URL } from './services/analyticsService';
import { DrillDownModal } from './components/common/AnalyticsPrimitives';
import { LoginScreen } from './components/layout/LoginScreen';
import { AnalyticsSidebar, buildNavItems } from './components/layout/AnalyticsSidebar';
import { AnalyticsHeader } from './components/layout/AnalyticsHeader';
import { OverviewTab } from './components/tabs/OverviewTab';
import { FunnelTab } from './components/tabs/FunnelTab';
import { RfmTab } from './components/tabs/RfmTab';
import { HourlyTab } from './components/tabs/HourlyTab';
import { ProductsTab } from './components/tabs/ProductsTab';
import { FraudTab } from './components/tabs/FraudTab';
import type { ActiveTab, AdminUserInfo, DrillDownData, TimeRange } from './types/analytics.types';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<AdminUserInfo | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [timeRange, setTimeRange] = useState<TimeRange>('30d');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedShopId, setSelectedShopId] = useState('');

  const [dashboard, setDashboard] = useState<any | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [fraudData, setFraudData] = useState<any | null>(null);
  const [refreshingFraud, setRefreshingFraud] = useState(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [drillDownItem, setDrillDownItem] = useState<DrillDownData | null>(null);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  const clearSession = useCallback(() => {
    sessionStorage.removeItem('analytics_session_token');
    localStorage.removeItem('analytics_token');
    localStorage.removeItem('admin_token');
    setAuthToken(null);
    setIsAuthenticated(false);
    setAdminUser(null);
  }, []);

  useEffect(() => {
    const verifyTokenWithBackend = async (token: string): Promise<boolean> => {
      try {
        const res = await analyticsService.verifyToken(token);
        const user = res.data?.data?.user;
        if (user) {
          sessionStorage.setItem('analytics_session_token', token);
          setAuthToken(token);
          setAdminUser({
            email: user.email || 'admin@meemart.com',
            role: user.role === 'admin' ? 'Quản trị viên' : 'Nhân sự vận hành',
          });
          setIsAuthenticated(true);
          return true;
        }
      } catch {
        // invalid/expired
      }
      clearSession();
      return false;
    };

    const initAuth = async () => {
      setAuthChecking(true);
      const urlParams = new URLSearchParams(window.location.search);
      const ssoCode = urlParams.get('sso_code');

      if (ssoCode || urlParams.has('token')) {
        urlParams.delete('sso_code');
        urlParams.delete('token');
        const remaining = urlParams.toString();
        const cleanUrl = window.location.pathname + (remaining ? `?${remaining}` : '');
        window.history.replaceState({}, document.title, cleanUrl);
      }

      if (ssoCode) {
        try {
          const exchangeRes = await analyticsService.exchangeSsoCodeOnce(ssoCode);
          const exchangedToken = exchangeRes.data?.data?.accessToken;
          if (exchangedToken) {
            await verifyTokenWithBackend(exchangedToken);
            setAuthChecking(false);
            return;
          }
        } catch {
          // Mã SSO hết hạn hoặc đã dùng
        }
      }

      const sessionToken = sessionStorage.getItem('analytics_session_token');
      if (sessionToken) {
        await verifyTokenWithBackend(sessionToken);
      } else {
        clearSession();
      }
      setAuthChecking(false);
    };

    initAuth();
  }, [clearSession]);

  useEffect(() => {
    if (!isAuthenticated || !authToken) return;
    const checkExpiry = () => {
      try {
        const payload = JSON.parse(atob(authToken.split('.')[1]));
        if (typeof payload.exp === 'number' && Date.now() >= payload.exp * 1000) {
          clearSession();
        }
      } catch {
        // ignore
      }
    };
    checkExpiry();
    const timer = setInterval(checkExpiry, 30000);
    return () => clearInterval(timer);
  }, [isAuthenticated, authToken, clearSession]);

  const fetchDashboard = useCallback(
    async (silent = false) => {
      if (!authToken) return;
      if (!silent) setLoadingData(true);
      try {
        const res = await analyticsService.getDashboard(authToken, {
          range: timeRange,
          categoryId: selectedCategoryId,
          shopId: selectedShopId,
        });
        if (res.data?.data) {
          setDashboard(res.data.data);
          setDataError(null);
        }
      } catch (err: any) {
        const msg = err?.response?.data?.message || err?.message || 'Không tải được dữ liệu từ máy chủ';
        setDataError(`${err?.response?.status || 'ERR'}: ${msg}`);
      } finally {
        if (!silent) setLoadingData(false);
      }
    },
    [authToken, timeRange, selectedCategoryId, selectedShopId]
  );

  const fetchFraudInsights = useCallback(async () => {
    try {
      const res = await analyticsService.getFraudInsights();
      if (res.data?.data) setFraudData(res.data.data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !authToken) return;
    fetchDashboard(false);
    fetchFraudInsights();
    const poll = timeRange === 'today' ? setInterval(() => fetchDashboard(true), 30000) : null;
    return () => {
      if (poll) clearInterval(poll);
    };
  }, [isAuthenticated, authToken, timeRange, fetchDashboard, fetchFraudInsights]);

  const handleLoginSuccess = (token: string, user: AdminUserInfo) => {
    sessionStorage.setItem('analytics_session_token', token);
    setAuthToken(token);
    setAdminUser(user);
    setIsAuthenticated(true);
  };

  const handleGoToMainAdmin = async () => {
    if (!authToken) {
      window.location.href = `${ECOMMERCE_URL}/admin`;
      return;
    }
    try {
      const res = await analyticsService.createSsoCode(authToken);
      const code = res.data?.data?.code;
      if (code) {
        window.location.href = `${ECOMMERCE_URL}/admin?sso_code=${encodeURIComponent(code)}`;
        return;
      }
    } catch {
      // Fallback không gắn JWT lên URL để bảo mật
    }
    window.location.href = `${ECOMMERCE_URL}/admin`;
  };

  const handleRefreshFraud = async () => {
    setRefreshingFraud(true);
    try {
      await analyticsService.reloadFraudModel();
      await fetchFraudInsights();
      notify('Đã cập nhật kết quả quét mới nhất.');
    } catch {
      // ignore
    } finally {
      setRefreshingFraud(false);
    }
  };

  const navItems = useMemo(
    () => buildNavItems(fraudData?.fraudClusters?.length || 0),
    [fraudData]
  );

  const tabTitle = navItems.find((n) => n.id === activeTab)?.label || 'Phân tích hành vi';
  const freshnessTime = dashboard?.generatedAt
    ? new Date(dashboard.generatedAt).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '--:--';

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  const summary = dashboard?.summary || {};
  const filterOptions = dashboard?.filterOptions || { categories: [], shops: [] };
  const promoImpact = dashboard?.promoImpact || {
    promoItemsSold: 0,
    regularItemsSold: 0,
    promoSharePct: 0,
    voucherOrdersCount: 0,
    voucherOrderPct: 0,
    activeCampaignsCount: 0,
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg">
          {toastMsg}
        </div>
      )}

      <DrillDownModal item={drillDownItem} onClose={() => setDrillDownItem(null)} />

      <AnalyticsSidebar
        navItems={navItems}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onGoToMainAdmin={handleGoToMainAdmin}
      />

      <main className="flex-1 min-w-0 flex flex-col">
        <AnalyticsHeader
          tabTitle={tabTitle}
          isLiveConnected={!dataError && Boolean(dashboard)}
          freshnessTime={freshnessTime}
          dataError={dataError}
          timeRange={timeRange}
          onChangeTimeRange={setTimeRange}
          adminUser={adminUser}
          onGoToMainAdmin={handleGoToMainAdmin}
          onLogout={clearSession}
          onOpenMobileMenu={() => setIsMobileSidebarOpen(true)}
          categories={filterOptions.categories || []}
          shops={filterOptions.shops || []}
          selectedCategoryId={selectedCategoryId}
          selectedShopId={selectedShopId}
          onChangeCategory={setSelectedCategoryId}
          onChangeShop={setSelectedShopId}
          onClearFilters={() => {
            setSelectedCategoryId('');
            setSelectedShopId('');
          }}
          loadingData={loadingData}
          onRefresh={() => fetchDashboard(false)}
        />

        <div className="p-4 lg:p-7 space-y-6 max-w-7xl w-full mx-auto">
          {dataError && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between">
              <span>
                Không tải được dữ liệu thực ({dataError}). Kiểm tra Ecommerce Backend (:8080) đang chạy.
              </span>
              <button
                type="button"
                onClick={() => fetchDashboard(false)}
                className="px-3 py-1 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          )}

          {dashboard && Number(summary.totalOrders || 0) < 30 && (
            <div className="px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0 text-slate-500" />
              <span>
                Lưu ý thống kê: Kỳ đang chọn mới ghi nhận{' '}
                <strong>{summary.totalOrders || 0} đơn hàng</strong> (mẫu dưới 30 đơn), tỷ lệ phần trăm chỉ mang tính tham khảo.
              </span>
            </div>
          )}

          {loadingData && !dashboard && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200" />
              ))}
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewTab
              summary={summary}
              todos={dashboard?.todos || []}
              timeseries={dashboard?.timeseries || []}
              categoryBreakdown={dashboard?.categoryBreakdown || []}
              promoImpact={promoImpact}
              onSelectTab={setActiveTab}
              onDrillDown={setDrillDownItem}
            />
          )}

          {activeTab === 'funnel' && (
            <FunnelTab
              funnel={dashboard?.funnel || []}
              prevFunnel={dashboard?.prevFunnel || []}
              paymentBreakdown={dashboard?.paymentBreakdown || []}
              timeToPurchase={dashboard?.timeToPurchase || []}
            />
          )}

          {activeTab === 'rfm' && (
            <RfmTab
              rfmSegments={dashboard?.rfm || []}
              rfmGrid={dashboard?.rfmGrid || []}
              cohorts={dashboard?.cohorts || []}
            />
          )}

          {activeTab === 'hourly' && (
            <HourlyTab
              top3GoldenHours={summary.top3GoldenHours || ['20:00']}
              heatmapGrid={dashboard?.weekdayHourHeatmap || []}
              hourlyBreakdown={dashboard?.hourlyBreakdown || []}
              onDrillDown={setDrillDownItem}
            />
          )}

          {activeTab === 'products' && (
            <ProductsTab productInsights={dashboard?.productInsights || {}} />
          )}

          {activeTab === 'fraud' && (
            <FraudTab
              fraudData={fraudData}
              refreshingFraud={refreshingFraud}
              onRefreshFraud={handleRefreshFraud}
              onNotify={notify}
            />
          )}
        </div>
      </main>
    </div>
  );
};

export default App;
