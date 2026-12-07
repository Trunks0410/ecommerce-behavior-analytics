import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  Save,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';
import type {
  CronHistoryConfig,
  CronJobItem,
  CronRecordStatusMode,
  CronRetentionScope,
  CronSchedulerSnapshot,
} from '../../types/analytics.types';

interface SchedulerTabProps {
  authToken: string;
  snapshot: CronSchedulerSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSnapshotChange: (snapshot: CronSchedulerSnapshot) => void;
  onGnnSynced: () => Promise<void>;
  onNotify: (msg: string) => void;
}

type ScheduleMode =
  | 'interval_minutes'
  | 'interval_hours'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'custom';

interface ScheduleDraft {
  mode: ScheduleMode;
  everyMinutes: number;
  everyHours: number;
  hour: number;
  minute: number;
  weekdays: number[]; // 0=CN, 1=T2 ... 6=T7
  dayOfMonth: number; // 1..31
  customCron: string;
}

const WEEKDAYS = [
  { value: 1, short: 'T2', full: 'Thứ 2' },
  { value: 2, short: 'T3', full: 'Thứ 3' },
  { value: 3, short: 'T4', full: 'Thứ 4' },
  { value: 4, short: 'T5', full: 'Thứ 5' },
  { value: 5, short: 'T6', full: 'Thứ 6' },
  { value: 6, short: 'T7', full: 'Thứ 7' },
  { value: 0, short: 'CN', full: 'Chủ nhật' },
];

