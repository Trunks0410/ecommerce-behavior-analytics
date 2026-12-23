import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { analyticsService, ADMIN_URL } from './services/analyticsService';
import { DrillDownModal } from './components/common/AnalyticsPrimitives';
import { LoginScreen } from './components/layout/LoginScreen';
import { AnalyticsSidebar, buildNavItems } from './components/layout/AnalyticsSidebar';
import { AnalyticsHeader } from './components/layout/AnalyticsHeader';
import { OverviewTab } from './components/tabs/OverviewTab';
import { FunnelTab } from './components/tabs/FunnelTab';
import { RetentionTab } from './components/tabs/RetentionTab';
import { FraudTab } from './components/tabs/FraudTab';
import { SchedulerTab } from './components/tabs/SchedulerTab';
import { RecommendationConfigTab } from './components/tabs/RecommendationConfigTab';
import type {
  ActiveTab,
  AdminUserInfo,
  CronSchedulerSnapshot,
  DrillDownData,
  TimeRange,
} from './types/analytics.types';

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<AdminUserInfo | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [aiSubTab, setAiSubTab] = useState<'config' | 'scheduler'>('config');
  const [timeRange, setTimeRange] = useState<TimeRange>('30d');

  const [dashboard, setDashboard] = useState<any | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [fraudData, setFraudData] = useState<any | null>(null);
  const [refreshingFraud, setRefreshingFraud] = useState(false);
  const [cronSnapshot, setCronSnapshot] = useState<CronSchedulerSnapshot | null>(null);
  const [loadingCron, setLoadingCron] = useState(false);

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
    const JWT_TOKEN_REGEX = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;
    const SSO_CODE_REGEX = /^[A-Za-z0-9_-]{8,128}$/;

    const verifyTokenWithBackend = async (rawToken: string, persistToSession = false): Promise<boolean> => {
      const trimmedToken = typeof rawToken === 'string' ? rawToken.trim() : '';
      const inputMatch = JWT_TOKEN_REGEX.exec(trimmedToken);
      if (!inputMatch) {
        clearSession();
        return false;
      }
      const normalizedInputToken = `${inputMatch[1]}.${inputMatch[2]}.${inputMatch[3]}`;
      try {
        const res = await analyticsService.verifyToken(normalizedInputToken);
        const user = res.data?.data?.user;
        if (user) {
          const serverTokenRaw = typeof res.data?.data?.accessToken === 'string' ? res.data.data.accessToken.trim() : '';
          const serverMatch = JWT_TOKEN_REGEX.exec(serverTokenRaw);
          const verifiedToken = serverMatch
            ? `${serverMatch[1]}.${serverMatch[2]}.${serverMatch[3]}`
            : normalizedInputToken;
          if (persistToSession) {
            sessionStorage.setItem('analytics_session_token', verifiedToken);
          }
          setAuthToken(verifiedToken);
          setAdminUser({
            email: user.email || '',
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
      const rawSsoCode = urlParams.get('sso_code');

      if (rawSsoCode || urlParams.has('token')) {
        urlParams.delete('sso_code');
        urlParams.delete('token');
        const remaining = urlParams.toString();
        const cleanUrl = window.location.pathname + (remaining ? `?${remaining}` : '');
        window.history.replaceState({}, document.title, cleanUrl);
      }

      const validSsoCode = rawSsoCode && SSO_CODE_REGEX.test(rawSsoCode.trim()) ? rawSsoCode.trim() : null;
      if (validSsoCode) {
        try {
          const exchangeRes = await analyticsService.exchangeSsoCodeOnce(validSsoCode);
          const exchangedToken = exchangeRes.data?.data?.accessToken;
          if (exchangedToken) {
            await verifyTokenWithBackend(exchangedToken, true);
            setAuthChecking(false);
            return;
          }
        } catch {
          // Mã SSO hết hạn hoặc đã dùng
        }
      }

      const sessionToken = sessionStorage.getItem('analytics_session_token');
      if (sessionToken) {
        await verifyTokenWithBackend(sessionToken, false);
      } else {
        clearSession();
      }
      setAuthChecking(false);
    };

    void initAuth();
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
    [authToken, timeRange]
  );

  const fetchFraudInsights = useCallback(async () => {
    try {
      const res = await analyticsService.getFraudInsights();
      if (res.data?.data) setFraudData(res.data.data);
    } catch {
      // ignore
    }
  }, []);

  const fetchCronJobs = useCallback(async () => {
    if (!authToken) return;
    setLoadingCron(true);
    try {
      const res = await analyticsService.getCronJobs(authToken);
      if (res.data?.data) setCronSnapshot(res.data.data);
    } catch {
      // ignore
    } finally {
      setLoadingCron(false);
    }
  }, [authToken]);

  useEffect(() => {
    if (!isAuthenticated || !authToken) return;
    fetchDashboard(false);
    fetchFraudInsights();
    fetchCronJobs();
    const poll = timeRange === 'today' ? setInterval(() => fetchDashboard(true), 30000) : null;
    return () => {
      if (poll) clearInterval(poll);
    };
  }, [isAuthenticated, authToken, timeRange, fetchDashboard, fetchFraudInsights, fetchCronJobs]);

  const handleLoginSuccess = (token: string, user: AdminUserInfo) => {
    sessionStorage.setItem('analytics_session_token', token);
    setAuthToken(token);
    setAdminUser(user);
    setIsAuthenticated(true);
  };

  const handleGoToMainAdmin = async () => {
    if (!authToken) {
      window.location.href = `${ADMIN_URL}/login`;
      return;
    }
    try {
      const res = await analyticsService.createSsoCode(authToken);
      const code = res.data?.data?.code;
      if (code) {
        window.location.href = `${ADMIN_URL}/?sso_code=${encodeURIComponent(code)}`;
        return;
      }
    } catch {
      // Fallback không gắn JWT lên URL để bảo mật
    }
    window.location.href = `${ADMIN_URL}/`;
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

  const failedCronCount = useMemo(
    () => (cronSnapshot?.jobs || []).filter((j) => j.lastStatus === 'failed').length,
    [cronSnapshot]
  );

  const navItems = useMemo(
    () => buildNavItems(fraudData?.fraudClusters?.length || 0, failedCronCount),
    [fraudData, failedCronCount]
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
          loadingData={loadingData}
          onRefresh={() => fetchDashboard(false)}
          showTimeRange={
            activeTab !== 'ai_ops' && activeTab !== 'fraud'
          }
        />

        <div className="p-4 lg:p-5 space-y-4 max-w-7xl w-full mx-auto">
          {dataError && activeTab !== 'ai_ops' && (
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
              searchInsights={dashboard?.searchInsights}
              heatmapGrid={dashboard?.weekdayHourHeatmap || []}
              hourlyBreakdown={dashboard?.hourlyBreakdown || []}
              onDrillDown={setDrillDownItem}
              onSelectTab={(tab: string) => {
                if (tab === 'hourly') setActiveTab('overview');
                else if (tab === 'rfm') setActiveTab('retention');
                else if (tab === 'products' || tab === 'scheduler' || tab === 'rec_config') setActiveTab('ai_ops');
                else setActiveTab(tab as ActiveTab);
              }}
            />
          )}

          {activeTab === 'funnel' && (
            <FunnelTab
              funnel={dashboard?.funnel || []}
              prevFunnel={dashboard?.prevFunnel || []}
              paymentBreakdown={dashboard?.paymentBreakdown || []}
              timeToPurchase={dashboard?.timeToPurchase || []}
              cancelAnalysis={dashboard?.cancelAnalysis}
            />
          )}

          {activeTab === 'retention' && (
            <RetentionTab
              churnDiagnostics={dashboard?.churnDiagnostics}
              cohorts={dashboard?.cohorts || []}
            />
          )}

          {activeTab === 'fraud' && (
            <FraudTab
              fraudData={fraudData}
              refreshingFraud={refreshingFraud}
              onRefreshFraud={handleRefreshFraud}
              onNotify={notify}
            />
          )}

          {activeTab === 'ai_ops' && authToken && (
            <div className="space-y-4">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setAiSubTab('config')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    aiSubTab === 'config'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cấu hình gợi ý
                </button>
                <button
                  type="button"
                  onClick={() => setAiSubTab('scheduler')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    aiSubTab === 'scheduler'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Lịch chạy tác vụ</span>
                  {failedCronCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                      {failedCronCount}
                    </span>
                  )}
                </button>
              </div>

              {aiSubTab === 'config' ? (
                <RecommendationConfigTab
                  authToken={authToken}
                  onNotify={notify}
                  onAfterGnnRetrain={async () => {
                    await fetchFraudInsights();
                    await fetchCronJobs();
                  }}
                />
              ) : (
                <SchedulerTab
                  authToken={authToken}
                  snapshot={cronSnapshot}
                  loading={loadingCron}
                  onRefresh={fetchCronJobs}
                  onSnapshotChange={setCronSnapshot}
                  onGnnSynced={fetchFraudInsights}
                  onNotify={notify}
                />
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default App;
