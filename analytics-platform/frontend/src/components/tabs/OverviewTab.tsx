import React from 'react';
import { BellRing, ChevronRight, Tag } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  ZAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { PrimaryKpiCard, SecondaryKpiCard } from '../common/KpiCard';
import { CsvExportButton, SectionCard } from '../common/AnalyticsPrimitives';
import type { ActiveTab, DrillDownData } from '../../types/analytics.types';

interface OverviewTabProps {
  summary: any;
  todos: any[];
  timeseries: any[];
  categoryBreakdown: any[];
  promoImpact: any;
  onSelectTab: (tab: ActiveTab) => void;
  onDrillDown: (item: DrillDownData) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  summary,
  todos,
  timeseries,
  categoryBreakdown,
  promoImpact,
  onSelectTab,
  onDrillDown,
}) => (
  <div className="space-y-6">
    {todos.length > 0 && (
      <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <BellRing size={16} className="text-amber-600" />
          <span>Việc cần làm hôm nay (Tự động phát hiện từ dữ liệu)</span>
        </div>
        <div className="space-y-2">
          {todos.map((t: any, idx: number) => (
            <button
              key={idx}
              type="button"
              onClick={() => t.targetTab && onSelectTab(t.targetTab)}
              className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                t.severity === 'high'
                  ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100/70'
                  : t.severity === 'warn'
                  ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100/70'
                  : 'bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100/70'
              }`}
            >
              <span className="font-medium">{t.text}</span>
              <ChevronRight size={14} className="shrink-0" />
            </button>
          ))}
        </div>
      </div>
    )}

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <PrimaryKpiCard
        label="Tổng lượt xem sản phẩm"
        value={Number(summary.totalViews || 0).toLocaleString('vi-VN')}
        valueColor="text-[#1E293B]"
        sparkColor="#F97316"
        sparkData={summary.sparklines?.views || []}
        delta={summary.deltas?.viewsPct ?? 0}
        sub={`${summary.uniqueViewers || 0} người xem duy nhất`}
      />
      <PrimaryKpiCard
        label="Tỷ lệ chuyển đổi (Mua / Xem)"
        value={`${summary.conversionRate || 0}%`}
        valueColor="text-emerald-600"
        sparkColor="#10b981"
        sparkData={summary.sparklines?.conversion || []}
        delta={summary.deltas?.conversionPct ?? 0}
        sub={`${summary.uniqueBuyers || 0} người mua / ${summary.uniqueViewers || 0} người xem`}
      />
      <PrimaryKpiCard
        label="Khách có ý định mua (Giỏ / Thích)"
        value={Number(summary.cartAndWishlistUsers || 0).toLocaleString('vi-VN')}
        valueColor="text-[#F97316]"
        sparkColor="#F97316"
        sparkData={summary.sparklines?.orders || []}
        delta={summary.deltas?.intentUsersPct ?? 0}
        sub="Người dùng duy nhất trong kỳ"
      />
      <PrimaryKpiCard
        label="Tỷ trọng hàng Flash Sale / Sale"
        value={`${summary.promoSharePct || 0}%`}
        valueColor="text-amber-600"
        sparkColor="#f59e0b"
        delta={summary.deltas?.promoSharePct ?? 0}
        sub={`Giờ vàng chốt đơn: ${summary.peakHour || '20:00'}`}
      />
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <SecondaryKpiCard label="Khách truy cập duy nhất" value={summary.uniqueViewers || 0} />
      <SecondaryKpiCard
        label="Giá trị đơn TB (AOV)"
        value={`${Number(summary.aov || 0).toLocaleString('vi-VN')} ₫`}
        delta={summary.deltas?.aovPct ?? 0}
      />
      <SecondaryKpiCard
        label="Tỷ lệ khách mua lại"
        value={`${summary.repeatBuyerRate || 0}%`}
        valueColor="text-blue-600"
      />
      <SecondaryKpiCard
        label="Tỷ lệ hủy / hoàn đơn"
        value={`${summary.cancelReturnRate || 0}%`}
        valueColor={(summary.cancelReturnRate || 0) > 15 ? 'text-rose-600' : 'text-slate-900'}
      />
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <SectionCard
        className="lg:col-span-2"
        title="Phễu tương tác co giãn theo ngày thế nào?"
        subtitle="Biểu đồ vùng chồng 3 lớp (Lượt xem → Thêm giỏ → Đặt đơn) trên cùng thước đo"
      >
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeseries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="views" stackId="1" name="Lượt xem" stroke="#1E293B" fill="#CBD5E1" />
              <Area type="monotone" dataKey="cartAdds" stackId="1" name="Thêm giỏ" stroke="#F97316" fill="#FDBA74" />
              <Area type="monotone" dataKey="orders" stackId="1" name="Đơn hàng" stroke="#10b981" fill="#6ee7b7" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      <SectionCard
        title="Tỷ lệ chuyển đổi (%) biến động ra sao?"
        subtitle="Tách riêng trục % để quan sát rõ ngày rớt chuyển đổi"
      >
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={timeseries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
              <YAxis unit="%" tick={{ fontSize: 11, fill: '#10b981' }} />
              <Tooltip formatter={(val: any) => `${val}%`} />
              <Line
                type="monotone"
                dataKey="conversionRate"
                name="Chuyển đổi (%)"
                stroke="#10b981"
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <SectionCard
        className="lg:col-span-2"
        title='Danh mục nào "xem nhiều nhưng ít mua"? (4 góc phần tư)'
        subtitle="Trục ngang: Lượt xem • Trục dọc: Chuyển đổi (%) • Độ lớn bong bóng: SL bán"
        rightSlot={
          <CsvExportButton
            filename="danh-muc-hanh-vi.csv"
            headers={['Danh mục', 'Lượt xem', 'SL bán', 'Chuyển đổi (%)', 'Phân nhóm', 'Gợi ý']}
            getRows={() =>
              categoryBreakdown.map((c: any) => [
                c.category,
                c.views,
                c.itemsSold,
                c.conversionRate,
                c.quadrant,
                c.insight,
              ])
            }
          />
        }
      >
        <div className="h-60">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis type="number" dataKey="views" name="Lượt xem" tick={{ fontSize: 11 }} />
              <YAxis type="number" dataKey="conversionRate" name="Chuyển đổi" unit="%" tick={{ fontSize: 11 }} />
              <ZAxis type="number" dataKey="itemsSold" range={[80, 500]} name="SL bán" />
              <Tooltip
                cursor={{ strokeDasharray: '3 3' }}
                formatter={(val: any, name: any) => [val, name]}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload;
                  return (
                    <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-md text-xs space-y-1">
                      <div className="font-bold text-slate-900">{d.category}</div>
                      <div>
                        Xem: {d.views} • Bán: {d.itemsSold} • CR: {d.conversionRate}%
                      </div>
                      <div className="text-[#F97316] font-semibold">{d.quadrant}</div>
                    </div>
                  );
                }}
              />
              <Scatter name="Danh mục" data={categoryBreakdown} fill="#F97316" />
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        {categoryBreakdown.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Danh mục (bấm để xem chi tiết)</th>
                  <th className="py-2 pr-3 text-right">Xem</th>
                  <th className="py-2 pr-3 text-right">Bán</th>
                  <th className="py-2 pr-3 text-right">Chuyển đổi</th>
                  <th className="py-2">Gợi ý hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categoryBreakdown.map((c: any) => (
                  <tr
                    key={c.category}
                    onClick={() =>
                      onDrillDown({
                        title: `Chi tiết danh mục: ${c.category}`,
                        rows: [
                          ['Lượt xem kỳ này', c.views],
                          ['Lượt xem kỳ trước', c.prevViews],
                          ['Số lượng bán', c.itemsSold],
                          ['Tỷ lệ chuyển đổi kỳ này', `${c.conversionRate}%`],
                          ['Tỷ lệ chuyển đổi kỳ trước', `${c.prevConversionRate}%`],
                          ['Phân nhóm 4 góc phần tư', c.quadrant],
                          ['Đề xuất hành động', c.insight],
                        ],
                      })
                    }
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-2 pr-3 font-semibold text-slate-900">{c.category}</td>
                    <td className="py-2 pr-3 text-right font-mono">{c.views}</td>
                    <td className="py-2 pr-3 text-right font-mono">{c.itemsSold}</td>
                    <td className="py-2 pr-3 text-right font-mono font-bold text-emerald-600">
                      {c.conversionRate}%
                    </td>
                    <td className="py-2 text-slate-600">{c.insight}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <Tag size={16} className="text-amber-600" />
          <h2 className="text-sm font-bold text-slate-900">Khuyến mãi &amp; Flash Sale có hút đơn?</h2>
        </div>
        <div className="space-y-3 text-xs">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-100">
            <div className="text-amber-800 font-semibold">Sản phẩm bán có giảm giá</div>
            <div className="text-xl font-bold text-amber-700 font-mono mt-1">
              {promoImpact.promoItemsSold} SP ({promoImpact.promoSharePct}%)
            </div>
            <div className="text-[11px] text-amber-700/80 mt-0.5">
              Bán nguyên giá gốc: {promoImpact.regularItemsSold} sản phẩm
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-100">
            <div className="text-blue-800 font-semibold">Đơn hàng có dùng Voucher sàn</div>
            <div className="text-xl font-bold text-blue-700 font-mono mt-1">
              {promoImpact.voucherOrdersCount} đơn ({promoImpact.voucherOrderPct}%)
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
            <span className="text-slate-600 font-semibold">Chiến dịch đang chạy</span>
            <span className="text-base font-bold font-mono text-slate-900">
              {promoImpact.activeCampaignsCount}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
);