const CATEGORY_META: Record<string, { label: string; className: string }> = {
  operations: { label: 'Vận hành đơn', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  recommendation: { label: 'Gợi ý mua kèm', className: 'bg-violet-50 text-violet-700 border-violet-200' },
  ai_graph: { label: 'Đồ thị GNN & AI', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

function parseCronToDraft(expr: string): ScheduleDraft {
  const trimmed = (expr || '').trim();
  const base: ScheduleDraft = {
    mode: 'daily',
    everyMinutes: 5,
    everyHours: 1,
    hour: 2,
    minute: 0,
    weekdays: [1, 3, 5],
    dayOfMonth: 1,
    customCron: trimmed,
  };

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return { ...base, mode: 'custom' };
  }
  const [minPart, hourPart, domPart, monPart, dowPart] = parts;

  if (monPart !== '*') {
    return { ...base, mode: 'custom' };
  }

  // */N * * * *
  if (/^\*\/\d+$/.test(minPart) && hourPart === '*' && domPart === '*' && dowPart === '*') {
    const n = Number(minPart.slice(2));
    if (n >= 1 && n <= 59) {
      return { ...base, mode: 'interval_minutes', everyMinutes: n };
    }
  }

  // M */N * * *  hoặc  M * * * * (mỗi 1 giờ)
  if (/^\d+$/.test(minPart) && (hourPart === '*' || /^\*\/\d+$/.test(hourPart)) && domPart === '*' && dowPart === '*') {
    const m = Number(minPart);
    const h = hourPart === '*' ? 1 : Number(hourPart.slice(2));
    if (m >= 0 && m <= 59 && h >= 1 && h <= 23) {
      return { ...base, mode: 'interval_hours', minute: m, everyHours: h };
    }
  }

  // M H * * * (Hằng ngày)
  if (/^\d+$/.test(minPart) && /^\d+$/.test(hourPart) && domPart === '*' && dowPart === '*') {
    const m = Number(minPart);
    const h = Number(hourPart);
    if (m >= 0 && m <= 59 && h >= 0 && h <= 23) {
      return { ...base, mode: 'daily', hour: h, minute: m };
    }
  }

  // M H * * 1,3,5 (Hằng tuần)
  if (/^\d+$/.test(minPart) && /^\d+$/.test(hourPart) && domPart === '*' && /^([0-7])(,([0-7]))*$/.test(dowPart)) {
    const m = Number(minPart);
    const h = Number(hourPart);
    const days = Array.from(new Set(dowPart.split(',').map((d) => Number(d) % 7)));
    if (m >= 0 && m <= 59 && h >= 0 && h <= 23 && days.length > 0) {
      return { ...base, mode: 'weekly', hour: h, minute: m, weekdays: days };
    }
  }

  // M H D * * (Hằng tháng)
  if (/^\d+$/.test(minPart) && /^\d+$/.test(hourPart) && /^\d+$/.test(domPart) && dowPart === '*') {
    const m = Number(minPart);
    const h = Number(hourPart);
    const d = Number(domPart);
    if (m >= 0 && m <= 59 && h >= 0 && h <= 23 && d >= 1 && d <= 31) {
      return { ...base, mode: 'monthly', hour: h, minute: m, dayOfMonth: d };
    }
  }

  return { ...base, mode: 'custom' };
}

function draftToCron(draft: ScheduleDraft): string {
  const m = Math.min(59, Math.max(0, Math.floor(Number(draft.minute) || 0)));
  const h = Math.min(23, Math.max(0, Math.floor(Number(draft.hour) || 0)));

  switch (draft.mode) {
    case 'interval_minutes': {
      const n = Math.min(59, Math.max(1, Math.floor(Number(draft.everyMinutes) || 1)));
      return `*/${n} * * * *`;
    }
    case 'interval_hours': {
      const n = Math.min(23, Math.max(1, Math.floor(Number(draft.everyHours) || 1)));
      return n === 1 ? `${m} * * * *` : `${m} */${n} * * *`;
    }
    case 'daily':
      return `${m} ${h} * * *`;
    case 'weekly': {
      const validDays = (draft.weekdays.length > 0 ? draft.weekdays : [1]).slice().sort((a, b) => {
        const order = [1, 2, 3, 4, 5, 6, 0];
        return order.indexOf(a) - order.indexOf(b);
      });
      return `${m} ${h} * * ${validDays.join(',')}`;
    }
    case 'monthly': {
      const d = Math.min(31, Math.max(1, Math.floor(Number(draft.dayOfMonth) || 1)));
      return `${m} ${h} ${d} * *`;
    }
    case 'custom':
    default:
      return draft.customCron.trim();
  }
}

function describeSchedule(draft: ScheduleDraft): string {
  const timeStr = `${pad2(draft.hour)}:${pad2(draft.minute)}`;
  switch (draft.mode) {
    case 'interval_minutes':
      return `Lặp lại mỗi ${Math.min(59, Math.max(1, draft.everyMinutes))} phút`;
    case 'interval_hours':
      return `Lặp lại mỗi ${Math.min(23, Math.max(1, draft.everyHours))} giờ (tại phút :${pad2(draft.minute)})`;
    case 'daily':
      return `Chạy hằng ngày lúc ${timeStr}`;
    case 'weekly': {
      const labels = WEEKDAYS.filter((w) => draft.weekdays.includes(w.value)).map((w) => w.full);
      if (labels.length === 7) return `Chạy hằng ngày lúc ${timeStr}`;
      return `Chạy hằng tuần lúc ${timeStr} vào ${labels.length > 0 ? labels.join(', ') : 'Thứ 2'}`;
    }
    case 'monthly':
      return `Chạy hằng tháng vào ngày ${draft.dayOfMonth} lúc ${timeStr}`;
    case 'custom':
    default:
      return `Chạy theo biểu thức tùy chỉnh: ${draft.customCron || '(trống)'}`;
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Chưa chạy';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(ms: number | null): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export const SchedulerTab: React.FC<SchedulerTabProps> = ({
  authToken,
  snapshot,
  loading,
  onRefresh,
  onSnapshotChange,
  onGnnSynced,
  onNotify,
}) => {
  const [scheduleDrafts, setScheduleDrafts] = useState<Record<string, ScheduleDraft>>({});
  const [minEventsDrafts, setMinEventsDrafts] = useState<Record<string, number>>({});
  const [busyJobIds, setBusyJobIds] = useState<Record<string, boolean>>({});
  const [savingJobIds, setSavingJobIds] = useState<Record<string, boolean>>({});

  const [maxHistoryDraft, setMaxHistoryDraft] = useState<number>(20);
  const [recordStatusesDraft, setRecordStatusesDraft] = useState<CronRecordStatusMode>('all');
  const [retentionScopeDraft, setRetentionScopeDraft] = useState<CronRetentionScope>('global');
  const [savingConfig, setSavingConfig] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);

  const [historyJobFilter, setHistoryJobFilter] = useState<string>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'success' | 'failed' | 'skipped'>('all');

  useEffect(() => {
    if (!snapshot) return;
    setScheduleDrafts((prev) => {
      const next = { ...prev };
      for (const job of snapshot.jobs) {
        if (!next[job.id]) {
          next[job.id] = parseCronToDraft(job.cronExpression);
        }
      }
      return next;
    });
    setMinEventsDrafts((prev) => {
      const next = { ...prev };
      for (const job of snapshot.jobs) {
        if (next[job.id] === undefined) {
          next[job.id] = job.minNewEvents ?? 1;
        }
      }
      return next;
    });
    setMaxHistoryDraft(snapshot.historyConfig.maxHistory);
    setRecordStatusesDraft(snapshot.historyConfig.recordStatuses);
    setRetentionScopeDraft(snapshot.historyConfig.retentionScope);
  }, [snapshot]);

  const jobs = useMemo(() => snapshot?.jobs || [], [snapshot]);
  const history = useMemo(() => snapshot?.history || [], [snapshot]);

  const filteredHistory = useMemo(
    () =>
      history.filter((item) => {
        if (historyJobFilter !== 'all' && item.jobId !== historyJobFilter) return false;
        if (historyStatusFilter !== 'all' && item.status !== historyStatusFilter) return false;
        return true;
      }),
    [history, historyJobFilter, historyStatusFilter]
  );

  const enabledCount = useMemo(() => jobs.filter((j) => j.enabled).length, [jobs]);
  const successCount = useMemo(() => history.filter((h) => h.status === 'success').length, [history]);
  const failedCount = useMemo(() => history.filter((h) => h.status === 'failed').length, [history]);

  const updateDraft = (jobId: string, updater: (cur: ScheduleDraft) => ScheduleDraft) => {
    setScheduleDrafts((prev) => {
      const job = jobs.find((j) => j.id === jobId);
      const cur = prev[jobId] || parseCronToDraft(job?.cronExpression || '0 2 * * *');
      const next = updater(cur);
      return { ...prev, [jobId]: next };
    });
  };

  const handleToggleEnabled = async (job: CronJobItem) => {
    setSavingJobIds((prev) => ({ ...prev, [job.id]: true }));
    try {
      const res = await analyticsService.updateCronJob(authToken, job.id, {
        enabled: !job.enabled,
      });
      const nextSnap = res.data?.data?.snapshot;
      if (nextSnap) onSnapshotChange(nextSnap);
      onNotify(`${!job.enabled ? 'Đã bật' : 'Đã tắt'} lập lịch tự động cho "${job.name}".`);
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể cập nhật trạng thái tác vụ.');
    } finally {
      setSavingJobIds((prev) => ({ ...prev, [job.id]: false }));
    }
  };

  const handleSaveSchedule = async (job: CronJobItem) => {
    const draft = scheduleDrafts[job.id] || parseCronToDraft(job.cronExpression);
    const expr = draftToCron(draft);
    const minNewEvents = Math.min(10000, Math.max(1, Number(minEventsDrafts[job.id] ?? job.minNewEvents) || 1));
    setSavingJobIds((prev) => ({ ...prev, [job.id]: true }));
    try {
      const res = await analyticsService.updateCronJob(authToken, job.id, {
        cronExpression: expr,
        minNewEvents,
      });
      const nextSnap = res.data?.data?.snapshot;
      if (nextSnap) {
        onSnapshotChange(nextSnap);
        setScheduleDrafts((prev) => ({ ...prev, [job.id]: parseCronToDraft(expr) }));
        setMinEventsDrafts((prev) => ({ ...prev, [job.id]: minNewEvents }));
      }
      onNotify(`Đã lưu cấu hình lịch cho "${job.name}".`);
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Biểu thức lịch không hợp lệ.');
    } finally {
      setSavingJobIds((prev) => ({ ...prev, [job.id]: false }));
    }
  };

  const handleToggleSkipIfNoChange = async (job: CronJobItem) => {
    setSavingJobIds((prev) => ({ ...prev, [job.id]: true }));
    try {
      const res = await analyticsService.updateCronJob(authToken, job.id, {
        skipIfNoChange: !job.skipIfNoChange,
      });
      const nextSnap = res.data?.data?.snapshot;
      if (nextSnap) onSnapshotChange(nextSnap);
      onNotify(
        !job.skipIfNoChange
          ? `Đã bật tự bỏ qua khi không có dữ liệu mới cho "${job.name}".`
          : `Đã tắt bỏ qua (luôn chạy theo lịch) cho "${job.name}".`
      );
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể cập nhật điều kiện chạy.');
    } finally {
      setSavingJobIds((prev) => ({ ...prev, [job.id]: false }));
    }
  };

  const handleManualRun = async (job: CronJobItem, force = false) => {
    setBusyJobIds((prev) => ({ ...prev, [job.id]: true }));
    try {
      const res = await analyticsService.runCronJob(authToken, job.id, force);
      const nextSnap = res.data?.data?.snapshot;
      if (nextSnap) onSnapshotChange(nextSnap);
      const runStatus = res.data?.data?.run?.status;
      if (runStatus === 'success') {
        onNotify(`Đã chạy xong "${job.name}" (${formatDuration(res.data?.data?.run?.durationMs)}).`);
        if (job.id === 'gnn_graph_sync') {
          await onGnnSynced();
        }
      } else if (runStatus === 'skipped') {
        onNotify(res.data?.data?.run?.summary || `Đã bỏ qua "${job.name}" do chưa có dữ liệu mới.`);
      } else {
        onNotify(`Tác vụ "${job.name}" thất bại: ${res.data?.data?.run?.error || 'Lỗi thực thi'}`);
      }
    } catch (err: any) {
      onNotify(err?.response?.data?.message || `Lỗi khi chạy thủ công "${job.name}".`);
    } finally {
      setBusyJobIds((prev) => ({ ...prev, [job.id]: false }));
    }
  };

  const handleSaveHistoryConfig = async () => {
    setSavingConfig(true);
    try {
      const payload: CronHistoryConfig = {
        maxHistory: Math.min(200, Math.max(1, Number(maxHistoryDraft) || 10)),
        recordStatuses: recordStatusesDraft,
        retentionScope: retentionScopeDraft,
      };
      const res = await analyticsService.updateCronHistoryConfig(authToken, payload);
      const nextSnap = res.data?.data?.snapshot;
      if (nextSnap) onSnapshotChange(nextSnap);
      onNotify(`Đã lưu cấu hình lịch sử (giữ tối đa ${payload.maxHistory} bản ghi).`);
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể lưu cấu hình lịch sử.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearHistory = async () => {
    setClearingHistory(true);
    try {
      const params: { jobId?: string; status?: string } = {};
      if (historyJobFilter !== 'all') params.jobId = historyJobFilter;
      if (historyStatusFilter !== 'all') params.status = historyStatusFilter;
      const res = await analyticsService.clearCronHistory(authToken, params);
      const nextSnap = res.data?.data?.snapshot;
      if (nextSnap) onSnapshotChange(nextSnap);
      onNotify(res.data?.message || 'Đã xóa lịch sử chạy.');
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể xóa lịch sử chạy.');
    } finally {
      setClearingHistory(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top KPI summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">Tác vụ đang bật</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">
              {enabledCount} / {jobs.length}
            </span>
            <span className="text-[11px] text-slate-500">UTC+7</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">Chạy thành công</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-600">{successCount}</span>
            <span className="text-[11px] text-slate-500">bản ghi</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">Chạy thất bại</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-rose-600">{failedCount}</span>
            <span className="text-[11px] text-slate-500">bản ghi</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs font-semibold text-slate-500">Giới hạn lưu lịch sử</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900">
              {snapshot?.historyConfig.maxHistory ?? 20}
            </span>
            <span className="text-[11px] text-slate-500">
              {snapshot?.historyConfig.retentionScope === 'per_job' ? 'lần / tác vụ' : 'lần gần nhất'}
            </span>
          </div>
        </div>
      </div>

      {/* Cronjobs Management Section */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900">Tác vụ định kỳ</h2>
          <button
            type="button"
            onClick={() => onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>

        {jobs.length === 0 && !loading ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            Chưa tải được danh sách cronjob. Kiểm tra kết nối tới Ecommerce Backend (:8080).
          </div>
        ) : (
          <div className="space-y-4">
            {jobs.map((job) => {
              const cat = CATEGORY_META[job.category] || {
                label: 'Hệ thống',
                className: 'bg-slate-100 text-slate-700 border-slate-200',
              };
              const isBusy = Boolean(busyJobIds[job.id]) || job.isRunning;
              const isSaving = Boolean(savingJobIds[job.id]);
              const draft = scheduleDrafts[job.id] || parseCronToDraft(job.cronExpression);
              const computedCron = draftToCron(draft);
              const minEventsDraft = minEventsDrafts[job.id] ?? job.minNewEvents ?? 1;
              const isExprChanged = computedCron !== job.cronExpression || minEventsDraft !== (job.minNewEvents ?? 1);
              const timeValue = `${pad2(draft.hour)}:${pad2(draft.minute)}`;

              return (
                <div
                  key={job.id}
                  className="rounded-2xl border border-slate-200 p-4 bg-slate-50/50 space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{job.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cat.className}`}
                        >
                          {cat.label}
                        </span>
                        {isBusy ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                            <Loader2 size={10} className="animate-spin" />
                            Đang chạy
                          </span>
                        ) : job.lastStatus === 'success' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700">
                            <CheckCircle2 size={10} />
                            Thành công
                          </span>
                        ) : job.lastStatus === 'failed' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700">
                            <XCircle size={10} />
                            Thất bại
                          </span>
                        ) : job.lastStatus === 'skipped' ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-700">
                            Bỏ qua
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                            Chưa chạy
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600">{job.description}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={job.enabled}
                        disabled={isSaving}
                        onClick={() => handleToggleEnabled(job)}
                        className="inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <span className="text-xs font-semibold text-slate-600">
                          {job.enabled ? 'Tự động: Bật' : 'Tự động: Tắt'}
                        </span>
                        <span
                          className={`w-10 h-5 rounded-full transition-colors flex items-center px-0.5 ${
                            job.enabled ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                              job.enabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleManualRun(job, false)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Play size={13} />
                        )}
                        <span>{isBusy ? 'Đang chạy...' : 'Chạy ngay'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleManualRun(job, true)}
                        disabled={isBusy}
                        title="Bỏ qua kiểm tra thay đổi và tính toán lại toàn bộ"
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <span>Ép chạy lại</span>
                      </button>
                    </div>
                  </div>

                  {/* Dynamic Visual Schedule Builder */}
                  <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
                        <Clock size={12} />
                        Chu kỳ:
                      </span>

                      <select
                        value={draft.mode}
                        onChange={(e) => {
                          const nextMode = e.target.value as ScheduleMode;
                          updateDraft(job.id, (cur) => ({
                            ...cur,
                            mode: nextMode,
                            customCron: nextMode === 'custom' ? draftToCron(cur) : cur.customCron,
                          }));
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                      >
                        <option value="interval_minutes">Theo khoảng phút</option>
                        <option value="interval_hours">Theo khoảng giờ</option>
                        <option value="daily">Hằng ngày</option>
                        <option value="weekly">Các ngày trong tuần</option>
                        <option value="monthly">Hằng tháng (chọn ngày)</option>
                        <option value="custom">Biểu thức Cron nâng cao</option>
                      </select>

                      {draft.mode === 'interval_minutes' && (
                        <div className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <span>Mỗi</span>
                          <input
                            type="number"
                            min={1}
                            max={59}
                            value={draft.everyMinutes}
                            onChange={(e) =>
                              updateDraft(job.id, (cur) => ({
                                ...cur,
                                everyMinutes: Math.min(59, Math.max(1, Number(e.target.value) || 1)),
                              }))
                            }
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-center"
                          />
                          <span>phút</span>
                        </div>
                      )}

                      {draft.mode === 'interval_hours' && (
                        <div className="inline-flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                          <span>Mỗi</span>
                          <input
                            type="number"
                            min={1}
                            max={23}
                            value={draft.everyHours}
                            onChange={(e) =>
                              updateDraft(job.id, (cur) => ({
                                ...cur,
                                everyHours: Math.min(23, Math.max(1, Number(e.target.value) || 1)),
                              }))
                            }
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-center"
                          />
                          <span>giờ, tại phút</span>
                          <input
                            type="number"
                            min={0}
                            max={59}
                            value={draft.minute}
                            onChange={(e) =>
                              updateDraft(job.id, (cur) => ({
                                ...cur,
                                minute: Math.min(59, Math.max(0, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-center"
                          />
                        </div>
                      )}

                      {(draft.mode === 'daily' || draft.mode === 'weekly' || draft.mode === 'monthly') && (
                        <div className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <span>Lúc</span>
                          <input
                            type="time"
                            value={timeValue}
                            onChange={(e) => {
                              const [hh, mm] = e.target.value.split(':').map(Number);
                              if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
                                updateDraft(job.id, (cur) => ({ ...cur, hour: hh, minute: mm }));
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-slate-900"
                          />
                        </div>
                      )}

                      {draft.mode === 'monthly' && (
                        <div className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                          <span>vào ngày</span>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={draft.dayOfMonth}
                            onChange={(e) =>
                              updateDraft(job.id, (cur) => ({
                                ...cur,
                                dayOfMonth: Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                              }))
                            }
                            className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-center"
                          />
                          <span>hằng tháng</span>
                        </div>
                      )}

                      {draft.mode === 'custom' && (
                        <input
                          type="text"
                          value={draft.customCron}
                          onChange={(e) =>
                            updateDraft(job.id, (cur) => ({ ...cur, customCron: e.target.value }))
                          }
                          placeholder="phút giờ ngày tháng thứ (vd: 30 2 * * 1,3,5)"
                          className="w-56 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                        />
                      )}

                      <div className="ml-auto flex items-center gap-1.5">
                        {computedCron !== job.defaultCronExpression && (
                          <button
                            type="button"
                            onClick={() =>
                              setScheduleDrafts((prev) => ({
                                ...prev,
                                [job.id]: parseCronToDraft(job.defaultCronExpression),
                              }))
                            }
                            title="Khôi phục lịch mặc định"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-600 cursor-pointer"
                          >
                            <RotateCcw size={11} />
                            <span>Mặc định</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!isExprChanged || isSaving}
                          onClick={() => handleSaveSchedule(job)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                        >
                          <Save size={11} />
                          <span>Lưu lịch</span>
                        </button>
                      </div>
                    </div>

                    {/* Weekday multi-select chips when weekly mode */}
                    {draft.mode === 'weekly' && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] font-semibold text-slate-500 mr-1">
                          Chọn thứ chạy:
                        </span>
                        {WEEKDAYS.map((day) => {
                          const active = draft.weekdays.includes(day.value);
                          return (
                            <button
                              key={day.value}
                              type="button"
                              onClick={() =>
                                updateDraft(job.id, (cur) => {
                                  const exists = cur.weekdays.includes(day.value);
                                  if (exists && cur.weekdays.length === 1) return cur; // giữ ít nhất 1 thứ
                                  return {
                                    ...cur,
                                    weekdays: exists
                                      ? cur.weekdays.filter((d) => d !== day.value)
                                      : [...cur.weekdays, day.value],
                                  };
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {day.short}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Change detection condition */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={job.skipIfNoChange}
                          disabled={isSaving}
                          onChange={() => handleToggleSkipIfNoChange(job)}
                          className="rounded border-slate-300"
                        />
                        <span className="font-medium">Bỏ qua khi không có dữ liệu mới</span>
                      </label>

                      {job.skipIfNoChange && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                          <span>Ngưỡng tối thiểu:</span>
                          <input
                            type="number"
                            min={1}
                            max={10000}
                            value={minEventsDraft}
                            onChange={(e) =>
                              setMinEventsDrafts((prev) => ({
                                ...prev,
                                [job.id]: Math.min(10000, Math.max(1, Number(e.target.value) || 1)),
                              }))
                            }
                            className="w-20 px-2 py-0.5 rounded-lg border border-slate-300 text-xs font-semibold text-center text-slate-900"
                          />
                          <span>thay đổi mới</span>
                        </div>
                      )}
                    </div>

                    {/* Human-readable preview + generated cron */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                      <span>
                        Lịch dự kiến: <strong className="text-slate-700">{describeSchedule(draft)}</strong>
                        {job.lastSyncedAt && (
                          <> · Mốc dữ liệu gần nhất: <strong className="text-slate-700">{formatDateTime(job.lastSyncedAt)}</strong></>
                        )}
                      </span>
                      <span className="font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        cron: {computedCron}
                      </span>
                    </div>
                  </div>

                  {/* Last run summary */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                    <span>
                      Lần chạy gần nhất:{' '}
                      <strong className="text-slate-700">{formatDateTime(job.lastRunAt)}</strong>
                      {job.lastTrigger && (
                        <> ({job.lastTrigger === 'manual' ? 'Thủ công' : 'Tự động'})</>
                      )}
                      {job.lastDurationMs !== null && (
                        <>
                          {' '}
                          · Thời lượng:{' '}
                          <strong className="text-slate-700">{formatDuration(job.lastDurationMs)}</strong>
                        </>
                      )}
                    </span>
                    {job.lastSummary && (
                      <span
                        className={`truncate max-w-xl ${
                          job.lastStatus === 'failed' ? 'text-rose-600 font-medium' : 'text-slate-600'
                        }`}
                        title={job.lastSummary}
                      >
                        {job.lastSummary}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* History Retention Configuration */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">Cấu hình lịch sử</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Số lượng lần chạy giữ lại (1 – 200)
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={maxHistoryDraft}
              onChange={(e) => setMaxHistoryDraft(Number(e.target.value))}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Trạng thái lưu vào lịch sử
            </label>
            <select
              value={recordStatusesDraft}
              onChange={(e) => setRecordStatusesDraft(e.target.value as CronRecordStatusMode)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              <option value="all">Tất cả</option>
              <option value="failed_only">Chỉ lần thất bại</option>
              <option value="success_only">Chỉ lần thành công</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Phạm vi áp dụng giới hạn
            </label>
            <select
              value={retentionScopeDraft}
              onChange={(e) => setRetentionScopeDraft(e.target.value as CronRetentionScope)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              <option value="global">Toàn hệ thống</option>
              <option value="per_job">Theo từng tác vụ</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleClearHistory}
            disabled={clearingHistory || history.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-40"
          >
            <Trash2 size={13} />
            <span>{clearingHistory ? 'Đang xóa...' : 'Xóa lịch sử theo bộ lọc'}</span>
          </button>
          <button
            type="button"
            onClick={handleSaveHistoryConfig}
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Save size={13} />
            <span>{savingConfig ? 'Đang lưu...' : 'Áp dụng cấu hình lịch sử'}</span>
          </button>
        </div>
      </div>

      {/* Execution History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900">
            Lịch sử chạy ({filteredHistory.length}/{snapshot?.totalHistoryCount ?? 0})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={historyJobFilter}
              onChange={(e) => setHistoryJobFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">Tất cả tác vụ</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'success', label: 'Thành công' },
                  { id: 'skipped', label: 'Bỏ qua' },
                  { id: 'failed', label: 'Thất bại' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setHistoryStatusFilter(pill.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    historyStatusFilter === pill.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                <th className="py-2.5 px-3">Thời điểm</th>
                <th className="py-2.5 px-3">Tác vụ</th>
                <th className="py-2.5 px-3">Nguồn</th>
                <th className="py-2.5 px-3">Trạng thái</th>
                <th className="py-2.5 px-3">Thời lượng</th>
                <th className="py-2.5 px-3">Kết quả / Lỗi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Chưa có lịch sử chạy nào phù hợp với bộ lọc hiện tại. Bấm &ldquo;Chạy ngay&rdquo; ở trên để kiểm tra.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600">
                      {formatDateTime(item.startedAt)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">
                      {item.jobName}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          item.trigger === 'manual'
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.trigger === 'manual' ? 'Thủ công' : 'Tự động'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {item.status === 'success' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700">
                          <CheckCircle2 size={11} />
                          Thành công
                        </span>
                      ) : item.status === 'skipped' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                          Bỏ qua
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700">
                          <XCircle size={11} />
                          Thất bại
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600">
                      {formatDuration(item.durationMs)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-md">
                      <div
                        className={item.status === 'failed' ? 'text-rose-600 font-medium' : ''}
                        title={item.error || item.summary || ''}
                      >
                        {item.summary || item.error || '—'}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
