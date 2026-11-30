export type TimeRange = 'today' | '7d' | '30d' | '90d';

export type ActiveTab = 'overview' | 'funnel' | 'rfm' | 'hourly' | 'products' | 'fraud';

export type FraudStatus = 'Mới' | 'Đang kiểm tra' | 'Đã khóa' | 'Báo nhầm';

export type ProductFilterPill = 'allTop' | 'lowConversion' | 'highWishlistNoBuy' | 'outOfStockHot';

export type HeatmapMetric = 'views' | 'orders' | 'conversionRate';

export interface AdminUserInfo {
  email: string;
  role: string;
}

export interface DrillDownData {
  title: string;
  rows: [string, string | number][];
}

export interface FilterOptionItem {
  id: number | string;
  name: string;
}

export const TIME_RANGE_LABELS: Record<TimeRange, string> = {
  today: 'Hôm nay',
  '7d': '7 ngày',
  '30d': '30 ngày',
  '90d': '90 ngày',
};
