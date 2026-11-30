import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { SectionCard } from '../common/AnalyticsPrimitives';
import type { DrillDownData, HeatmapMetric } from '../../types/analytics.types';

interface HourlyTabProps {
  top3GoldenHours: string[];
  heatmapGrid: any[];
  hourlyBreakdown: any[];
  onDrillDown: (item: DrillDownData) => void;
}

export const HourlyTab: React.FC<HourlyTabProps> = ({
  top3GoldenHours,
  heatmapGrid,
  hourlyBreakdown,
  onDrillDown,
}) => {
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>('views');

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

  return (
    <div className="space-y-6">
      <SectionCard
        title="Bản đồ nhiệt Thứ × Giờ: Khung giờ nào chốt đơn mạnh nhất?"
        subtitle={
          <>
            Gợi ý đặt Flash Sale (Top 3 giờ vàng UTC+7):{' '}
            <strong className="text-amber-700">{(top3GoldenHours || ['20:00']).join(' • ')}</strong>
          </>
        }
        rightSlot={
          <div className="p-1 rounded-xl border border-slate-200 bg-slate-100 flex items-center text-xs font-semibold">
            {(
              [
                ['views', 'Lượt xem'],
                ['orders', 'Đơn hàng'],
                ['conversionRate', 'Chuyển đổi %'],
              ] as [HeatmapMetric, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setHeatmapMetric(key)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                  heatmapMetric === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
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
                  const rgb =
                    heatmapMetric === 'orders'
                      ? '16, 185, 129'
                      : heatmapMetric === 'conversionRate'
                      ? '245, 158, 11'
                      : '37, 99, 235';
                  return (
                    <div
                      key={h}
                      title={`${row.dayLabel} ${String(h).padStart(2, '0')}:00 — Xem: ${cell.views}, Đơn: ${cell.orders}, CR: ${cell.conversionRate}%`}
                      onClick={() =>
                        onDrillDown({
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
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title="Lượt xem và Lượt mua chênh nhau theo giờ ra sao?"
          subtitle="Cùng 1 trục tung — giờ có đường xanh dương cao mà xanh lá thấp là giờ nên đẩy voucher"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hourlyBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="views" name="Lượt xem" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 2.5 }} />
                <Line
                  type="monotone"
                  dataKey="checkouts"
                  name="Lượt mua (Đơn)"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 2.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard
          title="Ngày thường và Cuối tuần mua sắm khác nhau thế nào?"
          subtitle="So sánh số đơn đặt hàng giữa Thứ 2–6 và Thứ 7–CN"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={hourlyBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey="weekdayOrders"
                  name="Đơn ngày thường"
                  stroke="#6366f1"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="weekendOrders"
                  name="Đơn cuối tuần"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>
      </div>
    </div>
  );
};
