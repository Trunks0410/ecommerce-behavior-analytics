import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  LogOut,
  Filter,
  X,
  RefreshCw,
} from 'lucide-react';
import {
  TIME_RANGE_LABELS,
  type AdminUserInfo,
  type FilterOptionItem,
  type TimeRange,
} from '../../types/analytics.types';

interface AnalyticsHeaderProps {
  tabTitle: string;
  isLiveConnected: boolean;
  freshnessTime: string;
  dataError: string | null;
  timeRange: TimeRange;
  onChangeTimeRange: (range: TimeRange) => void;
  adminUser: AdminUserInfo | null;
  onGoToMainAdmin: () => void;
  onLogout: () => void;
  onOpenMobileMenu: () => void;
  categories: FilterOptionItem[];
  shops: FilterOptionItem[];
  selectedCategoryId: string;
  selectedShopId: string;
  onChangeCategory: (id: string) => void;
  onChangeShop: (id: string) => void;
  onClearFilters: () => void;
  loadingData: boolean;
  onRefresh: () => void;
}

export const AnalyticsHeader: React.FC<AnalyticsHeaderProps> = ({
  tabTitle,
  isLiveConnected,
  freshnessTime,
  dataError,
  timeRange,
  onChangeTimeRange,
  adminUser,
  onGoToMainAdmin,
  onLogout,
  onOpenMobileMenu,
  categories,
  shops,
  selectedCategoryId,
  selectedShopId,
  onChangeCategory,
  onChangeShop,
  onClearFilters,
  loadingData,
  onRefresh,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 lg:px-7 py-3 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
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
          <span
            title={dataError || 'Dữ liệu chuẩn múi giờ Asia/Ho_Chi_Minh (UTC+7)'}
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
              isLiveConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isLiveConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
              }`}
            />
            {isLiveConnected ? `Cập nhật ${freshnessTime} (UTC+7)` : 'Chưa kết nối DB'}
          </span>

          <div className="p-1 rounded-xl border border-slate-200 bg-slate-100 flex items-center text-xs font-semibold">
            {(['today', '7d', '30d', '90d'] as TimeRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onChangeTimeRange(r)}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  timeRange === r ? 'bg-[#F97316] text-white shadow-xs' : 'text-slate-600 hover:text-[#1E293B]'
                }`}
              >
                {TIME_RANGE_LABELS[r]}
              </button>
            ))}
          </div>

          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold cursor-pointer"
            >
              <span className="max-w-[130px] truncate hidden sm:inline">{adminUser?.email}</span>
              <ChevronDown size={14} className="text-slate-400" />
            </button>
            {dropdownOpen && (
              <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onGoToMainAdmin();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <ExternalLink size={14} /> Trang Admin chính
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onLogout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <LogOut size={14} /> Đăng xuất
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 text-xs">
        <span className="inline-flex items-center gap-1 text-slate-500 font-semibold">
          <Filter size={13} /> Bộ lọc toàn cục:
        </span>
        <select
          value={selectedCategoryId}
          onChange={(e) => onChangeCategory(e.target.value)}
          className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700"
        >
          <option value="">Tất cả danh mục</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={selectedShopId}
          onChange={(e) => onChangeShop(e.target.value)}
          className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700"
        >
          <option value="">Tất cả gian hàng</option>
          {shops.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>

        {(selectedCategoryId || selectedShopId) && (
          <button
            type="button"
            onClick={onClearFilters}
            className="px-2.5 py-1 rounded-full bg-[#1E293B] hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            Xóa bộ lọc <X size={12} />
          </button>
        )}

        <button
          type="button"
          onClick={onRefresh}
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
        >
          <RefreshCw size={12} className={loadingData ? 'animate-spin' : ''} /> Làm mới
        </button>
      </div>
    </header>
  );
};
