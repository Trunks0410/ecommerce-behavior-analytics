import React, { useState, useMemo } from 'react';
import { Sparkles, RefreshCw } from 'lucide-react';
import { SecondaryKpiCard } from '../common/KpiCard';
import { SectionCard } from '../common/AnalyticsPrimitives';
import type { FraudStatus } from '../../types/analytics.types';

interface FraudTabProps {
  fraudData: any;
  refreshingFraud: boolean;
  onRefreshFraud: () => void;
  onNotify: (msg: string) => void;
}

export const FraudTab: React.FC<FraudTabProps> = ({
  fraudData,
  refreshingFraud,
  onRefreshFraud,
  onNotify,
}) => {
  const [fraudStatusMap, setFraudStatusMap] = useState<Record<string, FraudStatus>>({});
  const [fraudFilter, setFraudFilter] = useState<'ALL' | FraudStatus>('ALL');
  const [selectedGraphNode, setSelectedGraphNode] = useState<{
    type: 'user' | 'product';
    id: number;
    clusterId: string;
  } | null>(null);

  const filteredFraudClusters = useMemo(() => {
    const list = fraudData?.fraudClusters || [];
    if (fraudFilter === 'ALL') return list;
    return list.filter((c: any) => (fraudStatusMap[c.clusterId] || 'Mới') === fraudFilter);
  }, [fraudData, fraudFilter, fraudStatusMap]);

  return (
    <div className="space-y-6">
      <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sparkles size={18} className="text-rose-600" />
            Cảnh báo Hành vi Bất thường &amp; Nghi vấn Seeding Đơn ảo
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Rà soát các nhóm tài khoản tương tác &amp; mua lặp lại giống nhau bất thường trên cùng sản phẩm
            {fraudData?.updatedAt
              ? ` • Quét gần nhất: ${new Date(fraudData.updatedAt).toLocaleString('vi-VN')}`
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshFraud}
          disabled={refreshingFraud}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={14} className={refreshingFraud ? 'animate-spin' : ''} />
          {refreshingFraud ? 'Đang cập nhật...' : 'Cập nhật kết quả quét'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SecondaryKpiCard label="Tài khoản đã rà soát" value={fraudData?.numUsers ?? 0} />
        <SecondaryKpiCard label="Sản phẩm trong phạm vi quét" value={fraudData?.numItems ?? 0} />
        <SecondaryKpiCard
          label="Nhóm tài khoản cần kiểm tra"
          value={fraudData?.fraudClusters?.length ?? 0}
          valueColor="text-rose-600"
        />
      </div>

      {Array.isArray(fraudData?.fraudClusters) && fraudData.fraudClusters.length > 0 && (
        <SectionCard
          title="Sơ đồ kết nối nhóm tài khoản – sản phẩm nghi vấn"
          subtitle="Nút đỏ: Tài khoản nghi vấn • Nút cam: Sản phẩm bị tác động (bấm nút để xem chi tiết)"
          rightSlot={
            selectedGraphNode ? (
              <span className="px-3 py-1 rounded-lg bg-slate-100 text-xs font-mono text-slate-800">
                Đang chọn:{' '}
                {selectedGraphNode.type === 'user'
                  ? `Tài khoản #${selectedGraphNode.id}`
                  : `Sản phẩm #${selectedGraphNode.id}`}{' '}
                ({selectedGraphNode.clusterId})
              </span>
            ) : null
          }
        >
          <svg viewBox="0 0 760 220" className="w-full h-56 bg-slate-50 rounded-xl border border-slate-100">
            {fraudData.fraudClusters.slice(0, 2).map((cluster: any, cIdx: number) => {
              const offsetX = cIdx * 380;
              const users = (cluster.userIds || []).slice(0, 5);
              const prods = (cluster.targetProductIds || []).slice(0, 4);
              return (
                <g key={cluster.clusterId}>
                  <text x={offsetX + 18} y={24} fontSize="11" fontWeight="bold" fill="#0f172a">
                    {cluster.clusterId} ({cluster.memberCount} TK)
                  </text>
                  {users.map((uid: number, uIdx: number) =>
                    prods.map((pid: number, pIdx: number) => (
                      <line
                        key={`${uid}-${pid}`}
                        x1={offsetX + 80}
                        y1={52 + uIdx * 36}
                        x2={offsetX + 270}
                        y2={62 + pIdx * 42}
                        stroke="#fda4af"
                        strokeWidth="1.5"
                      />
                    ))
                  )}
                  {users.map((uid: number, uIdx: number) => (
                    <g
                      key={`u-${uid}`}
                      className="cursor-pointer"
                      onClick={() =>
                        setSelectedGraphNode({ type: 'user', id: uid, clusterId: cluster.clusterId })
                      }
                    >
                      <circle cx={offsetX + 80} cy={52 + uIdx * 36} r="13" fill="#e11d48" />
                      <text
                        x={offsetX + 80}
                        y={56 + uIdx * 36}
                        fontSize="9"
                        fill="#fff"
                        textAnchor="middle"
                        fontWeight="bold"
                      >
                        U{uid}
                      </text>
                    </g>
                  ))}
                  {prods.map((pid: number, pIdx: number) => (
                    <g
                      key={`p-${pid}`}
                      className="cursor-pointer"
                      onClick={() =>
                        setSelectedGraphNode({ type: 'product', id: pid, clusterId: cluster.clusterId })
                      }
                    >
                      <rect x={offsetX + 252} y={48 + pIdx * 42} width="46" height="26" rx="6" fill="#f59e0b" />
                      <text
                        x={offsetX + 275}
                        y={65 + pIdx * 42}
                        fontSize="9"
                        fill="#fff"
                        textAnchor="middle"
                        fontWeight="bold"
                      >
                        SP{pid}
                      </text>
                    </g>
                  ))}
                </g>
              );
            })}
          </svg>
        </SectionCard>
      )}

      <SectionCard
        title="Danh sách nhóm tài khoản nghi vấn &amp; Trạng thái xử lý"
        rightSlot={
          <div className="flex items-center gap-1.5 text-xs">
            {(['ALL', 'Mới', 'Đang kiểm tra', 'Đã khóa', 'Báo nhầm'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFraudFilter(st)}
                className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                  fraudFilter === st ? 'bg-[#1E293B] text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {st === 'ALL' ? 'Tất cả' : st}
              </button>
            ))}
          </div>
        }
      >
        {filteredFraudClusters.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4">Mã cảnh báo</th>
                  <th className="py-2 pr-4">Số TK</th>
                  <th className="py-2 pr-4">Mức nghi ngờ</th>
                  <th className="py-2 pr-4">ID tài khoản liên quan</th>
                  <th className="py-2 pr-4">ID sản phẩm bị tác động</th>
                  <th className="py-2">Trạng thái xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFraudClusters.map((c: any) => {
                  const status = fraudStatusMap[c.clusterId] || 'Mới';
                  return (
                    <tr key={c.clusterId}>
                      <td className="py-2.5 pr-4 font-mono font-bold text-slate-900">{c.clusterId}</td>
                      <td className="py-2.5 pr-4 font-mono">{c.memberCount} TK</td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            c.riskLevel === 'HIGH'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {c.riskLevel === 'HIGH' ? 'Rất cao' : 'Cần theo dõi'} ({c.riskScore}/100)
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-slate-600">
                        {(c.userIds || []).slice(0, 8).join(', ')}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-slate-600">
                        {(c.targetProductIds || []).slice(0, 6).join(', ')}
                      </td>
                      <td className="py-2.5">
                        <select
                          value={status}
                          onChange={(e) => {
                            const next = e.target.value as FraudStatus;
                            setFraudStatusMap((prev) => ({ ...prev, [c.clusterId]: next }));
                            onNotify(`Đã chuyển ${c.clusterId} sang trạng thái "${next}".`);
                          }}
                          className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700"
                        >
                          <option value="Mới">Mới</option>
                          <option value="Đang kiểm tra">Đang kiểm tra</option>
                          <option value="Đã khóa">Đã khóa</option>
                          <option value="Báo nhầm">Báo nhầm</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Không có cảnh báo nào ở trạng thái này.</p>
        )}
      </SectionCard>
    </div>
  );
};
