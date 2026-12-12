import React, { useState, useEffect, useCallback } from 'react';
import { Save, RotateCcw, RefreshCw, Loader2 } from 'lucide-react';
import { analyticsService } from '../../services/analyticsService';
import type {
  RecommendationBlendWeights,
  RecommendationConfigData,
  RecommendationEventWeights,
} from '../../types/analytics.types';

interface RecommendationConfigTabProps {
  authToken: string;
  onNotify: (msg: string) => void;
  onAfterGnnRetrain: () => Promise<void>;
}

const EVENT_ROWS: { key: keyof RecommendationEventWeights; label: string }[] = [
  { key: 'view_item', label: 'Xem sản phẩm' },
  { key: 'click_item', label: 'Nhấp xem chi tiết' },
  { key: 'wishlist', label: 'Thêm yêu thích' },
  { key: 'add_to_cart', label: 'Thêm vào giỏ hàng' },
  { key: 'purchase', label: 'Mua hàng' },
];

const BLEND_ROWS: { key: keyof RecommendationBlendWeights; label: string }[] = [
  { key: 'cosine', label: 'Tương đồng nội dung (Cosine)' },
  { key: 'gnn', label: 'Đồ thị hành vi (LightGCN / GraphSAGE)' },
  { key: 'coPurchase', label: 'Mua kèm (Co-Purchase)' },
];

export const RecommendationConfigTab: React.FC<RecommendationConfigTabProps> = ({
  authToken,
  onNotify,
  onAfterGnnRetrain,
}) => {
  const [config, setConfig] = useState<RecommendationConfigData | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retraining, setRetraining] = useState(false);

  const [eventWeights, setEventWeights] = useState<RecommendationEventWeights>({
    view_item: 1.0,
    click_item: 1.5,
    wishlist: 2.0,
    add_to_cart: 3.0,
    purchase: 5.0,
  });
  const [blendWeights, setBlendWeights] = useState<RecommendationBlendWeights>({
    cosine: 0.5,
    gnn: 0.35,
    coPurchase: 0.15,
  });
  const [emaGamma, setEmaGamma] = useState<number>(0.35);
  const [timeDecayLambda, setTimeDecayLambda] = useState<number>(0.03);

  const applyConfigToForm = (data: RecommendationConfigData) => {
    setConfig(data);
    setEventWeights({ ...data.eventWeights });
    setBlendWeights({ ...data.blendWeights });
    setEmaGamma(data.emaGamma);
    setTimeDecayLambda(data.timeDecayLambda);
  };

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await analyticsService.getRecommendationConfig(authToken);
      if (res.data?.data) {
        applyConfigToForm(res.data.data);
      }
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể tải cấu hình gợi ý.');
    } finally {
      setLoading(false);
    }
  }, [authToken, onNotify]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await analyticsService.updateRecommendationConfig(authToken, {
        eventWeights,
        blendWeights,
        emaGamma,
        timeDecayLambda,
      });
      if (res.data?.data) {
        applyConfigToForm(res.data.data);
      }
      onNotify('Đã lưu cấu hình trọng số gợi ý.');
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể lưu cấu hình gợi ý.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    try {
      const res = await analyticsService.resetRecommendationConfig(authToken);
      if (res.data?.data) {
        applyConfigToForm(res.data.data);
      }
      onNotify('Đã khôi phục cấu hình mặc định.');
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể khôi phục cấu hình.');
    } finally {
      setSaving(false);
    }
  };

  const handleRetrainGnn = async () => {
    setRetraining(true);
    try {
      const res = await analyticsService.runCronJob(authToken, 'gnn_graph_sync', true);
      const status = res.data?.data?.run?.status;
      if (status === 'success') {
        await onAfterGnnRetrain();
        onNotify('Đã huấn luyện lại đồ thị GNN theo trọng số mới.');
      } else {
        onNotify(res.data?.data?.run?.summary || 'Huấn luyện lại GNN thất bại.');
      }
    } catch (err: any) {
      onNotify(err?.response?.data?.message || 'Không thể huấn luyện lại GNN.');
    } finally {
      setRetraining(false);
    }
  };

  const blendSum = blendWeights.cosine + blendWeights.gnn + blendWeights.coPurchase;

  return (
    <div className="space-y-6">
      {/* Event Weights */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Trọng số hành vi người dùng</h2>
            {config?.updatedAt && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Cập nhật gần nhất: {new Date(config.updatedAt).toLocaleString('vi-VN')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={fetchConfig}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>

        <div className="space-y-3">
          {EVENT_ROWS.map((row) => {
            const val = eventWeights[row.key];
            return (
              <div
                key={row.key}
                className="grid grid-cols-1 sm:grid-cols-[200px_1fr_90px] items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800">{row.label}</div>
                  <div className="text-[10px] font-mono text-slate-400">{row.key}</div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.1}
                  value={val}
                  onChange={(e) =>
                    setEventWeights((prev) => ({ ...prev, [row.key]: Number(e.target.value) }))
                  }
                  className="w-full accent-slate-900 cursor-pointer"
                />
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={val}
                  onChange={(e) =>
                    setEventWeights((prev) => ({
                      ...prev,
                      [row.key]: Math.min(10, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-center text-slate-900"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Blend Weights & EMA/Decay */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Trọng số trộn xếp hạng tầng 2</h2>
            <span className="text-[11px] font-mono text-slate-500">
              Tổng: {blendSum.toFixed(2)} (tự chuẩn hóa về 1.00)
            </span>
          </div>

          <div className="space-y-3">
            {BLEND_ROWS.map((row) => {
              const val = blendWeights[row.key];
              const pct = blendSum > 0 ? Math.round((val / blendSum) * 100) : 0;
              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[1fr_76px_46px] items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80"
                >
                  <span className="text-xs font-semibold text-slate-800">{row.label}</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={val}
                    onChange={(e) =>
                      setBlendWeights((prev) => ({
                        ...prev,
                        [row.key]: Math.min(1, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-center text-slate-900"
                  />
                  <span className="text-xs font-mono text-slate-500 text-right">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Tham số hồ sơ sở thích</h2>

          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">Hệ số cập nhật EMA (γ)</span>
                <input
                  type="number"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={emaGamma}
                  onChange={(e) =>
                    setEmaGamma(Math.min(1, Math.max(0.05, Number(e.target.value) || 0.35)))
                  }
                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-center"
                />
              </div>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={emaGamma}
                onChange={(e) => setEmaGamma(Number(e.target.value))}
                className="w-full accent-slate-900 cursor-pointer"
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">Suy giảm theo thời gian (λ / giờ)</span>
                <input
                  type="number"
                  min={0.001}
                  max={1}
                  step={0.005}
                  value={timeDecayLambda}
                  onChange={(e) =>
                    setTimeDecayLambda(Math.min(1, Math.max(0.001, Number(e.target.value) || 0.03)))
                  }
                  className="w-20 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-mono font-semibold text-center"
                />
              </div>
              <input
                type="range"
                min={0.005}
                max={0.2}
                step={0.005}
                value={Math.min(0.2, timeDecayLambda)}
                onChange={(e) => setTimeDecayLambda(Number(e.target.value))}
                className="w-full accent-slate-900 cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleRetrainGnn}
          disabled={retraining || saving}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
        >
          {retraining ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          <span>{retraining ? 'Đang huấn luyện GNN...' : 'Huấn luyện lại GNN theo trọng số hiện tại'}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw size={13} />
            <span>Mặc định</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Save size={13} />
            <span>{saving ? 'Đang lưu...' : 'Lưu cấu hình'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
