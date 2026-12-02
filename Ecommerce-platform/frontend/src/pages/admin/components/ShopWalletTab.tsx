import { useState, useEffect, useCallback } from 'react';
import {
   RefreshCw,
   Store,
   Loader2,
   CheckCircle2,
   Clock,
   Wallet,
   Search,
} from 'lucide-react';
import { adminService } from '@/services/adminService';

interface ShopWalletTabProps {
   showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
   showConfirm: (message: string, onConfirm: () => void) => void;
}

export const ShopWalletTab = ({ showToast, showConfirm }: ShopWalletTabProps) => {
   const [wallets, setWallets] = useState<any[]>([]);
   const [loading, setLoading] = useState(true);
   const [searchTerm, setSearchTerm] = useState("");

   const fetchData = useCallback(async () => {
      setLoading(true);
      try {
         const res = await adminService.getShopWallets();
         setWallets(res.data || []);
      } catch (e: any) {
         console.error(e);
         showToast(e.response?.data?.message || "Lỗi tải thông tin ví shop", "error");
      } finally {
         setLoading(false);
      }
   }, [showToast]);

   useEffect(() => {
      fetchData();
   }, [fetchData]);

   const handleDisburse = (shopId: number | string, shopName: string, amount: number) => {
      showConfirm(`Bạn có chắc chắn muốn giải ngân ${fmt(amount)}₫ số dư đóng băng cho shop "${shopName}"? Số tiền này sẽ được chuyển thành số dư khả dụng và shop có thể rút về ngân hàng.`, async () => {
         try {
            await adminService.disburseShopWallet(shopId);
            showToast(`Giải ngân thành công cho shop "${shopName}"!`, "success");
            fetchData();
         } catch (e: any) {
            showToast(e.response?.data?.message || "Lỗi giải ngân ví shop", "error");
         }
      });
   };

   const fmt = (n: number) => new Intl.NumberFormat("vi-VN").format(Math.round(n || 0));

   const filteredWallets = wallets.filter(w =>
      w.shop_name.toLowerCase().includes(searchTerm.toLowerCase())
   );

   // Summary stats
   const totalShops = wallets.length;
   const totalOrders = wallets.reduce((s, w) => s + (w.order_count || 0), 0);
   const totalPending = wallets.reduce((s, w) => s + (w.pending_balance || 0), 0);
   const totalAvailable = wallets.reduce((s, w) => s + (w.available_balance || 0), 0);

   return (
      <div className="space-y-8 text-left">
         <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4">
            <div>
               <h1 className="text-3xl font-serif font-black tracking-tighter uppercase">Quản lý ví & tiền Shop</h1>
               <p className="text-gray-400 font-medium text-sm mt-1 italic">
                  Kiểm soát dòng tiền tạm giữ, phí ship, chiết khấu và giải ngân doanh thu cho từng gian hàng
               </p>
            </div>
            <div className="flex items-center gap-3 w-full lg:w-auto">
               <div className="relative flex-grow lg:flex-grow-0 lg:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                  <input
                     type="text"
                     placeholder="Tìm tên shop..."
                     value={searchTerm}
                     onChange={(e) => setSearchTerm(e.target.value)}
                     className="w-full bg-white border-2 border-black pl-10 pr-4 py-2 rounded-xl text-xs font-bold focus:outline-none transition-all focus:ring-4 focus:ring-primary/10"
                  />
               </div>
               <button
                  onClick={fetchData}
                  className="p-3 border-2 border-black rounded-xl hover:bg-gray-50 transition-all active:translate-y-1 bg-white shrink-0"
               >
                  <RefreshCw size={18} />
               </button>
            </div>
         </div>

         {/* Summary Cards */}
         <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[
               { label: "Tổng số shop", value: totalShops, icon: <Store className="text-[#F97316]" /> },
               { label: "Tổng đơn hoàn tất", value: totalOrders, icon: <CheckCircle2 className="text-emerald-600" /> },
               { label: "Doanh thu tạm giữ", value: `${fmt(totalPending)}₫`, icon: <Clock className="text-amber-500" /> },
               { label: "Số dư khả dụng", value: `${fmt(totalAvailable)}₫`, icon: <Wallet className="text-emerald-600" /> },
            ].map((s, i) => (
               <div key={i} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex items-center gap-4">
                  <div className="w-11 h-11 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-center shrink-0">{s.icon}</div>
                  <div className="min-w-0">
                     <p className="text-xs font-bold text-slate-500 uppercase tracking-wider leading-tight mb-1">{s.label}</p>
                     <p className="text-xl font-bold text-[#1E293B] tracking-tight leading-none">{s.value}</p>
                  </div>
               </div>
            ))}
         </div>

         {/* Wallets Table - No horizontal scroll */}
         <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
            {loading ? (
               <div className="flex items-center justify-center py-20">
                  <Loader2 size={32} className="animate-spin text-[#F97316]" />
               </div>
            ) : filteredWallets.length === 0 ? (
               <div className="text-center py-20">
                  <Store size={48} className="mx-auto text-slate-300 mb-4" />
                  <p className="text-slate-400 font-bold text-xs uppercase tracking-wider">Không tìm thấy gian hàng nào</p>
               </div>
            ) : (
               <div className="w-full">
                  <table className="w-full text-left border-collapse">
                     <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                           <th className="px-4 py-3.5">Gian hàng</th>
                           <th className="px-3 py-3.5 text-center whitespace-nowrap">Hôm nay</th>
                           <th className="px-3 py-3.5 text-right whitespace-nowrap">Tổng thu hộ</th>
                           <th className="px-3 py-3.5 text-right whitespace-nowrap">Phí ship</th>
                           <th className="px-3 py-3.5 text-right whitespace-nowrap">Tạm giữ</th>
                           <th className="px-3 py-3.5 text-right whitespace-nowrap">Khả dụng</th>
                           <th className="px-3 py-3.5 text-center whitespace-nowrap">Trạng thái</th>
                           <th className="px-4 py-3.5 text-center whitespace-nowrap">Thao tác</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-slate-100">
                        {filteredWallets.map((wallet) => {
                           const isPending = wallet.pending_balance > 0;
                           const hasOrders = wallet.order_count > 0;

                           return (
                              <tr key={wallet.shop_id} className="hover:bg-orange-50/30 transition-colors">
                                 <td className="px-4 py-3.5">
                                    <div className="flex items-center gap-2.5">
                                       <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                                          {wallet.shop_logo ? <img src={wallet.shop_logo} alt="" className="w-full h-full object-cover" /> : <Store size={14} className="text-slate-400" />}
                                       </div>
                                       <div className="min-w-0">
                                          <p className="text-xs font-bold text-[#1E293B] truncate">{wallet.shop_name}</p>
                                          <p className="text-[11px] text-slate-400 font-medium">ID #{wallet.shop_id} · {wallet.order_count} đơn</p>
                                       </div>
                                    </div>
                                 </td>
                                 <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                    <div className="text-xs font-bold text-[#1E293B]">{wallet.today_order_count || 0} đơn</div>
                                    <div className="text-[11px] text-slate-500">{fmt(wallet.today_revenue || 0)}₫</div>
                                 </td>
                                 <td className="px-3 py-3.5 text-right font-semibold text-xs text-[#1E293B] whitespace-nowrap">
                                    {fmt(wallet.total_revenue)}₫
                                 </td>
                                 <td className="px-3 py-3.5 text-right font-semibold text-xs text-rose-600 whitespace-nowrap">
                                    -{fmt(wallet.total_shipping_fee)}₫
                                 </td>
                                 <td className="px-3 py-3.5 text-right font-semibold text-xs text-amber-600 whitespace-nowrap">
                                    {fmt(wallet.pending_balance)}₫
                                 </td>
                                 <td className="px-3 py-3.5 text-right font-bold text-xs text-emerald-600 whitespace-nowrap">
                                    {fmt(wallet.available_balance)}₫
                                 </td>
                                 <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                    {isPending ? (
                                       <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border border-amber-200 bg-amber-50 text-amber-700 whitespace-nowrap">
                                          <Clock size={11} /> Chờ giải ngân
                                       </span>
                                    ) : hasOrders ? (
                                       <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 whitespace-nowrap">
                                          <CheckCircle2 size={11} /> Đã giải ngân
                                       </span>
                                    ) : (
                                       <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full border border-slate-200 bg-slate-100 text-slate-500 whitespace-nowrap">
                                          Chưa phát sinh
                                       </span>
                                    )}
                                 </td>
                                 <td className="px-4 py-3.5 text-center whitespace-nowrap">
                                    <button
                                       disabled={!isPending}
                                       onClick={() => handleDisburse(wallet.shop_id, wallet.shop_name, wallet.pending_balance)}
                                       className={`px-3 py-1.5 rounded-lg font-semibold text-xs transition-all whitespace-nowrap cursor-pointer ${
                                          isPending
                                             ? "bg-[#F97316] text-white hover:bg-orange-600 shadow-2xs"
                                             : "bg-slate-100 text-slate-400 cursor-not-allowed"
                                       }`}
                                    >
                                       Giải ngân
                                    </button>
                                 </td>
                              </tr>
                           );
                        })}
                     </tbody>
                  </table>
               </div>
            )}
         </div>
      </div>
   );
};
