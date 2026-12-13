import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { SecondaryKpiCard } from '../common/KpiCard';
import { CsvExportButton, SectionCard } from '../common/AnalyticsPrimitives';

interface ChurnCauseItem {
  id: string;
  cause: string;
  stage: string;
  affectedUsers: number;
  sharePct: number;
  evidence: string;
  action: string;
}

interface ChurnDiagnosticsData {
  summary: {
    leftWebsiteCount: number;
    activeButStoppedBuyingCount: number;
    firstPurchaseDropoffCount: number;
    totalAtRiskOrDropped: number;
  };
  causes: ChurnCauseItem[];
  topReturnReasons: { reason: string; count: number }[];
}

interface RetentionTabProps {
  churnDiagnostics?: ChurnDiagnosticsData | null;
  cohorts: any[];
}

export const RetentionTab: React.FC<RetentionTabProps> = ({ churnDiagnostics, cohorts }) => {
  const summary = churnDiagnostics?.summary || {
    leftWebsiteCount: 0,
    activeButStoppedBuyingCount: 0,
    firstPurchaseDropoffCount: 0,
    totalAtRiskOrDropped: 0,
  };
  const causes = churnDiagnostics?.causes || [];
  const topReturnReasons = churnDiagnostics?.topReturnReasons || [];
  const activeCauses = causes.filter((c) => c.affectedUsers > 0);

  return (
    <div className="space-y-6">
      {/* Phân loại trạng thái rời bỏ */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SecondaryKpiCard
          label="Ngừng truy cập (> 30 ngày)"
          value={summary.leftWebsiteCount}
          valueColor={summary.leftWebsiteCount > 0 ? 'text-rose-600' : 'text-slate-900'}
        />
        <SecondaryKpiCard
          label="Vẫn truy cập, ngừng mua"
          value={summary.activeButStoppedBuyingCount}
          valueColor={summary.activeButStoppedBuyingCount > 0 ? 'text-amber-600' : 'text-slate-900'}
        />
        <SecondaryKpiCard
          label="Chưa chuyển đổi đơn đầu"
          value={summary.firstPurchaseDropoffCount}
          valueColor="text-blue-600"
        />
      </div>

      {/* Biểu đồ nguyên nhân rời bỏ */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SectionCard
          className="lg:col-span-2"
          title="Phân bố nguyên nhân rời bỏ"
          rightSlot={
            <CsvExportButton
              filename="nguyen-nhan-roi-bo.csv"
              headers={['Nguyên nhân', 'Giai đoạn', 'Số khách ảnh hưởng', 'Tỷ trọng (%)', 'Bằng chứng dữ liệu', 'Hướng xử lý']}
              getRows={() =>
                causes.map((c) => [
                  c.cause,
                  c.stage,
                  c.affectedUsers,
                  c.sharePct,
                  c.evidence,
                  c.action,
                ])
              }
            />
          }
        >
          {activeCauses.length > 0 ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeCauses} layout="vertical" margin={{ left: 16, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="cause" width={210} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: any) => [`${val} khách`, 'Bị ảnh hưởng']} />
                  <Bar dataKey="affectedUsers" name="Số khách" fill="#e11d48" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-10 text-center">
              Chưa ghi nhận tín hiệu rời bỏ trong phạm vi lọc hiện tại.
            </p>
          )}
        </SectionCard>

        <SectionCard title="Lý do trả hàng phổ biến">
          {topReturnReasons.length > 0 ? (
            <div className="space-y-2.5">
              {topReturnReasons.map((r, idx) => (
                <div
                  key={`${r.reason}-${idx}`}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="font-medium text-slate-800">{r.reason}</span>
                  <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-mono font-bold shrink-0">
                    {r.count}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-10 text-center">
              Chưa phát sinh yêu cầu trả hàng.
            </p>
          )}
        </SectionCard>
      </div>

      {/* Bảng chẩn đoán chi tiết từng nguyên nhân */}
      <SectionCard title="Chi tiết nguyên nhân và hướng xử lý">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-4">Nguyên nhân</th>
                <th className="py-2.5 pr-4">Giai đoạn</th>
                <th className="py-2.5 pr-4 text-right">Khách ảnh hưởng</th>
                <th className="py-2.5 pr-4">Dữ liệu ghi nhận</th>
                <th className="py-2.5">Hướng xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {causes.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pr-4 font-semibold text-slate-900 whitespace-nowrap">
                    {c.cause}
                  </td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-medium">
                      {c.stage}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono font-bold whitespace-nowrap">
                    <span className={c.affectedUsers > 0 ? 'text-rose-600' : 'text-slate-400'}>
                      {c.affectedUsers}
                    </span>
                    {c.sharePct > 0 && (
                      <span className="text-[11px] font-normal text-slate-400 ml-1">
                        ({c.sharePct}%)
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-700">{c.evidence}</td>
                  <td className="py-2.5 text-slate-600">{c.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* Bảng giữ chân theo tháng */}
      <SectionCard title="Tỷ lệ giữ chân khách hàng theo tháng">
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
          <p className="text-xs text-slate-400">Chưa đủ dữ liệu theo tháng.</p>
        )}
      </SectionCard>
    </div>
  );
};
