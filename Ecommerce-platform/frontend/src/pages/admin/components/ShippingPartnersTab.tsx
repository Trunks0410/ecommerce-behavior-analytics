import React, { useState, useEffect, useCallback } from 'react';
import {
  Truck,
  CheckCircle2,
  RefreshCw,
  Clock,
  Loader2,
  AlertCircle,
  Wifi,
  WifiOff,
  Wallet,
  RotateCcw,
  Activity,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { adminService } from '@/services/adminService';
import { shipmentService } from '@/services/shipmentService';

interface Props {
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  showConfirm?: (msg: string, onConfirm: () => void) => void;
}

interface Partner {
  id: string;
  name: string;
  description: string;
  status: 'ACTIVE' | 'SUSPENDED';
  apiOnline: boolean;
  isDefault: boolean;
  slaSuccessRate: string;
  failureRate?: string;
  returnRate: string;
  avgDeliveryTime: string;
  apiEndpoint: string;
  totalShipments?: number;
  totalOrdersHandedOver: number;
  awaitingPickupCount?: number;
  inTransitCount?: number;
  deliveringCount?: number;
  deliveredCount: number;
  deliveryFailedCount?: number;
  returningCount?: number;
  returnedCount: number;
  cancelledCount?: number;
  codCollectedTotal?: number;
  codRemittedTotal?: number;
  codPendingTotal?: number;
  codDiscrepancyTotal?: number;
}

interface MonitoringData {
  ghnConnected: boolean;
  ghnConnectionError?: string | null;
  lastSyncedAt?: string | null;
  webhookSuccessCount: number;
  webhookFailedCount: number;
  unsyncedShipments: Array<{
    id: number;
    shop_order_id: number;
    shop_order_code: string;
    tracking_number: string;
    status: string;
    last_synced_at?: string | null;
    last_sync_error?: string | null;
  }>;
  integrationErrors: Array<{
    id: string;
    source: string;
    reference: string;
    status: string;
    message: string;
    occurred_at: string;
  }>;
}

const fmtCurrency = (val?: number | null) =>
  `${Number(val || 0).toLocaleString('vi-VN')}₫`;

export const ShippingPartnersTab: React.FC<Props> = ({ showToast }) => {
  const [partner, setPartner] = useState<Partner | null>(null);
  const [monitoring, setMonitoring] = useState<MonitoringData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [bulkSyncing, setBulkSyncing] = useState(false);
  const [retryingWebhooks, setRetryingWebhooks] = useState(false);

  const fetchPartners = useCallback(
    async (isManual = false) => {
      try {
        setError(null);
        if (isManual) setIsRefreshing(true);
        else setLoading(true);

        const res = await adminService.getShippingPartners();
        const payload = res?.data;
        const list: Partner[] = payload?.partners || [];
        setPartner(list[0] || null);
        setMonitoring(payload?.monitoring || null);

        if (isManual) {
          showToast('Đã đồng bộ dữ liệu vận chuyển UTE Express!', 'success');
        }
      } catch (err: any) {
        const msg = err?.response?.data?.message || 'Không thể tải dữ liệu vận chuyển';
        setError(msg);
        if (isManual) showToast(msg, 'error');
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    fetchPartners(false);
  }, [fetchPartners]);

  const handleBulkSync = async () => {
    setBulkSyncing(true);
    try {
      const res = await shipmentService.syncPendingShipments();
      const d = res?.data || {};
      showToast(
        `Đã kiểm tra ${d.checked || 0} vận đơn: thành công ${d.synced || 0}, lỗi ${d.failed || 0}.`,
        'success'
      );
      await fetchPartners(false);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Không thể đồng bộ vận đơn.', 'error');
    } finally {
      setBulkSyncing(false);
    }
  };

  const handleRetryWebhooks = async () => {
    setRetryingWebhooks(true);
    try {
      const res = await shipmentService.retryFailedWebhooks();
      const d = res?.data || {};
      showToast(
        `Đã xử lý lại ${d.retried || 0} webhook, thành công ${d.succeeded || 0}.`,
        'success'
      );
      await fetchPartners(false);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Không thể chạy lại webhook.', 'error');
    } finally {
      setRetryingWebhooks(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center gap-3 text-slate-500 text-xs">
        <Loader2 size={28} className="animate-spin text-[#F97316]" />
        <span>Đang tải dữ liệu vận chuyển UTE Express...</span>
      </div>
    );
  }

  if (error || !partner) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <AlertCircle size={32} className="mx-auto text-rose-500" />
        <p className="text-sm font-semibold text-rose-700">{error || 'Chưa có dữ liệu đơn vị vận chuyển.'}</p>
        <button
          type="button"
          onClick={() => fetchPartners(true)}
          className="px-4 py-2 rounded-xl bg-[#F97316] text-white text-xs font-semibold cursor-pointer"
        >
          Thử lại
        </button>
      </div>
    );
  }

  const chartData = [
    { name: 'Chờ lấy', value: partner.awaitingPickupCount || 0 },
    { name: 'Trung chuyển', value: partner.inTransitCount || 0 },
    { name: 'Đang giao', value: partner.deliveringCount || 0 },
    { name: 'Thành công', value: partner.deliveredCount || 0 },
    { name: 'Thất bại', value: partner.deliveryFailedCount || 0 },
    { name: 'Đang hoàn', value: partner.returningCount || 0 },
    { name: 'Đã hoàn', value: partner.returnedCount || 0 },
    { name: 'Đã hủy', value: partner.cancelledCount || 0 },
  ];

  return (
    <div className="space-y-6 text-xs">
      {/* Header đơn vị vận chuyển duy nhất */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#F97316] text-white flex items-center justify-center shadow-xs shrink-0">
            <Truck size={22} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-[#1E293B]">{partner.name}</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-50 text-[#F97316] border border-orange-200">
                Đơn vị vận chuyển duy nhất
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  monitoring?.ghnConnected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {monitoring?.ghnConnected ? <Wifi size={11} /> : <WifiOff size={11} />}
                {monitoring?.ghnConnected ? 'GHN Sandbox: Đang kết nối' : 'GHN Sandbox: Mất kết nối'}
              </span>
            </div>
            <p className="text-slate-500 mt-1">{partner.description}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchPartners(true)}
          disabled={isRefreshing}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E293B] hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
          <span>Làm mới số liệu</span>
        </button>
      </div>

      {/* Thống kê trạng thái vận đơn (9 chỉ số + 3 tỷ lệ) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Tổng vận đơn', value: partner.totalShipments ?? 0, tone: 'text-[#1E293B]' },
          { label: 'Chờ lấy hàng', value: partner.awaitingPickupCount ?? 0, tone: 'text-amber-600' },
          { label: 'Đang vận chuyển', value: partner.inTransitCount ?? 0, tone: 'text-indigo-600' },
          { label: 'Đang giao', value: partner.deliveringCount ?? 0, tone: 'text-[#F97316]' },
          { label: 'Giao thành công', value: partner.deliveredCount ?? 0, tone: 'text-emerald-600' },
          { label: 'Giao thất bại', value: partner.deliveryFailedCount ?? 0, tone: 'text-rose-600' },
          { label: 'Đang chuyển hoàn', value: partner.returningCount ?? 0, tone: 'text-amber-700' },
          { label: 'Đã hoàn hàng', value: partner.returnedCount ?? 0, tone: 'text-slate-600' },
          { label: 'Đã hủy', value: partner.cancelledCount ?? 0, tone: 'text-slate-500' },
          { label: 'Thời gian giao TB', value: partner.avgDeliveryTime, tone: 'text-[#1E293B]' },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-slate-500 font-medium">{item.label}</div>
            <div className={`text-lg font-bold mt-1 ${item.tone}`}>{item.value}</div>
          </div>
        ))}
      </div>

      {/* Tỷ lệ hiệu suất & COD đối soát */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1E293B]">Tỷ lệ vận hành &amp; Phân bố trạng thái</h3>
            <div className="flex gap-3 text-[11px] font-semibold">
              <span className="text-emerald-700">Thành công: {partner.slaSuccessRate}</span>
              <span className="text-rose-600">Thất bại: {partner.failureRate || '0.0%'}</span>
              <span className="text-amber-700">Hoàn: {partner.returnRate}</span>
            </div>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="value" name="Số vận đơn" fill="#F97316" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Wallet size={16} className="text-[#F97316]" />
            <h3 className="text-sm font-bold text-[#1E293B]">Quản lý COD &amp; Đối soát</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Tổng COD đã thu</div>
              <div className="text-base font-bold text-emerald-700 mt-1">
                {fmtCurrency(partner.codCollectedTotal)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Tổng COD đã chuyển</div>
              <div className="text-base font-bold text-[#1E293B] mt-1">
                {fmtCurrency(partner.codRemittedTotal)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200">
              <div className="text-amber-800">COD đang chờ đối soát</div>
              <div className="text-base font-bold text-amber-900 mt-1">
                {fmtCurrency(partner.codPendingTotal)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200">
              <div className="text-rose-800">Chênh lệch COD</div>
              <div className="text-base font-bold text-rose-700 mt-1">
                {fmtCurrency(partner.codDiscrepancyTotal)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Khu vực giám sát tích hợp GHN Sandbox */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity size={16} className="text-[#F97316]" />
            <h3 className="text-sm font-bold text-[#1E293B]">Giám sát kết nối GHN Sandbox &amp; Webhook</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleBulkSync}
              disabled={bulkSyncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {bulkSyncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              <span>Đồng bộ vận đơn đang xử lý</span>
            </button>
            <button
              type="button"
              onClick={handleRetryWebhooks}
              disabled={retryingWebhooks}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#1E293B] font-semibold cursor-pointer disabled:opacity-50"
            >
              {retryingWebhooks ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
              <span>Chạy lại Webhook lỗi</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Kết nối GHN Sandbox</div>
            <div className={`font-bold mt-1 ${monitoring?.ghnConnected ? 'text-emerald-700' : 'text-rose-600'}`}>
              {monitoring?.ghnConnected ? 'Hoạt động bình thường' : monitoring?.ghnConnectionError || 'Mất kết nối'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Lần đồng bộ gần nhất</div>
            <div className="font-bold text-[#1E293B] mt-1 flex items-center gap-1">
              <Clock size={12} className="text-slate-400" />
              {monitoring?.lastSyncedAt
                ? new Date(monitoring.lastSyncedAt).toLocaleString('vi-VN')
                : 'Chưa có'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
            <div className="text-emerald-800">Webhook thành công</div>
            <div className="text-base font-bold text-emerald-700 mt-1 flex items-center gap-1">
              <CheckCircle2 size={14} /> {monitoring?.webhookSuccessCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200">
            <div className="text-rose-800">Webhook thất bại / chờ retry</div>
            <div className="text-base font-bold text-rose-700 mt-1 flex items-center gap-1">
              <AlertCircle size={14} /> {monitoring?.webhookFailedCount ?? 0}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="font-bold text-[#1E293B]">
              Vận đơn chưa đồng bộ ({monitoring?.unsyncedShipments?.length ?? 0})
            </div>
            {!monitoring?.unsyncedShipments?.length ? (
              <p className="text-slate-500">Tất cả vận đơn đang hoạt động đều đã được đồng bộ.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5">
                {monitoring.unsyncedShipments.map((s) => (
                  <div key={s.id} className="p-2 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#1E293B]">#{s.shop_order_code}</span>{' '}
                      <span className="font-mono text-[#F97316]">({s.tracking_number})</span>
                      {s.last_sync_error && <div className="text-rose-600">{s.last_sync_error}</div>}
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-semibold">{s.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div className="font-bold text-[#1E293B]">
              Nhật ký lỗi tích hợp ({monitoring?.integrationErrors?.length ?? 0})
            </div>
            {!monitoring?.integrationErrors?.length ? (
              <p className="text-slate-500">Chưa ghi nhận lỗi tích hợp nào.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5">
                {monitoring.integrationErrors.map((errItem) => (
                  <div key={errItem.id} className="p-2 rounded-lg bg-rose-50/50 border border-rose-100 space-y-0.5">
                    <div className="flex items-center justify-between font-semibold text-rose-800">
                      <span>[{errItem.source}] {errItem.reference}</span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(errItem.occurred_at).toLocaleString('vi-VN')}
                      </span>
                    </div>
                    <div className="text-rose-700">{errItem.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
