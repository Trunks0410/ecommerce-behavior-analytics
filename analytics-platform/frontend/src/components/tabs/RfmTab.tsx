import React, { useState } from 'react';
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

interface RfmTabProps {
  rfmSegments: any[];
  rfmGrid: any[];
  cohorts: any[];
}

export const RfmTab: React.FC<RfmTabProps> = ({ rfmSegments, rfmGrid, cohorts }) => {
  const [expandedSegment, setExpandedSegment] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard
          title="Nhóm khách nào đóng góp tỷ trọng đơn &amp; chi tiêu lớn nhất?"
          subtitle="Đối chiếu % số lượng khách hàng với % đóng góp doanh thu"
        >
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
        </SectionCard>

        <SectionCard
          title="Bản đồ phân bố RFM 5×5 (Gần nhất × Tần suất)"
          subtitle="Trục ngang: Recency (1: lâu → 5: mới mua) • Trục dọc: Frequency (1 → 5+ đơn)"
        >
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
                      style={{
                        backgroundColor: cell.count > 0 ? `rgba(16, 185, 129, ${intensity})` : '#f8fafc',
                      }}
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
              <div>R=1</div>
              <div>R=2</div>
              <div>R=3</div>
              <div>R=4</div>
              <div>R=5</div>
            </div>
          </div>
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {rfmSegments.map((seg: any) => {
          const isOpen = expandedSegment === seg.segment;
          return (
            <div key={seg.segment} className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">{seg.segment}</span>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white"
                  style={{ backgroundColor: seg.color }}
                >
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
                  type="button"
                  onClick={() => setExpandedSegment(isOpen ? null : seg.segment)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  {isOpen ? 'Thu gọn DS' : `Xem khách (${seg.customers?.length || 0})`}
                </button>
                <CsvExportButton
                  filename={`rfm-${seg.segment}.csv`}
                  headers={['User ID', 'Khách hàng', 'Số đơn', 'Tổng chi tiêu (VNĐ)', 'Mua gần nhất']}
                  getRows={() =>
                    (seg.customers || []).map((c: any) => [
                      c.userId,
                      c.maskedName,
                      c.ordersCount,
                      c.totalSpent,
                      c.lastOrderAt || '',
                    ])
                  }
                  label="Xuất DS"
                />
              </div>
              {isOpen && (
                <div className="mt-2 border-t border-slate-100 pt-2 space-y-1.5 max-h-40 overflow-y-auto text-[11px]">
                  {(seg.customers || []).length > 0 ? (
                    seg.customers.map((c: any) => (
                      <div key={c.userId} className="flex items-center justify-between text-slate-700">
                        <span className="font-mono">{c.maskedName}</span>
                        <span className="font-mono">
                          {c.ordersCount}đ • {Number(c.totalSpent).toLocaleString('vi-VN')}₫
                        </span>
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

      <SectionCard title="Tỷ lệ khách quay lại mua tiếp theo từng tháng (Cohort Retention)">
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
                        style={{
                          backgroundColor:
                            pctVal > 0 ? `rgba(37, 99, 235, ${Math.max(0.1, pctVal / 100)})` : undefined,
                        }}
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
      </SectionCard>
    </div>
  );
};
