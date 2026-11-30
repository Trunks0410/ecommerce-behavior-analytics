import React, { useState } from 'react';
import { SectionCard } from '../common/AnalyticsPrimitives';
import type { ProductFilterPill } from '../../types/analytics.types';

interface ProductsTabProps {
  productInsights: {
    lowConversion?: any[];
    highWishlistNoBuy?: any[];
    outOfStockHot?: any[];
    allTop?: any[];
    coPurchasePairs?: any[];
  };
}

export const ProductsTab: React.FC<ProductsTabProps> = ({ productInsights }) => {
  const [productPill, setProductPill] = useState<ProductFilterPill>('lowConversion');
  const currentProducts = productInsights[productPill] || [];
  const coPurchasePairs = productInsights.coPurchasePairs || [];

  return (
    <div className="space-y-6">
      <SectionCard
        title="Sản phẩm nào cần tối ưu hoặc đẩy tồn kho?"
        subtitle="Lọc nhanh nhóm sản phẩm cần sửa giá/ảnh, tặng voucher hoặc báo nhà bán nhập hàng"
        rightSlot={
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['lowConversion', 'Xem nhiều ít mua'],
                ['highWishlistNoBuy', 'Nhiều yêu thích'],
                ['outOfStockHot', 'Hết hàng vẫn xem nhiều'],
                ['allTop', 'Tất cả Top xem'],
              ] as [ProductFilterPill, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setProductPill(key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  productPill === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label} ({(productInsights[key] || []).length})
              </button>
            ))}
          </div>
        }
      >
        {currentProducts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Sản phẩm</th>
                  <th className="py-2 pr-3">Danh mục</th>
                  <th className="py-2 pr-3 text-right">Giá</th>
                  <th className="py-2 pr-3 text-right">Lượt xem</th>
                  <th className="py-2 pr-3 text-right">Đã bán</th>
                  <th className="py-2 pr-3 text-right">Yêu thích</th>
                  <th className="py-2 text-right">Tồn kho</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {currentProducts.map((p: any) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 max-w-xs truncate">{p.name}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{p.category}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {Number(p.price).toLocaleString('vi-VN')} ₫
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{p.views}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {p.sold} ({p.conversionRate}%)
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-rose-600">{p.wishlists}</td>
                    <td
                      className={`py-2.5 text-right font-mono font-bold ${
                        p.stock <= 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {p.stock}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-400">Chưa có sản phẩm nào khớp điều kiện lọc này.</p>
        )}
      </SectionCard>

      <SectionCard title="Cặp sản phẩm hay được mua cùng nhau (Gợi ý tạo Combo)">
        {coPurchasePairs.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {coPurchasePairs.map((pair: any, idx: number) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-semibold text-slate-900 truncate">{pair.productAName}</div>
                  <div className="text-slate-500 truncate">+ {pair.productBName}</div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-mono font-bold shrink-0">
                  {pair.affinityScore}% đi kèm
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            Chưa có dữ liệu cặp sản phẩm mua kèm (đợi cron 02:00 AM tổng hợp đơn hàng).
          </p>
        )}
      </SectionCard>
    </div>
  );
};
