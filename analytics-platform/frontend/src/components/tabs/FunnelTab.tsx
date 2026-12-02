import React, { useMemo } from 'react';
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

interface FunnelTabProps {
  funnel: any[];
  prevFunnel: any[];
  paymentBreakdown: any[];
  timeToPurchase: any[];
}

export const FunnelTab: React.FC<FunnelTabProps> = ({
  funnel,
  prevFunnel,
  paymentBreakdown,
  timeToPurchase,
}) => {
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
    <div className="space-y-6">
      <SectionCard
        title="Khách hàng rớt ở bước nào nhiều nhất? (So sánh 2 kỳ)"
        subtitle="Đếm theo Người dùng duy nhất trong cùng kỳ (thanh đen: kỳ này, thanh xám nhạt: kỳ trước)"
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
            return (
              <div
                key={step.stepNumber}
                className={`p-4 rounded-xl border space-y-2 ${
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
                  <div className="text-right">
                    <div className="text-base font-bold font-mono text-slate-900">
                      {step.count} người{' '}
                      <span className="text-xs font-normal text-slate-400">(kỳ trước: {prevCount})</span>
                    </div>
                    <div className={`text-[11px] font-semibold ${isBiggestDrop ? 'text-rose-600' : 'text-emerald-600'}`}>
                      Giữ lại: {step.rate}% {step.stepNumber > 1 ? `• Rớt bước trước: ${step.dropoff}%` : ''}
                    </div>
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
              </div>
            );
          })}
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title="Cổng thanh toán nào tỷ lệ hoàn tất cao nhất?"
          subtitle="So sánh số đơn khởi tạo với số đơn đã thanh toán theo từng phương thức"
        >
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
        </SectionCard>

        <SectionCard
          title="Khách mất bao lâu từ lúc xem đến lúc mua?"
          subtitle="Giúp hiểu chu kỳ cân nhắc mua sắm để lên lịch chiến dịch khuyến mãi toàn sàn"
        >
          <div className="h-60">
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
    </div>
  );
};
