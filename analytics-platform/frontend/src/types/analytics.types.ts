export type TimeRange = 'today' | '7d' | '30d' | '90d';

export type ActiveTab =
  | 'overview'
  | 'funnel'
  | 'rfm'
  | 'hourly'
  | 'products'
  | 'fraud'
  | 'scheduler'
  | 'rec_config';

export type FraudStatus = 'Mới' | 'Đang kiểm tra' | 'Đã khóa' | 'Báo nhầm';

export type ProductFilterPill = 'allTop' | 'lowConversion' | 'highWishlistNoBuy' | 'outOfStockHot';

export type HeatmapMetric = 'views' | 'orders' | 'conversionRate';

export type CronRecordStatusMode = 'all' | 'failed_only' | 'success_only';
export type CronRetentionScope = 'global' | 'per_job';
export type CronRunStatus = 'idle' | 'running' | 'success' | 'failed' | 'skipped';

export interface CronJobItem {
  id: string;
  name: string;
  description: string;
  category: string;
  cronExpression: string;
  defaultCronExpression: string;
  enabled: boolean;
  skipIfNoChange: boolean;
  minNewEvents: number;
  lastSyncedAt: string | null;
  isScheduled: boolean;
  isRunning: boolean;
  lastRunAt: string | null;
  lastStatus: CronRunStatus;
  lastDurationMs: number | null;
  lastTrigger: 'auto' | 'manual' | null;
  lastSummary: string | null;
  lastError: string | null;
}

export interface CronRunHistoryItem {
  id: string;
  jobId: string;
  jobName: string;
  trigger: 'auto' | 'manual';
  triggeredBy: string;
  status: 'success' | 'failed' | 'skipped';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  summary: string | null;
  error: string | null;
}

export interface CronHistoryConfig {
  maxHistory: number;
  recordStatuses: CronRecordStatusMode;
  retentionScope: CronRetentionScope;
}

export interface CronSchedulerSnapshot {
  schedulerActive: boolean;
  timezone: string;
  jobs: CronJobItem[];
  historyConfig: CronHistoryConfig;
  totalHistoryCount: number;
  history: CronRunHistoryItem[];
}

export interface RecommendationEventWeights {
  view_item: number;
  click_item: number;
  wishlist: number;
  add_to_cart: number;
  purchase: number;
}

export interface RecommendationBlendWeights {
  cosine: number;
  gnn: number;
  coPurchase: number;
}

export interface RecommendationConfigData {
  eventWeights: RecommendationEventWeights;
  emaGamma: number;
  timeDecayLambda: number;
  blendWeights: RecommendationBlendWeights;
  defaults?: {
    eventWeights: RecommendationEventWeights;
    emaGamma: number;
    timeDecayLambda: number;
    blendWeights: RecommendationBlendWeights;
  };
  updatedAt: string | null;
}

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
