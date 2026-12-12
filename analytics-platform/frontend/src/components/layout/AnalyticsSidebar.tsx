import React from 'react';
import {
  LayoutDashboard,
  Filter,
  Users,
  Clock,
  ShoppingBag,
  ShieldAlert,
  CalendarClock,
  SlidersHorizontal,
  BarChart3,
  ExternalLink,
  X,
} from 'lucide-react';
import type { ActiveTab } from '../../types/analytics.types';

export interface NavItem {
  id: ActiveTab;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

export function buildNavItems(fraudAlertCount = 0, failedCronCount = 0): NavItem[] {
  return [
    { id: 'overview', label: 'Tổng quan hành vi', icon: <LayoutDashboard size={18} /> },
    { id: 'funnel', label: 'Hành trình chuyển đổi', icon: <Filter size={18} /> },
    { id: 'rfm', label: 'Giữ chân & Rời bỏ', icon: <Users size={18} /> },
    { id: 'hourly', label: 'Khung giờ vàng', icon: <Clock size={18} /> },
    { id: 'products', label: 'Sản phẩm & Combo', icon: <ShoppingBag size={18} /> },
    {
      id: 'fraud',
      label: 'Cảnh báo gian lận',
      icon: <ShieldAlert size={18} />,
      badge: fraudAlertCount,
    },
    {
      id: 'scheduler',
      label: 'Lịch chạy tác vụ',
      icon: <CalendarClock size={18} />,
      badge: failedCronCount,
    },
    {
      id: 'rec_config',
      label: 'Cấu hình gợi ý',
      icon: <SlidersHorizontal size={18} />,
    },
  ];
}

interface AnalyticsSidebarProps {
  navItems: NavItem[];
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onGoToMainAdmin: () => void;
}

export const AnalyticsSidebar: React.FC<AnalyticsSidebarProps> = ({
  navItems,
  activeTab,
  onSelectTab,
  isMobileOpen,
  onCloseMobile,
  onGoToMainAdmin,
}) => (
  <>
    <aside className="hidden lg:flex w-72 shrink-0 bg-[#1E293B] text-white border-r border-slate-800 flex-col">
      <div className="p-5 border-b border-slate-700/70 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#F97316] text-white flex items-center justify-center shadow-xs">
          <BarChart3 size={18} />
        </div>
        <div>
          <div className="text-base font-bold text-white">MeeMart Analytics</div>
          <div className="text-xs text-slate-300">Phân tích hành vi &amp; gợi ý</div>
        </div>
      </div>
      <nav className="p-3 space-y-1.5 flex-1">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              activeTab === item.id
                ? 'bg-[#F97316] text-white shadow-sm'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              {item.icon}
              <span>{item.label}</span>
            </span>
            {item.badge !== undefined && item.badge > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-500 text-white">
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="p-3 border-t border-slate-700/70">
        <button
          type="button"
          onClick={onGoToMainAdmin}
          className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-200 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
        >
          <span>Về trang Admin chính</span>
          <ExternalLink size={14} />
        </button>
      </div>
    </aside>

    {isMobileOpen && (
      <div className="fixed inset-0 z-50 lg:hidden flex">
        <div className="fixed inset-0 bg-slate-900/50" onClick={onCloseMobile} />
        <div className="relative w-64 bg-[#1E293B] text-white h-full p-4 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-slate-700/70">
            <span className="font-bold text-sm text-white">MeeMart Analytics</span>
            <button type="button" onClick={onCloseMobile} className="p-1 text-slate-300 hover:text-white">
              <X size={18} />
            </button>
          </div>
          <nav className="mt-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                  activeTab === item.id ? 'bg-[#F97316] text-white' : 'text-slate-300 hover:bg-white/10'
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
  </>
);
