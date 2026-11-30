import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';

const ANALYTICS_API_URL = (import.meta.env.VITE_ANALYTICS_API_URL || 'http://localhost:8088').replace(/\/+$/, '');
const ECOMMERCE_URL = (import.meta.env.VITE_ECOMMERCE_URL || 'http://localhost:5173').replace(/\/+$/, '');

import {
  LayoutDashboard,
  Filter,
  Users,
  Clock,
  ShieldAlert,
  LogOut,
  Eye,
  EyeOff,
  Lock,
  Mail,
  AlertCircle,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Menu,
  X,
  CheckCircle2,
  BarChart3,
  ArrowUpRight,
  Sparkles,
  Tag,
  RefreshCw,
  Download,
  ShoppingBag,
  BellRing,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  ZAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { TimeRange } from './services/analyticsData';

type ActiveTab = 'overview' | 'funnel' | 'rfm' | 'hourly' | 'products' | 'fraud';
type FraudStatus = 'Mới' | 'Đang kiểm tra' | 'Đã khóa' | 'Báo nhầm';
type ProductFilterPill = 'allTop' | 'lowConversion' | 'highWishlistNoBuy' | 'outOfStockHot';
type HeatmapMetric = 'views' | 'orders' | 'conversionRate';

const TIME_RANGE_LABELS: Record<TimeRange, string> = {
  today: 'Hôm nay',
  '7d': '7 ngày',
  '30d': '30 ngày',
  '90d': '90 ngày',
};

function exportCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const MiniSparkline: React.FC<{ data: number[]; color?: string }> = ({ data, color = '#3b82f6' }) => {
  if (!data || data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const span = Math.max(1, max - min);
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 80;
      const y = 22 - ((v - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width="80" height="24" className="shrink-0 opacity-85">
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
};

export const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [adminUser, setAdminUser] = useState<{ email: string; role: string } | null>(null);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState<boolean>(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [showLoginPassword, setShowLoginPassword] = useState<boolean>(false);
  const [loginLoading, setLoginLoading] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showWorkspaceModal, setShowWorkspaceModal] = useState<boolean>(false);
  const [authPayload, setAuthPayload] = useState<{ token: string; user: any } | null>(null);

  // Global sticky filters
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [timeRange, setTimeRange] = useState<TimeRange>('30d');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedShopId, setSelectedShopId] = useState<string>('');

  const [dashboard, setDashboard] = useState<any | null>(null);
  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [fraudData, setFraudData] = useState<any | null>(null);
  const [refreshingFraud, setRefreshingFraud] = useState<boolean>(false);

  // Interactive UI states
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [drillDownItem, setDrillDownItem] = useState<{ title: string; rows: [string, string | number][] } | null>(null);
  const [expandedSegment, setExpandedSegment] = useState<string | null>(null);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>('views');
  const [productPill, setProductPill] = useState<ProductFilterPill>('lowConversion');
  const [fraudStatusMap, setFraudStatusMap] = useState<Record<string, FraudStatus>>({});
  const [fraudFilter, setFraudFilter] = useState<'ALL' | FraudStatus>('ALL');
  const [selectedGraphNode, setSelectedGraphNode] = useState<{ type: 'user' | 'product'; id: number; clusterId: string } | null>(null);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsProfileDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const clearSession = () => {
      sessionStorage.removeItem('analytics_session_token');
      localStorage.removeItem('analytics_token');
      localStorage.removeItem('admin_token');
      setAuthToken(null);
      setIsAuthenticated(false);
      setAdminUser(null);
    };

    const verifyTokenWithBackend = async (token: string): Promise<boolean> => {
      try {
        const res = await axios.get(`${ANALYTICS_API_URL}/auth/verify`, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 8000,
        });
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

      if (ssoCode) {
        try {
          const exchangeRes = await axios.post(`${ANALYTICS_API_URL}/auth/sso-exchange`, { code: ssoCode }, { timeout: 8000 });
          const exchangedToken = exchangeRes.data?.data?.accessToken;
          window.history.replaceState({}, document.title, window.location.pathname);
          if (exchangedToken) {
            await verifyTokenWithBackend(exchangedToken);
            setAuthChecking(false);
            return;
          }
        } catch {
          window.history.replaceState({}, document.title, window.location.pathname);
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
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !authToken) return;
    const checkExpiry = () => {
      try {
        const payload = JSON.parse(atob(authToken.split('.')[1]));
        if (typeof payload.exp === 'number' && Date.now() >= payload.exp * 1000) {
          sessionStorage.removeItem('analytics_session_token');
          setAuthToken(null);
          setIsAuthenticated(false);
          setAdminUser(null);
        }
      } catch {
        // ignore
      }
    };
    checkExpiry();
    const timer = setInterval(checkExpiry, 30000);
    return () => clearInterval(timer);
  }, [isAuthenticated, authToken]);

  const fetchDashboard = async (silent = false) => {
    if (!authToken) return;
    if (!silent) setLoadingData(true);
    try {
      const params: Record<string, string> = { range: timeRange };
      if (selectedCategoryId) params.categoryId = selectedCategoryId;
      if (selectedShopId) params.shopId = selectedShopId;

      const res = await axios.get(`${ANALYTICS_API_URL}/api/v1/analytics/dashboard`, {
        params,
        headers: { Authorization: `Bearer ${authToken}` },
        timeout: 12000,
      });
      if (res.data?.data) {
        setDashboard(res.data.data);
        setDataError(null);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Không tải được dữ liệu từ máy chủ';
      console.error('[Analytics Live DB Error]:', err?.response?.status, msg);
      setDataError(`${err?.response?.status || 'ERR'}: ${msg}`);
    } finally {
      if (!silent) setLoadingData(false);
    }
  };

  const fetchFraudInsights = async () => {
    try {
      const res = await axios.get(`${ANALYTICS_API_URL}/api/v1/analytics/gnn-insights`, { timeout: 8000 });
      if (res.data?.data) setFraudData(res.data.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!isAuthenticated || !authToken) return;
    fetchDashboard(false);
    fetchFraudInsights();
    const poll = timeRange === 'today' ? setInterval(() => fetchDashboard(true), 30000) : null;
    return () => {
      if (poll) clearInterval(poll);
    };
  }, [isAuthenticated, authToken, timeRange, selectedCategoryId, selectedShopId]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    try {
      const response = await axios.post(`${ANALYTICS_API_URL}/auth/login`, {
        email_or_phone: loginEmail.trim(),
        password: loginPassword,
      });
      const resData = response.data;
      if (resData?.status === 200 && resData?.data?.accessToken) {
        const userRole = resData.data.user?.role?.toLowerCase() || '';
        const isStaff = ['admin', 'manager', 'staff'].includes(userRole) || userRole.startsWith('staff_');
        if (!isStaff) {
          setLoginError('Quyền truy cập bị từ chối. Chỉ dành cho Quản trị viên và Nhân sự vận hành.');
          setLoginLoading(false);
          return;
        }
        setAuthPayload({ token: resData.data.accessToken, user: resData.data.user });
        setShowWorkspaceModal(true);
      } else {
        setLoginError(resData?.message || 'Thông tin đăng nhập không chính xác.');
      }
    } catch (err: any) {
      setLoginError(
        err.response?.data?.message ||
          (err.response?.status === 401 ? 'Tài khoản hoặc mật khẩu không chính xác.' : 'Lỗi kết nối cổng xác thực.')
      );
    } finally {
      setLoginLoading(false);
    }
  };

  const handleEnterAnalytics = () => {
    if (authPayload) {
      sessionStorage.setItem('analytics_session_token', authPayload.token);
      setAuthToken(authPayload.token);
      setAdminUser({ email: authPayload.user?.email || 'admin@meemart.com', role: 'Quản trị viên' });
    }
    setShowWorkspaceModal(false);
    setIsAuthenticated(true);
  };

  const handleLogout = () => {
    sessionStorage.removeItem('analytics_session_token');
    localStorage.removeItem('analytics_token');
    localStorage.removeItem('admin_token');
    setAuthToken(null);
    setIsAuthenticated(false);
    setAdminUser(null);
    setShowWorkspaceModal(false);
  };

  const handleRefreshFraud = async () => {
    setRefreshingFraud(true);
    try {
      await axios.post(`${ANALYTICS_API_URL}/api/v1/recommendations/gnn-reload`);
      await fetchFraudInsights();
      notify('Đã cập nhật kết quả quét mới nhất.');
    } catch {
      // ignore
    } finally {
      setRefreshingFraud(false);
    }
  };

  const summary = dashboard?.summary || {};
  const timeseries = dashboard?.timeseries || [];
  const funnel = dashboard?.funnel || [];
  const prevFunnel = dashboard?.prevFunnel || [];
  const paymentBreakdown = dashboard?.paymentBreakdown || [];
  const timeToPurchase = dashboard?.timeToPurchase || [];
  const categoryBreakdown = dashboard?.categoryBreakdown || [];
  const hourlyBreakdown = dashboard?.hourlyBreakdown || [];
  const heatmapGrid = dashboard?.weekdayHourHeatmap || [];
  const productInsights = dashboard?.productInsights || {
    lowConversion: [],
    highWishlistNoBuy: [],
    outOfStockHot: [],
    allTop: [],
    coPurchasePairs: [],
  };
  const promoImpact = dashboard?.promoImpact || {
    promoItemsSold: 0,
    regularItemsSold: 0,
    promoSharePct: 0,
    voucherOrdersCount: 0,
    voucherOrderPct: 0,
    activeCampaignsCount: 0,
  };
  const rfmSegments = dashboard?.rfm || [];
  const rfmGrid = dashboard?.rfmGrid || [];
  const cohorts = dashboard?.cohorts || [];
  const todos = dashboard?.todos || [];
  const filterOptions = dashboard?.filterOptions || { categories: [], shops: [] };

  const activeHourlyRows = useMemo(() => {
    const nonEmpty = hourlyBreakdown.filter(
      (h: any) => h.views > 0 || h.cartAdds > 0 || h.checkouts > 0 || h.completed > 0
    );
    return nonEmpty.length > 0 ? nonEmpty : hourlyBreakdown.slice(8, 23);
  }, [hourlyBreakdown]);

  const heatmapMax = useMemo(() => {
    let maxVal = 1;
    for (const row of heatmapGrid) {
      for (const cell of row.hours || []) {
        const v = Number(cell[heatmapMetric]) || 0;
        if (v > maxVal) maxVal = v;
      }
    }
    return maxVal;
  }, [heatmapGrid, heatmapMetric]);

  const biggestDropStep = useMemo(() => {
    let best = { stepNumber: 0, dropoff: 0 };
    for (const s of funnel) {
      if (s.stepNumber > 1 && Number(s.dropoff) > best.dropoff) {
        best = { stepNumber: s.stepNumber, dropoff: Number(s.dropoff) };
      }
    }
    return best.stepNumber;
  }, [funnel]);

  const filteredFraudClusters = useMemo(() => {
    const list = fraudData?.fraudClusters || [];
    if (fraudFilter === 'ALL') return list;
    return list.filter((c: any) => (fraudStatusMap[c.clusterId] || 'Mới') === fraudFilter);
  }, [fraudData, fraudFilter, fraudStatusMap]);

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: 'Tổng quan hành vi', icon: <LayoutDashboard size={18} /> },
    { id: 'funnel', label: 'Hành trình chuyển đổi', icon: <Filter size={18} /> },
    { id: 'rfm', label: 'Phân khúc & Giữ chân', icon: <Users size={18} /> },
    { id: 'hourly', label: 'Khung giờ vàng', icon: <Clock size={18} /> },
    { id: 'products', label: 'Sản phẩm & Combo', icon: <ShoppingBag size={18} /> },
    {
      id: 'fraud',
      label: 'Cảnh báo gian lận',
      icon: <ShieldAlert size={18} />,
      badge: fraudData?.fraudClusters?.length || 0,
    },
  ];

  const tabTitle = navItems.find((n) => n.id === activeTab)?.label || 'Phân tích hành vi';
  const freshnessTime = dashboard?.generatedAt
    ? new Date(dashboard.generatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    : '--:--';

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-slate-300 border-t-slate-900 rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-[420px]">
          <div className="flex flex-col items-center mb-6">
            <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white flex items-center justify-center shadow-sm mb-3">
              <BarChart3 size={22} />
            </div>
            <h1 className="text-xl font-bold text-slate-900">MeeMart Behavior Analytics</h1>
            <p className="text-xs text-slate-500 mt-1">Cổng phân tích hành vi khách hàng &amp; chiến lược bán hàng</p>
          </div>

          {!showWorkspaceModal ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-7 shadow-sm space-y-5">
              {loginError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{loginError}</span>
                </div>
              )}
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Email hoặc số điện thoại</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="admin@meemart.com"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-10 py-2.5 text-sm focus:outline-none focus:bg-white focus:border-slate-900"
                      required
                    />
                    <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Mật khẩu</label>
                  <div className="relative">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-10 py-2.5 text-sm focus:outline-none focus:bg-white focus:border-slate-900"
                      required
                    />
                    <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loginLoading}
                  className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {loginLoading ? 'Đang đăng nhập...' : 'Đăng nhập'}
                </button>
              </form>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 text-sm font-bold">
                <CheckCircle2 size={18} />
                <span>Xác thực thành công</span>
              </div>
              <p className="text-xs text-slate-500">Chọn không gian làm việc bạn muốn truy cập:</p>
              <button
                onClick={handleEnterAnalytics}
                className="w-full p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-left flex items-center justify-between cursor-pointer"
              >
                <div>
                  <div className="text-sm font-bold">Phân tích Hành vi Khách hàng</div>
                  <div className="text-[11px] text-slate-300">Danh mục, khung giờ vàng, phễu 4 bước, phân khúc RFM, cảnh báo</div>
                </div>
                <ArrowUpRight size={18} />
              </button>
              <button
                onClick={() => (window.location.href = `${ECOMMERCE_URL}/admin`)}
                className="w-full p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-left flex items-center justify-between cursor-pointer"
              >
                <div>
                  <div className="text-sm font-bold">Quản trị Sàn MeeMart</div>
                  <div className="text-[11px] text-slate-500">Đơn hàng, doanh thu, sản phẩm, IAM</div>
                </div>
                <ExternalLink size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Toast notification */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-lg">
          {toastMsg}
        </div>
      )}

      {/* Drill-down Modal */}
      {drillDownItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setDrillDownItem(null)}>
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{drillDownItem.title}</h3>
              <button onClick={() => setDrillDownItem(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {drillDownItem.rows.map(([k, v]) => (
                <div key={k} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-semibold text-slate-900 text-right">{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col">
        <div className="p-5 border-b border-slate-100 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
            <BarChart3 size={18} />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">MeeMart Insights</div>
            <div className="text-[11px] text-slate-500">Hành vi &amp; Chiến lược</div>
          </div>
        </div>
        <nav className="p-3 space-y-1 flex-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === item.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white">
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-100">
          <a
            href={`${ECOMMERCE_URL}/admin`}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <span>Về trang Admin chính</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </aside>

      {/* Mobile Sidebar */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setIsMobileSidebarOpen(false)} />
          <div className="relative w-64 bg-white h-full p-4 flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <span className="font-bold text-sm">MeeMart Insights</span>
              <button onClick={() => setIsMobileSidebarOpen(false)} className="p-1 text-slate-500">
                <X size={18} />
              </button>
            </div>
            <nav className="mt-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setIsMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                    activeTab === item.id ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Top Header + Global Filter Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 lg:px-7 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setIsMobileSidebarOpen(true)}
                className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-600"
              >
                <Menu size={18} />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span>Phân tích hành vi</span>
                  <ChevronRight size={12} />
                  <span className="font-semibold text-slate-700 truncate">{tabTitle}</span>
                </div>
                <h1 className="text-sm font-bold text-slate-900 truncate">{tabTitle}</h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Data freshness badge */}
              <span
                title={dataError || 'Dữ liệu chuẩn múi giờ Asia/Ho_Chi_Minh (UTC+7)'}
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  !dataError && dashboard
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${!dataError && dashboard ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                {!dataError && dashboard ? `Cập nhật ${freshnessTime} (UTC+7)` : 'Chưa kết nối DB'}
              </span>

              <div className="p-1 rounded-xl border border-slate-200 bg-slate-100 flex items-center text-xs font-semibold">
                {(['today', '7d', '30d', '90d'] as TimeRange[]).map((r) => (
                  <button
                    key={r}
                    onClick={() => setTimeRange(r)}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      timeRange === r ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {TIME_RANGE_LABELS[r]}
                  </button>
                ))}
              </div>

              <div className="relative" ref={dropdownRef}>
                <button
                  onClick={() => setIsProfileDropdownOpen(!isProfileDropdownOpen)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  <span className="max-w-[130px] truncate hidden sm:inline">{adminUser?.email}</span>
                  <ChevronDown size={14} className="text-slate-400" />
                </button>
                {isProfileDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-50">
                    <a href={`${ECOMMERCE_URL}/admin`} className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-700 hover:bg-slate-100">
                      <ExternalLink size={14} /> Trang Admin chính
                    </a>
                    <button onClick={handleLogout} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-rose-600 hover:bg-rose-50 cursor-pointer">
                      <LogOut size={14} /> Đăng xuất
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Global Category & Shop Filter Bar + Chips */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <option value="">Tất cả danh mục</option>
              {(filterOptions.categories || []).map((c: any) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>

            <select
              value={selectedShopId}
              onChange={(e) => setSelectedShopId(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <option value="">Tất cả gian hàng</option>
              {(filterOptions.shops || []).map((s: any) => (
                <option key={s.id} value={String(s.id)}>{s.name}</option>
              ))}
            </select>

            {(selectedCategoryId || selectedShopId) && (
              <button
                onClick={() => {
                  setSelectedCategoryId('');
                  setSelectedShopId('');
                }}
                className="px-2.5 py-1 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                Xóa bộ lọc <X size={12} />
              </button>
            )}

            <button
              onClick={() => fetchDashboard(false)}
              className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
            >
              <RefreshCw size={12} className={loadingData ? 'animate-spin' : ''} /> Làm mới
            </button>
          </div>
        </header>

        <div className="p-4 lg:p-7 space-y-6 max-w-7xl w-full mx-auto">
          {dataError && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between">
              <span>Không tải được dữ liệu thực ({dataError}). Kiểm tra Ecommerce Backend (:8080) đang chạy.</span>
              <button onClick={() => fetchDashboard(false)} className="px-3 py-1 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer">
                Thử lại
              </button>
            </div>
          )}

          {/* Small sample notice (< 30 orders) */}
          {dashboard && Number(summary.totalOrders || 0) < 30 && (
            <div className="px-4 py-2.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0 text-slate-500" />
              <span>
                Lưu ý thống kê: Kỳ đang chọn mới ghi nhận <strong>{summary.totalOrders || 0} đơn hàng</strong> (mẫu dưới 30 đơn), tỷ lệ phần trăm chỉ mang tính tham khảo.
              </span>
            </div>
          )}

          {/* Loading Skeleton */}
          {loadingData && !dashboard && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200" />
              ))}
            </div>
          )}

          {/* =================================================================
              TAB 1: TỔNG QUAN HÀNH VI
             ================================================================= */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Khối "Việc cần làm hôm nay" */}
              {todos.length > 0 && (
                <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <BellRing size={16} className="text-amber-600" />
                    <span>Việc cần làm hôm nay (Tự động phát hiện từ dữ liệu)</span>
                  </div>
                  <div className="space-y-2">
                    {todos.map((t: any, idx: number) => (
                      <button
                        key={idx}
                        onClick={() => t.targetTab && setActiveTab(t.targetTab)}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                          t.severity === 'high'
                            ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100/70'
                            : t.severity === 'warn'
                            ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100/70'
                            : 'bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100/70'
                        }`}
                      >
                        <span className="font-medium">{t.text}</span>
                        <ChevronRight size={14} className="shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 4 KPI Chính có Sparkline + Delta */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Tổng lượt xem sản phẩm',
                    value: Number(summary.totalViews || 0).toLocaleString('vi-VN'),
                    color: 'text-slate-900',
                    sparkColor: '#3b82f6',
                    spark: summary.sparklines?.views || [],
                    delta: summary.deltas?.viewsPct ?? 0,
                    sub: `${summary.uniqueViewers || 0} người xem duy nhất`,
                  },
                  {
                    label: 'Tỷ lệ chuyển đổi (Mua / Xem)',
                    value: `${summary.conversionRate || 0}%`,
                    color: 'text-emerald-600',
                    sparkColor: '#10b981',
                    spark: summary.sparklines?.conversion || [],
                    delta: summary.deltas?.conversionPct ?? 0,
                    sub: `${summary.uniqueBuyers || 0} người mua / ${summary.uniqueViewers || 0} người xem`,
                  },
                  {
                    label: 'Khách có ý định mua (Giỏ / Thích)',
                    value: Number(summary.cartAndWishlistUsers || 0).toLocaleString('vi-VN'),
                    color: 'text-blue-600',
                    sparkColor: '#2563eb',
                    spark: summary.sparklines?.orders || [],
                    delta: summary.deltas?.intentUsersPct ?? 0,
                    sub: `Người dùng duy nhất trong kỳ`,
                  },
                  {
                    label: 'Tỷ trọng hàng Flash Sale / Sale',
                    value: `${summary.promoSharePct || 0}%`,
                    color: 'text-amber-600',
                    sparkColor: '#f59e0b',
                    spark: [],
                    delta: summary.deltas?.promoSharePct ?? 0,
                    sub: `Giờ vàng chốt đơn: ${summary.peakHour || '20:00'}`,
                  },
                ].map((kpi) => {
                  const isUp = Number(kpi.delta) >= 0;
                  return (
                    <div key={kpi.label} className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-500">{kpi.label}</div>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono shrink-0 ${
                            isUp ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {isUp ? '▲' : '▼'} {isUp ? '+' : ''}
                          {kpi.delta}%
                        </span>
                      </div>
                      <div className="mt-2 flex items-end justify-between gap-2">
                        <div className={`text-2xl font-bold font-mono ${kpi.color}`}>{kpi.value}</div>
                        <MiniSparkline data={kpi.spark} color={kpi.sparkColor} />
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1.5">{kpi.sub}</div>
                    </div>
                  );
                })}
              </div>

              {/* 4 KPI Bổ sung: Khách duy nhất, AOV, Khách mua lại, Tỷ lệ hủy/hoàn */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="text-[11px] text-slate-500 font-semibold">Khách truy cập duy nhất</div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">{summary.uniqueViewers || 0}</div>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-semibold">Giá trị đơn TB (AOV)</span>
                    <span className={`text-[10px] font-mono font-bold ${(summary.deltas?.aovPct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {(summary.deltas?.aovPct ?? 0) >= 0 ? '▲' : '▼'} {summary.deltas?.aovPct ?? 0}%
                    </span>
                  </div>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {Number(summary.aov || 0).toLocaleString('vi-VN')} ₫
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="text-[11px] text-slate-500 font-semibold">Tỷ lệ khách mua lại</div>
                  <div className="text-lg font-bold font-mono text-blue-600 mt-1">{summary.repeatBuyerRate || 0}%</div>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="text-[11px] text-slate-500 font-semibold">Tỷ lệ hủy / hoàn đơn</div>
                  <div className={`text-lg font-bold font-mono mt-1 ${(summary.cancelReturnRate || 0) > 15 ? 'text-rose-600' : 'text-slate-900'}`}>
                    {summary.cancelReturnRate || 0}%
                  </div>
                </div>
              </div>

              {/* Biểu đồ chồng Phễu theo ngày (Xem -> Giỏ -> Đơn) + Biểu đồ % Chuyển đổi riêng */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h2 className="text-sm font-bold text-slate-900">Phễu tương tác co giãn theo ngày thế nào?</h2>
                  <p className="text-xs text-slate-500 mb-4">Biểu đồ vùng chồng 3 lớp (Lượt xem → Thêm giỏ → Đặt đơn) trên cùng thước đo</p>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={timeseries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Area type="monotone" dataKey="views" stackId="1" name="Lượt xem" stroke="#3b82f6" fill="#93c5fd" />
                        <Area type="monotone" dataKey="cartAdds" stackId="1" name="Thêm giỏ" stroke="#f59e0b" fill="#fcd34d" />
                        <Area type="monotone" dataKey="orders" stackId="1" name="Đơn hàng" stroke="#10b981" fill="#6ee7b7" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h2 className="text-sm font-bold text-slate-900">Tỷ lệ chuyển đổi (%) biến động ra sao?</h2>
                  <p className="text-xs text-slate-500 mb-4">Tách riêng trục % để quan sát rõ ngày rớt chuyển đổi</p>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={timeseries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis unit="%" tick={{ fontSize: 11, fill: '#10b981' }} />
                        <Tooltip formatter={(val: any) => `${val}%`} />
                        <Line type="monotone" dataKey="conversionRate" name="Chuyển đổi (%)" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Bong bóng 4 góc phần tư Danh mục + Hiệu quả Flash Sale */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">Danh mục nào "xem nhiều nhưng ít mua"? (4 góc phần tư)</h2>
                      <p className="text-xs text-slate-500">Trục ngang: Lượt xem • Trục dọc: Chuyển đổi (%) • Độ lớn bong bóng: SL bán</p>
                    </div>
                    <button
                      onClick={() =>
                        exportCsv(
                          'danh-muc-hanh-vi.csv',
                          ['Danh mục', 'Lượt xem', 'SL bán', 'Chuyển đổi (%)', 'Phân nhóm', 'Gợi ý'],
                          categoryBreakdown.map((c: any) => [c.category, c.views, c.itemsSold, c.conversionRate, c.quadrant, c.insight])
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Download size={13} /> CSV
                    </button>
                  </div>

                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis type="number" dataKey="views" name="Lượt xem" tick={{ fontSize: 11 }} />
                        <YAxis type="number" dataKey="conversionRate" name="Chuyển đổi" unit="%" tick={{ fontSize: 11 }} />
                        <ZAxis type="number" dataKey="itemsSold" range={[80, 500]} name="SL bán" />
                        <Tooltip
                          cursor={{ strokeDasharray: '3 3' }}
                          formatter={(val: any, name: any) => [val, name]}
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload;
                            return (
                              <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-md text-xs space-y-1">
                                <div className="font-bold text-slate-900">{d.category}</div>
                                <div>Xem: {d.views} • Bán: {d.itemsSold} • CR: {d.conversionRate}%</div>
                                <div className="text-blue-600 font-semibold">{d.quadrant}</div>
                              </div>
                            );
                          }}
                        />
                        <Scatter name="Danh mục" data={categoryBreakdown} fill="#3b82f6" />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>

                  {categoryBreakdown.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3">Danh mục (bấm để xem chi tiết)</th>
                            <th className="py-2 pr-3 text-right">Xem</th>
                            <th className="py-2 pr-3 text-right">Bán</th>
                            <th className="py-2 pr-3 text-right">Chuyển đổi</th>
                            <th className="py-2">Gợi ý hành động</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {categoryBreakdown.map((c: any) => (
                            <tr
                              key={c.category}
                              onClick={() =>
                                setDrillDownItem({
                                  title: `Chi tiết danh mục: ${c.category}`,
                                  rows: [
                                    ['Lượt xem kỳ này', c.views],
                                    ['Lượt xem kỳ trước', c.prevViews],
                                    ['Số lượng bán', c.itemsSold],
                                    ['Tỷ lệ chuyển đổi kỳ này', `${c.conversionRate}%`],
                                    ['Tỷ lệ chuyển đổi kỳ trước', `${c.prevConversionRate}%`],
                                    ['Phân nhóm 4 góc phần tư', c.quadrant],
                                    ['Đề xuất hành động', c.insight],
                                  ],
                                })
                              }
                              className="hover:bg-slate-50 cursor-pointer"
                            >
                              <td className="py-2 pr-3 font-semibold text-slate-900">{c.category}</td>
                              <td className="py-2 pr-3 text-right font-mono">{c.views}</td>
                              <td className="py-2 pr-3 text-right font-mono">{c.itemsSold}</td>
                              <td className="py-2 pr-3 text-right font-mono font-bold text-emerald-600">{c.conversionRate}%</td>
                              <td className="py-2 text-slate-600">{c.insight}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                  <div className="flex items-center gap-2">
                    <Tag size={16} className="text-amber-600" />
                    <h2 className="text-sm font-bold text-slate-900">Khuyến mãi &amp; Flash Sale có hút đơn?</h2>
                  </div>
                  <div className="space-y-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-100">
                      <div className="text-amber-800 font-semibold">Sản phẩm bán có giảm giá</div>
                      <div className="text-xl font-bold text-amber-700 font-mono mt-1">
                        {promoImpact.promoItemsSold} SP ({promoImpact.promoSharePct}%)
                      </div>
                      <div className="text-[11px] text-amber-700/80 mt-0.5">
                        Bán nguyên giá gốc: {promoImpact.regularItemsSold} sản phẩm
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-100">
                      <div className="text-blue-800 font-semibold">Đơn hàng có dùng Voucher sàn</div>
                      <div className="text-xl font-bold text-blue-700 font-mono mt-1">
                        {promoImpact.voucherOrdersCount} đơn ({promoImpact.voucherOrderPct}%)
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                      <span className="text-slate-600 font-semibold">Chiến dịch đang chạy</span>
                      <span className="text-base font-bold font-mono text-slate-900">{promoImpact.activeCampaignsCount}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 2: HÀNH TRÌNH CHUYỂN ĐỔI (SO SÁNH 2 KỲ + THANH TOÁN + THỜI GIAN MUA)
             ================================================================= */}
          {activeTab === 'funnel' && (
            <div className="space-y-6">
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Khách hàng rớt ở bước nào nhiều nhất? (So sánh 2 kỳ)</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Đếm theo Người dùng duy nhất trong cùng kỳ (thanh đen: kỳ này, thanh xám nhạt: kỳ trước)
                    </p>
                  </div>
                  <button
                    onClick={() =>
                      exportCsv(
                        'pheu-chuyen-doi.csv',
                        ['Bước', 'Tên bước', 'Kỳ này (Users)', 'Kỳ trước (Users)', 'Giữ lại (%)', 'Rớt bước trước (%)'],
                        funnel.map((s: any, idx: number) => [s.stepNumber, s.step, s.count, prevFunnel[idx]?.count ?? 0, s.rate, s.dropoff])
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download size={13} /> CSV
                  </button>
                </div>

                <div className="space-y-4">
                  {funnel.map((step: any, idx: number) => {
                    const prevCount = prevFunnel[idx]?.count ?? 0;
                    const prevRate = prevFunnel[idx]?.rate ?? 0;
                    const isBiggestDrop = step.stepNumber === biggestDropStep && Number(step.dropoff) > 0;
                    return (
                      <div
                        key={step.stepNumber}
                        className={`p-4 rounded-xl border space-y-2 ${
                          isBiggestDrop ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-slate-50/50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className={`w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center ${isBiggestDrop ? 'bg-rose-600' : 'bg-slate-900'}`}>
                              {step.stepNumber}
                            </span>
                            <div>
                              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                {step.step}
                                {isBiggestDrop && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                    Điểm rớt lớn nhất
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">{step.description}</div>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-base font-bold font-mono text-slate-900">
                              {step.count} người <span className="text-xs font-normal text-slate-400">(kỳ trước: {prevCount})</span>
                            </div>
                            <div className={`text-[11px] font-semibold ${isBiggestDrop ? 'text-rose-600' : 'text-emerald-600'}`}>
                              Giữ lại: {step.rate}% {step.stepNumber > 1 ? `• Rớt bước trước: ${step.dropoff}%` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${isBiggestDrop ? 'bg-rose-600' : 'bg-slate-900'}`} style={{ width: `${Math.min(100, Math.max(2, Number(step.rate) || 0))}%` }} />
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-slate-400/70 rounded-full" style={{ width: `${Math.min(100, Math.max(2, Number(prevRate) || 0))}%` }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">Cổng thanh toán nào tỷ lệ hoàn tất cao nhất?</h3>
                  <p className="text-xs text-slate-500 mb-4">So sánh số đơn khởi tạo với số đơn đã thanh toán theo từng phương thức</p>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={paymentBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="method" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="started" name="Đơn khởi tạo" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="paid" name="Đã thanh toán" fill="#10b981" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">Khách mất bao lâu từ lúc xem đến lúc mua?</h3>
                  <p className="text-xs text-slate-500 mb-4">Giúp hiểu chu kỳ cân nhắc mua sắm để lên lịch chiến dịch khuyến mãi toàn sàn</p>
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={timeToPurchase}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Số đơn hàng" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 3: PHÂN KHÚC RFM 5x5 & COHORT GIỮ CHÂN
             ================================================================= */}
          {activeTab === 'rfm' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h2 className="text-sm font-bold text-slate-900">Nhóm khách nào đóng góp tỷ trọng đơn &amp; chi tiêu lớn nhất?</h2>
                  <p className="text-xs text-slate-500 mb-4">Đối chiếu % số lượng khách hàng với % đóng góp doanh thu</p>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={rfmSegments} layout="vertical" margin={{ left: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis type="number" unit="%" tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="segment" width={150} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val: any) => `${val}%`} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="percentage" name="% Số khách" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                        <Bar dataKey="revenueSharePct" name="% Doanh thu" fill="#10b981" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Lưới RFM 5x5 */}
                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                  <h2 className="text-sm font-bold text-slate-900">Bản đồ phân bố RFM 5×5 (Gần nhất × Tần suất)</h2>
                  <p className="text-xs text-slate-500">Trục ngang: Recency (1: lâu &rarr; 5: mới mua) • Trục dọc: Frequency (1 &rarr; 5+ đơn)</p>
                  <div className="space-y-1.5">
                    {rfmGrid.map((row: any[], rIdx: number) => (
                      <div key={rIdx} className="grid grid-cols-6 gap-1.5 items-center text-[11px]">
                        <div className="font-mono font-semibold text-slate-500 text-right pr-2">F={5 - rIdx}</div>
                        {row.map((cell: any) => {
                          const intensity = Math.min(0.9, cell.count > 0 ? 0.2 + cell.count * 0.15 : 0.05);
                          return (
                            <div
                              key={`${cell.r}-${cell.f}`}
                              title={`R=${cell.r}, F=${cell.f}: ${cell.count} khách`}
                              style={{ backgroundColor: cell.count > 0 ? `rgba(16, 185, 129, ${intensity})` : '#f8fafc' }}
                              className={`h-10 rounded-lg border border-slate-200 flex items-center justify-center font-mono font-bold ${
                                cell.count > 0 ? 'text-slate-900' : 'text-slate-300'
                              }`}
                            >
                              {cell.count}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                    <div className="grid grid-cols-6 gap-1.5 text-[11px] font-mono text-slate-500 text-center pt-1">
                      <div />
                      <div>R=1</div><div>R=2</div><div>R=3</div><div>R=4</div><div>R=5</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Thẻ phân khúc bấm xổ danh sách khách + Xuất CSV */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {rfmSegments.map((seg: any) => {
                  const isOpen = expandedSegment === seg.segment;
                  return (
                    <div key={seg.segment} className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-slate-900">{seg.segment}</span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white" style={{ backgroundColor: seg.color }}>
                          {seg.percentage}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <div className="text-xl font-bold font-mono text-slate-900">{seg.count} khách</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Chi tiêu TB: {Number(seg.avgOrderValue || 0).toLocaleString('vi-VN')} ₫
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500">{seg.description}</p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          onClick={() => setExpandedSegment(isOpen ? null : seg.segment)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          {isOpen ? 'Thu gọn DS' : `Xem khách (${seg.customers?.length || 0})`}
                        </button>
                        <button
                          onClick={() =>
                            exportCsv(
                              `rfm-${seg.segment}.csv`,
                              ['User ID', 'Khách hàng', 'Số đơn', 'Tổng chi tiêu (VNĐ)', 'Mua gần nhất'],
                              (seg.customers || []).map((c: any) => [c.userId, c.maskedName, c.ordersCount, c.totalSpent, c.lastOrderAt || ''])
                            )
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Xuất DS
                        </button>
                      </div>
                      {isOpen && (
                        <div className="mt-2 border-t border-slate-100 pt-2 space-y-1.5 max-h-40 overflow-y-auto text-[11px]">
                          {(seg.customers || []).length > 0 ? (
                            seg.customers.map((c: any) => (
                              <div key={c.userId} className="flex items-center justify-between text-slate-700">
                                <span className="font-mono">{c.maskedName}</span>
                                <span className="font-mono">{c.ordersCount}đ • {Number(c.totalSpent).toLocaleString('vi-VN')}₫</span>
                              </div>
                            ))
                          ) : (
                            <span className="text-slate-400">Chưa có khách trong nhóm này.</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Cohort Retention Heatmap */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                <h2 className="text-sm font-bold text-slate-900">Tỷ lệ khách quay lại mua tiếp theo từng tháng (Cohort Retention)</h2>
                {cohorts.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-center text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 text-left">Tháng mua đầu</th>
                          <th className="py-2">Số khách</th>
                          <th className="py-2">Tháng 0</th>
                          <th className="py-2">+1 tháng</th>
                          <th className="py-2">+2 tháng</th>
                          <th className="py-2">+3 tháng</th>
                          <th className="py-2">+4 tháng</th>
                          <th className="py-2">+5 tháng</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {cohorts.map((c: any) => (
                          <tr key={c.cohort}>
                            <td className="py-2 text-left font-mono font-bold text-slate-900">{c.cohort}</td>
                            <td className="py-2 font-mono">{c.size}</td>
                            {c.retention.map((pctVal: number, mIdx: number) => (
                              <td
                                key={mIdx}
                                style={{ backgroundColor: pctVal > 0 ? `rgba(37, 99, 235, ${Math.max(0.1, pctVal / 100)})` : undefined }}
                                className={`py-2 font-mono font-semibold ${pctVal >= 50 ? 'text-white' : 'text-slate-700'}`}
                              >
                                {pctVal}%
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Chưa đủ dữ liệu đa tháng để lập bảng giữ chân Cohort.</p>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 4: KHUNG GIỜ (7x24 HEATMAP + NGÀY THƯỜNG VS CUỐI TUẦN) & GIỎ BỎ QUÊN
             ================================================================= */}
          {activeTab === 'hourly' && (
            <div className="space-y-6">
              {/* 7x24 Heatmap */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Bản đồ nhiệt Thứ × Giờ: Khung giờ nào chốt đơn mạnh nhất?</h2>
                    <p className="text-xs text-slate-500">
                      Gợi ý đặt Flash Sale (Top 3 giờ vàng UTC+7):{' '}
                      <strong className="text-amber-700">{(summary.top3GoldenHours || ['20:00']).join(' • ')}</strong>
                    </p>
                  </div>
                  <div className="p-1 rounded-xl border border-slate-200 bg-slate-100 flex items-center text-xs font-semibold">
                    {([
                      ['views', 'Lượt xem'],
                      ['orders', 'Đơn hàng'],
                      ['conversionRate', 'Chuyển đổi %'],
                    ] as [HeatmapMetric, string][]).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setHeatmapMetric(key)}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                          heatmapMetric === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <div className="min-w-[720px] space-y-1">
                    <div className="grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 text-[10px] font-mono text-slate-400 text-center">
                      <div />
                      {Array.from({ length: 24 }, (_, h) => (
                        <div key={h}>{String(h).padStart(2, '0')}</div>
                      ))}
                    </div>
                    {heatmapGrid.map((row: any) => (
                      <div key={row.dayIdx} className="grid grid-cols-[44px_repeat(24,minmax(0,1fr))] gap-1 items-center">
                        <div className="text-[11px] font-bold text-slate-600">{row.dayLabel}</div>
                        {(row.hours || []).map((cell: any, h: number) => {
                          const val = Number(cell[heatmapMetric]) || 0;
                          const alpha = val > 0 ? Math.max(0.15, Math.min(0.95, val / heatmapMax)) : 0.04;
                          const rgb = heatmapMetric === 'orders' ? '16, 185, 129' : heatmapMetric === 'conversionRate' ? '245, 158, 11' : '37, 99, 235';
                          return (
                            <div
                              key={h}
                              title={`${row.dayLabel} ${String(h).padStart(2, '0')}:00 — Xem: ${cell.views}, Đơn: ${cell.orders}, CR: ${cell.conversionRate}%`}
                              onClick={() =>
                                setDrillDownItem({
                                  title: `${row.dayLabel} lúc ${String(h).padStart(2, '0')}:00`,
                                  rows: [
                                    ['Lượt xem sản phẩm', cell.views],
                                    ['Đơn đặt hàng', cell.orders],
                                    ['Tỷ lệ chuyển đổi', `${cell.conversionRate}%`],
                                  ],
                                })
                              }
                              style={{ backgroundColor: `rgba(${rgb}, ${alpha})` }}
                              className={`h-7 rounded-sm flex items-center justify-center text-[10px] font-mono cursor-pointer ${
                                alpha > 0.55 ? 'text-white font-bold' : 'text-slate-700'
                              }`}
                            >
                              {val > 0 ? val : ''}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Biểu đồ đường 24h: Lượt xem vs Lượt mua (1 trục) + Ngày thường vs Cuối tuần */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">Lượt xem và Lượt mua chênh nhau theo giờ ra sao?</h3>
                  <p className="text-xs text-slate-500 mb-4">Cùng 1 trục tung — giờ có đường xanh dương cao mà xanh lá thấp là giờ nên đẩy voucher</p>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={hourlyBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Line type="monotone" dataKey="views" name="Lượt xem" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 2.5 }} />
                        <Line type="monotone" dataKey="checkouts" name="Lượt mua (Đơn)" stroke="#10b981" strokeWidth={2.5} dot={{ r: 2.5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs">
                  <h3 className="text-sm font-bold text-slate-900">Ngày thường và Cuối tuần mua sắm khác nhau thế nào?</h3>
                  <p className="text-xs text-slate-500 mb-4">So sánh số đơn đặt hàng giữa Thứ 2–6 và Thứ 7–CN</p>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={hourlyBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Line type="monotone" dataKey="weekdayOrders" name="Đơn ngày thường" stroke="#6366f1" strokeWidth={2.5} dot={false} />
                        <Line type="monotone" dataKey="weekendOrders" name="Đơn cuối tuần" stroke="#f59e0b" strokeWidth={2.5} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 5: SẢN PHẨM & CẶP MUA KÈM (COMBO)
             ================================================================= */}
          {activeTab === 'products' && (
            <div className="space-y-6">
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Sản phẩm nào cần tối ưu hoặc đẩy tồn kho?</h2>
                    <p className="text-xs text-slate-500">Lọc nhanh nhóm sản phẩm cần sửa giá/ảnh, tặng voucher hoặc báo nhà bán nhập hàng</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      ['lowConversion', 'Xem nhiều ít mua'],
                      ['highWishlistNoBuy', 'Nhiều yêu thích'],
                      ['outOfStockHot', 'Hết hàng vẫn xem nhiều'],
                      ['allTop', 'Tất cả Top xem'],
                    ] as [ProductFilterPill, string][]).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setProductPill(key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                          productPill === key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {label} ({(productInsights[key] || []).length})
                      </button>
                    ))}
                  </div>
                </div>

                {(productInsights[productPill] || []).length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-3">Sản phẩm</th>
                          <th className="py-2 pr-3">Danh mục</th>
                          <th className="py-2 pr-3 text-right">Giá</th>
                          <th className="py-2 pr-3 text-right">Lượt xem</th>
                          <th className="py-2 pr-3 text-right">Đã bán</th>
                          <th className="py-2 pr-3 text-right">Yêu thích</th>
                          <th className="py-2 text-right">Tồn kho</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(productInsights[productPill] || []).map((p: any) => (
                          <tr key={p.id}>
                            <td className="py-2.5 pr-3 font-semibold text-slate-900 max-w-xs truncate">{p.name}</td>
                            <td className="py-2.5 pr-3 text-slate-500">{p.category}</td>
                            <td className="py-2.5 pr-3 text-right font-mono">{Number(p.price).toLocaleString('vi-VN')} ₫</td>
                            <td className="py-2.5 pr-3 text-right font-mono">{p.views}</td>
                            <td className="py-2.5 pr-3 text-right font-mono">{p.sold} ({p.conversionRate}%)</td>
                            <td className="py-2.5 pr-3 text-right font-mono text-rose-600">{p.wishlists}</td>
                            <td className={`py-2.5 text-right font-mono font-bold ${p.stock <= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {p.stock}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Chưa có sản phẩm nào khớp điều kiện lọc này.</p>
                )}
              </div>

              {/* Cặp sản phẩm hay mua cùng nhau */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-slate-900">Cặp sản phẩm hay được mua cùng nhau (Gợi ý tạo Combo)</h3>
                {(productInsights.coPurchasePairs || []).length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {productInsights.coPurchasePairs.map((pair: any, idx: number) => (
                      <div key={idx} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-slate-900 truncate">{pair.productAName}</div>
                          <div className="text-slate-500 truncate">+ {pair.productBName}</div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-mono font-bold shrink-0">
                          {pair.affinityScore}% đi kèm
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Chưa có dữ liệu cặp sản phẩm mua kèm (đợi cron 02:00 AM tổng hợp đơn hàng).</p>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              TAB 6: CẢNH BÁO GIAN LẬN / SEEDING + MẠNG LƯỚI + TRẠNG THÁI XỬ LÝ
             ================================================================= */}
          {activeTab === 'fraud' && (
            <div className="space-y-6">
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Sparkles size={18} className="text-rose-600" />
                    Cảnh báo Hành vi Bất thường &amp; Nghi vấn Seeding Đơn ảo
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Rà soát các nhóm tài khoản tương tác &amp; mua lặp lại giống nhau bất thường trên cùng sản phẩm
                    {fraudData?.updatedAt ? ` • Quét gần nhất: ${new Date(fraudData.updatedAt).toLocaleString('vi-VN')}` : ''}
                  </p>
                </div>
                <button
                  onClick={handleRefreshFraud}
                  disabled={refreshingFraud}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={14} className={refreshingFraud ? 'animate-spin' : ''} />
                  {refreshingFraud ? 'Đang cập nhật...' : 'Cập nhật kết quả quét'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="text-xs text-slate-500">Tài khoản đã rà soát</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 font-mono">{fraudData?.numUsers ?? 0}</div>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="text-xs text-slate-500">Sản phẩm trong phạm vi quét</div>
                  <div className="text-xl font-bold text-slate-900 mt-1 font-mono">{fraudData?.numItems ?? 0}</div>
                </div>
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="text-xs text-slate-500">Nhóm tài khoản cần kiểm tra</div>
                  <div className="text-xl font-bold text-rose-600 mt-1 font-mono">{fraudData?.fraudClusters?.length ?? 0}</div>
                </div>
              </div>

              {/* Đồ thị trực quan mạng lưới nhóm nghi vấn */}
              {Array.isArray(fraudData?.fraudClusters) && fraudData.fraudClusters.length > 0 && (
                <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Sơ đồ kết nối nhóm tài khoản – sản phẩm nghi vấn</h3>
                      <p className="text-xs text-slate-500">Nút đỏ: Tài khoản nghi vấn • Nút cam: Sản phẩm bị tác động (bấm nút để xem chi tiết)</p>
                    </div>
                    {selectedGraphNode && (
                      <span className="px-3 py-1 rounded-lg bg-slate-100 text-xs font-mono text-slate-800">
                        Đang chọn: {selectedGraphNode.type === 'user' ? `Tài khoản #${selectedGraphNode.id}` : `Sản phẩm #${selectedGraphNode.id}`} ({selectedGraphNode.clusterId})
                      </span>
                    )}
                  </div>
                  <svg viewBox="0 0 760 220" className="w-full h-56 bg-slate-50 rounded-xl border border-slate-100">
                    {fraudData.fraudClusters.slice(0, 2).map((cluster: any, cIdx: number) => {
                      const offsetX = cIdx * 380;
                      const users = (cluster.userIds || []).slice(0, 5);
                      const prods = (cluster.targetProductIds || []).slice(0, 4);
                      return (
                        <g key={cluster.clusterId}>
                          <text x={offsetX + 18} y={24} fontSize="11" fontWeight="bold" fill="#0f172a">
                            {cluster.clusterId} ({cluster.memberCount} TK)
                          </text>
                          {users.map((uid: number, uIdx: number) =>
                            prods.map((pid: number, pIdx: number) => (
                              <line
                                key={`${uid}-${pid}`}
                                x1={offsetX + 80}
                                y1={52 + uIdx * 36}
                                x2={offsetX + 270}
                                y2={62 + pIdx * 42}
                                stroke="#fda4af"
                                strokeWidth="1.5"
                              />
                            ))
                          )}
                          {users.map((uid: number, uIdx: number) => (
                            <g
                              key={`u-${uid}`}
                              className="cursor-pointer"
                              onClick={() => setSelectedGraphNode({ type: 'user', id: uid, clusterId: cluster.clusterId })}
                            >
                              <circle cx={offsetX + 80} cy={52 + uIdx * 36} r="13" fill="#e11d48" />
                              <text x={offsetX + 80} y={56 + uIdx * 36} fontSize="9" fill="#fff" textAnchor="middle" fontWeight="bold">
                                U{uid}
                              </text>
                            </g>
                          ))}
                          {prods.map((pid: number, pIdx: number) => (
                            <g
                              key={`p-${pid}`}
                              className="cursor-pointer"
                              onClick={() => setSelectedGraphNode({ type: 'product', id: pid, clusterId: cluster.clusterId })}
                            >
                              <rect x={offsetX + 252} y={48 + pIdx * 42} width="46" height="26" rx="6" fill="#f59e0b" />
                              <text x={offsetX + 275} y={65 + pIdx * 42} fontSize="9" fill="#fff" textAnchor="middle" fontWeight="bold">
                                SP{pid}
                              </text>
                            </g>
                          ))}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}

              {/* Bảng kèm quy trình xử lý trạng thái */}
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Danh sách nhóm tài khoản nghi vấn &amp; Trạng thái xử lý</h3>
                  <div className="flex items-center gap-1.5 text-xs">
                    {(['ALL', 'Mới', 'Đang kiểm tra', 'Đã khóa', 'Báo nhầm'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setFraudFilter(st)}
                        className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                          fraudFilter === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {st === 'ALL' ? 'Tất cả' : st}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredFraudClusters.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-4">Mã cảnh báo</th>
                          <th className="py-2 pr-4">Số TK</th>
                          <th className="py-2 pr-4">Mức nghi ngờ</th>
                          <th className="py-2 pr-4">ID tài khoản liên quan</th>
                          <th className="py-2 pr-4">ID sản phẩm bị tác động</th>
                          <th className="py-2">Trạng thái xử lý</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredFraudClusters.map((c: any) => {
                          const status = fraudStatusMap[c.clusterId] || 'Mới';
                          return (
                            <tr key={c.clusterId}>
                              <td className="py-2.5 pr-4 font-mono font-bold text-slate-900">{c.clusterId}</td>
                              <td className="py-2.5 pr-4 font-mono">{c.memberCount} TK</td>
                              <td className="py-2.5 pr-4">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    c.riskLevel === 'HIGH' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                                  }`}
                                >
                                  {c.riskLevel === 'HIGH' ? 'Rất cao' : 'Cần theo dõi'} ({c.riskScore}/100)
                                </span>
                              </td>
                              <td className="py-2.5 pr-4 font-mono text-slate-600">{(c.userIds || []).slice(0, 8).join(', ')}</td>
                              <td className="py-2.5 pr-4 font-mono text-slate-600">{(c.targetProductIds || []).slice(0, 6).join(', ')}</td>
                              <td className="py-2.5">
                                <select
                                  value={status}
                                  onChange={(e) => {
                                    const next = e.target.value as FraudStatus;
                                    setFraudStatusMap((prev) => ({ ...prev, [c.clusterId]: next }));
                                    notify(`Đã chuyển ${c.clusterId} sang trạng thái "${next}".`);
                                  }}
                                  className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700"
                                >
                                  <option value="Mới">Mới</option>
                                  <option value="Đang kiểm tra">Đang kiểm tra</option>
                                  <option value="Đã khóa">Đã khóa</option>
                                  <option value="Báo nhầm">Báo nhầm</option>
                                </select>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Không có cảnh báo nào ở trạng thái này.</p>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default App;
