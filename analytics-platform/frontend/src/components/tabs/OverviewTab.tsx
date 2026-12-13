import React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { PrimaryKpiCard, SecondaryKpiCard } from '../common/KpiCard';
import { CsvExportButton, SectionCard } from '../common/AnalyticsPrimitives';
import { HourlyTab } from './HourlyTab';
import type { ActiveTab, DrillDownData } from '../../types/analytics.types';

interface OverviewTabProps {
  summary: any;
  todos: any[];
  timeseries: any[];
  categoryBreakdown: any[];
  promoImpact: any;
  searchInsights?: any;
  heatmapGrid?: any[];
  hourlyBreakdown?: any[];
  onDrillDown?: (item: DrillDownData) => void;
  onSelectTab: (tab: ActiveTab) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  summary,
  todos,
  timeseries,
  categoryBreakdown,
  promoImpact,
  searchInsights,
  heatmapGrid = [],
  hourlyBreakdown = [],
  onDrillDown,
  onSelectTab,
}) => (
  <div className="space-y-4">
    {todos.filter((t: any) => t.severity !== 'info').length > 0 && (
      <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-xs space-y-2.5">
        <div className="text-sm font-bold text-slate-900">
          Cảnh báo vận hành
        </div>
        <div className="space-y-2">
          {todos
            .filter((t: any) => t.severity !== 'info')
            .map((t: any, idx: number) => (
              <button
                key={idx}
                type="button"
                onClick={() => t.targetTab && onSelectTab(t.targetTab)}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                  t.severity === 'high'
                    ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100/70'
                    : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100/70'
                }`}
              >
                <span className="font-medium">{t.text}</span>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold shrink-0">
                  Xem <ChevronRight size={13} />
                </span>
              </button>
            ))}
        </div>
      </div>
    )}

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <PrimaryKpiCard
        label="Lượt xem sản phẩm"
        value={Number(summary.totalViews || 0).toLocaleString('vi-VN')}
        valueColor="text-[#1E293B]"
        sparkColor="#F97316"
        sparkData={summary.sparklines?.views || []}
        delta={summary.deltas?.viewsPct ?? 0}
        sub=""
      />
      <PrimaryKpiCard
        label="Tỷ lệ chuyển đổi"
        value={`${summary.conversionRate || 0}%`}
        valueColor="text-emerald-600"
        sparkColor="#10b981"
        sparkData={summary.sparklines?.conversion || []}
        delta={summary.deltas?.conversionPct ?? 0}
        sub={`${summary.uniqueBuyers || 0} người mua`}
      />
      <PrimaryKpiCard
        label="Khách có ý định mua"
        value={Number(summary.cartAndWishlistUsers || 0).toLocaleString('vi-VN')}
        valueColor="text-[#F97316]"
        sparkColor="#F97316"
        sparkData={summary.sparklines?.orders || []}
        delta={summary.deltas?.intentUsersPct ?? 0}
        sub="Thêm giỏ hoặc yêu thích"
      />
      <PrimaryKpiCard
        label="Giá trị đơn trung bình"
        value={`${Number(summary.aov || 0).toLocaleString('vi-VN')} ₫`}
        valueColor="text-slate-900"
        sparkColor="#f59e0b"
        delta={summary.deltas?.aovPct ?? 0}
        sub=""
      />
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <SecondaryKpiCard label="Khách truy cập" value={summary.uniqueViewers || 0} />
      <SecondaryKpiCard
        label="Tỷ lệ mua lại"
        value={`${summary.repeatBuyerRate || 0}%`}
        valueColor="text-blue-600"
      />
      <SecondaryKpiCard
        label="Tỷ lệ hủy / hoàn"
        value={`${summary.cancelReturnRate || 0}%`}
        valueColor={(summary.cancelReturnRate || 0) > 15 ? 'text-rose-600' : 'text-slate-900'}
      />
      <SecondaryKpiCard label="Khung giờ cao điểm" value={summary.peakHour || '—'} valueColor="text-amber-600" />
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <SectionCard
        className="lg:col-span-2"
        title="Xu hướng tương tác theo thời gian"
      >
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timeseries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="views" name="Lượt xem" stroke="#1E293B" strokeWidth={2} fill="#CBD5E1" fillOpacity={0.35} />
              <Area type="monotone" dataKey="cartAdds" name="Thêm giỏ" stroke="#F97316" strokeWidth={2} fill="#FDBA74" fillOpacity={0.35} />
              <Area type="monotone" dataKey="orders" name="Đơn hàng" stroke="#10b981" strokeWidth={2} fill="#6ee7b7" fillOpacity={0.4} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      <SectionCard
        title="Biến động tỷ lệ chuyển đổi (%)"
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

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <SectionCard
        className="lg:col-span-2"
        title="Hiệu suất danh mục hàng đầu"
        rightSlot={
          <CsvExportButton
            filename="danh-muc-hanh-vi.csv"
            headers={['Danh mục', 'Lượt xem', 'SL bán', 'Chuyển đổi (%)', 'Phân nhóm']}
            getRows={() =>
              categoryBreakdown.map((c: any) => [
                c.category,
                c.views,
                c.itemsSold,
                c.conversionRate,
                c.quadrant,
              ])
            }
          />
        }
      >
        <div className="h-64">
          {categoryBreakdown.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={[...categoryBreakdown]
                  .sort((a: any, b: any) => (b.views || 0) - (a.views || 0))
                  .slice(0, 8)}
                margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={145}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  tickFormatter={(v: string) => (v && v.length > 22 ? `${v.slice(0, 21)}…` : v)}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload;
                    return (
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5 shadow-md text-xs space-y-1">
                        <div className="font-bold text-slate-900">{d.category}</div>
                        <div className="text-slate-600">
                          Lượt xem: <span className="font-mono font-semibold text-slate-900">{d.views}</span>
                          {' • '}
                          Đã bán: <span className="font-mono font-semibold text-[#F97316]">{d.itemsSold}</span>
                        </div>
                        <div className="text-emerald-600 font-semibold">
                          Tỷ lệ chuyển đổi: {d.conversionRate}%
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="views" name="Lượt xem" fill="#94a3b8" radius={[0, 4, 4, 0]} barSize={10} />
                <Bar dataKey="itemsSold" name="Đã bán" fill="#F97316" radius={[0, 4, 4, 0]} barSize={10} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">
              Chưa có dữ liệu danh mục trong kỳ này.
            </div>
          )}
        </div>
      </SectionCard>

      <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
        <h2 className="text-sm font-bold text-slate-900">Hiệu quả khuyến mãi &amp; Voucher</h2>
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

    {searchInsights && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title="Danh mục tìm kiếm đang tăng"
          rightSlot={
            <span className="text-[11px] font-mono text-slate-500">
              {searchInsights.summary?.totalSearches || 0} lượt · {searchInsights.summary?.matchedCategoriesCount || 0} danh mục
            </span>
          }
        >
          {(searchInsights.trendingCategories || []).length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-3">Danh mục &amp; Từ khóa tiêu biểu</th>
                    <th className="py-1.5 pr-3 text-right">Lượt tìm</th>
                    <th className="py-1.5 pr-3 text-right">Kỳ trước</th>
                    <th className="py-1.5 text-right">Tăng trưởng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(searchInsights.trendingCategories || []).map((row: any) => (
                    <tr key={row.categoryId}>
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-slate-900">{row.categoryName}</div>
                        {Array.isArray(row.sampleKeywords) && row.sampleKeywords.length > 0 && (
                          <div className="text-[11px] text-slate-400 truncate max-w-xs">
                            {row.sampleKeywords.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{row.count}</td>
                      <td className="py-2 pr-3 text-right font-mono text-slate-400">{row.prevCount}</td>
                      <td className="py-2 text-right font-mono font-semibold text-emerald-600">
                        {row.isNew ? 'Mới' : `+${row.growthPct}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Chưa có lượt tìm kiếm nào được ghi nhận trong kỳ này.
            </p>
          )}
        </SectionCard>

        <SectionCard
          title="Từ khóa không có kết quả"
          rightSlot={
            <span className="text-[11px] font-mono text-rose-600 font-semibold">
              {searchInsights.summary?.zeroResultCount || 0} lượt ({searchInsights.summary?.zeroResultRate || 0}%)
            </span>
          }
        >
          {(searchInsights.zeroResultKeywords || []).length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 pr-3">Từ khóa</th>
                    <th className="py-1.5 text-right">Lượt tìm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(searchInsights.zeroResultKeywords || []).map((row: any) => (
                    <tr key={row.keyword}>
                      <td className="py-2 pr-3 font-semibold text-slate-900">{row.keyword}</td>
                      <td className="py-2 text-right font-mono text-rose-600 font-semibold">
                        {row.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Chưa phát hiện từ khóa nào không có kết quả.
            </p>
          )}
        </SectionCard>
      </div>
    )}

    {onDrillDown && (
      <div id="overview-hourly-section">
        <HourlyTab
          top3GoldenHours={summary.top3GoldenHours || []}
          heatmapGrid={heatmapGrid}
          hourlyBreakdown={hourlyBreakdown}
          onDrillDown={onDrillDown}
        />
      </div>
    )}
  </div>
);
