import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { CsvExportButton, SectionCard } from '../common/AnalyticsPrimitives';

interface FunnelBreakdownItem {
  label: string;
  users: number;
  count?: number | null;
  unit?: string | null;
}

interface FunnelTabProps {
  funnel: any[];
  prevFunnel: any[];
  paymentBreakdown: any[];
  timeToPurchase: any[];
  cancelAnalysis?: {
    byPaymentMethod?: { method: string; totalOrders: number; cancelled: number; returned: number; cancelRate: number; returnRate: number }[];
    byVoucher?: { group: string; totalOrders: number; cancelled: number; returned: number; cancelRate: number; returnRate: number }[];
  } | null;
}

export const FunnelTab: React.FC<FunnelTabProps> = ({
  funnel,
  prevFunnel,
  paymentBreakdown,
  timeToPurchase,
  cancelAnalysis,
}) => {
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});

  const toggleStep = (stepNumber: number) => {
    setExpandedSteps((prev) => ({ ...prev, [stepNumber]: !prev[stepNumber] }));
  };

  const biggestDropStep = useMemo(() => {
    let best = { stepNumber: 0, dropoff: 0 };
    for (const s of funnel) {
      if (s.stepNumber > 1 && Number(s.dropoff) > best.dropoff) {
        best = { stepNumber: s.stepNumber, dropoff: Number(s.dropoff) };
      }
    }
    return best.stepNumber;
  }, [funnel]);

  return (
    <div className="space-y-4">
      <SectionCard
        title="Phễu chuyển đổi"
        rightSlot={
          <CsvExportButton
            filename="pheu-chuyen-doi.csv"
            headers={['Bước', 'Tên bước', 'Kỳ này (Users)', 'Kỳ trước (Users)', 'Giữ lại (%)', 'Rớt bước trước (%)']}
            getRows={() =>
              funnel.map((s: any, idx: number) => [
                s.stepNumber,
                s.step,
                s.count,
                prevFunnel[idx]?.count ?? 0,
                s.rate,
                s.dropoff,
              ])
            }
          />
        }
      >
        <div className="space-y-4">
          {funnel.map((step: any, idx: number) => {
            const prevCount = prevFunnel[idx]?.count ?? 0;
            const prevRate = prevFunnel[idx]?.rate ?? 0;
            const isBiggestDrop = step.stepNumber === biggestDropStep && Number(step.dropoff) > 0;
            const breakdown: FunnelBreakdownItem[] = Array.isArray(step.breakdown) ? step.breakdown : [];
            const isExpanded = Boolean(expandedSteps[step.stepNumber]);

            return (
              <div
                key={step.stepNumber}
                className={`p-4 rounded-xl border space-y-2.5 ${
                  isBiggestDrop ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center ${
                        isBiggestDrop ? 'bg-rose-600' : 'bg-[#F97316]'
                      }`}
                    >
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
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-base font-bold font-mono text-slate-900">
                        {step.count} người{' '}
                        <span className="text-xs font-normal text-slate-400">(kỳ trước: {prevCount})</span>
                      </div>
                      <div className={`text-[11px] font-semibold ${isBiggestDrop ? 'text-rose-600' : 'text-emerald-600'}`}>
                        Giữ lại: {step.rate}% {step.stepNumber > 1 ? `• Rớt bước trước: ${step.dropoff}%` : ''}
                      </div>
                    </div>
                    {breakdown.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleStep(step.stepNumber)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                        aria-expanded={isExpanded}
                      >
                        Chi tiết
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isBiggestDrop ? 'bg-rose-600' : 'bg-[#F97316]'}`}
                      style={{ width: `${Math.min(100, Math.max(2, Number(step.rate) || 0))}%` }}
                    />
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-slate-400/70 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(2, Number(prevRate) || 0))}%` }}
                    />
                  </div>
                </div>

                {isExpanded && breakdown.length > 0 && (
                  <div className="pt-2.5 mt-1 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {breakdown.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-white border border-slate-200/80 text-xs"
                      >
                        <span className="text-slate-600">{item.label}</span>
                        <span className="font-mono font-semibold text-slate-900 whitespace-nowrap ml-2">
                          {item.users} người
                          {item.count !== null && item.count !== undefined && item.unit && (
                            <span className="font-normal text-slate-400"> ({item.count} {item.unit})</span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="Tỷ lệ hoàn tất theo phương thức thanh toán"
        >
          <div className="h-52">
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
        </SectionCard>

        <SectionCard
          title="Thời gian từ lúc xem đến lúc mua"
        >
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeToPurchase}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Số đơn hàng" fill="#F97316" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>
      </div>

      {cancelAnalysis && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SectionCard title="Tỷ lệ hủy & hoàn trả theo phương thức thanh toán">
            {(cancelAnalysis.byPaymentMethod || []).length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-3">Phương thức</th>
                      <th className="py-1.5 pr-3 text-right">Tổng đơn</th>
                      <th className="py-1.5 pr-3 text-right">Hủy đơn</th>
                      <th className="py-1.5 text-right">Hoàn trả</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(cancelAnalysis.byPaymentMethod || []).map((row) => (
                      <tr key={row.method}>
                        <td className="py-2 pr-3 font-semibold text-slate-900">{row.method}</td>
                        <td className="py-2 pr-3 text-right font-mono">{row.totalOrders}</td>
                        <td className={`py-2 pr-3 text-right font-mono font-semibold ${row.cancelRate >= 15 ? 'text-rose-600' : 'text-slate-700'}`}>
                          {row.cancelled} ({row.cancelRate}%)
                        </td>
                        <td className={`py-2 text-right font-mono font-semibold ${row.returnRate >= 10 ? 'text-amber-600' : 'text-slate-700'}`}>
                          {row.returned} ({row.returnRate}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-400">Chưa có dữ liệu đơn hàng trong kỳ.</p>
            )}
          </SectionCard>

          <SectionCard title="Tỷ lệ hủy & hoàn trả theo việc dùng Voucher sàn">
            {(cancelAnalysis.byVoucher || []).length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-3">Nhóm đơn hàng</th>
                      <th className="py-1.5 pr-3 text-right">Tổng đơn</th>
                      <th className="py-1.5 pr-3 text-right">Hủy đơn</th>
                      <th className="py-1.5 text-right">Hoàn trả</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(cancelAnalysis.byVoucher || []).map((row) => (
                      <tr key={row.group}>
                        <td className="py-2 pr-3 font-semibold text-slate-900">{row.group}</td>
                        <td className="py-2 pr-3 text-right font-mono">{row.totalOrders}</td>
                        <td className={`py-2 pr-3 text-right font-mono font-semibold ${row.cancelRate >= 15 ? 'text-rose-600' : 'text-slate-700'}`}>
                          {row.cancelled} ({row.cancelRate}%)
                        </td>
                        <td className={`py-2 text-right font-mono font-semibold ${row.returnRate >= 10 ? 'text-amber-600' : 'text-slate-700'}`}>
                          {row.returned} ({row.returnRate}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-400">Chưa có dữ liệu đơn hàng trong kỳ.</p>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
};
