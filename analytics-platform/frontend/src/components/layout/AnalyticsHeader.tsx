import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  ChevronDown,
  ExternalLink,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import {
  TIME_RANGE_LABELS,
  type AdminUserInfo,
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
  loadingData: boolean;
  onRefresh: () => void;
  showTimeRange?: boolean;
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
  loadingData,
  onRefresh,
  showTimeRange = true,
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
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 lg:px-7 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-600"
          >
            <Menu size={18} />
          </button>
          <h1 className="text-sm font-bold text-slate-900 truncate">{tabTitle}</h1>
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
            {isLiveConnected ? freshnessTime : 'Mất kết nối'}
          </span>

          {showTimeRange && (
            <>
              <div className="p-1 rounded-xl border border-slate-200 bg-slate-100 flex items-center text-xs font-semibold">
                {(['today', '7d', '30d', '90d'] as TimeRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onChangeTimeRange(r)}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      timeRange === r ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {TIME_RANGE_LABELS[r]}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onRefresh}
                title="Làm mới dữ liệu"
                className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
              >
                <RefreshCw size={14} className={loadingData ? 'animate-spin' : ''} />
              </button>
            </>
          )}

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
    </header>
  );
};
