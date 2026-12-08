import { useState, useEffect, useCallback } from 'react';
import {
   Settings,
   DollarSign,
   CreditCard,
   FileDown,
   Save,
   FolderTree,
   Plus,
   Check,
   Trash2,
   Loader2,
   Edit3,
   Eye,
   EyeOff,
   X,
} from 'lucide-react';
import { adminService } from '@/services/adminService';

interface SettingsTabProps {
   showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
   showConfirm: (message: string, onConfirm: () => void) => void;
}

export const SettingsTab = ({ showToast, showConfirm }: SettingsTabProps) => {
   const [settings, setSettings] = useState<any[]>([]);
   const [categories, setCategories] = useState<any[]>([]);
   const [loading, setLoading] = useState(true);
   const [editValues, setEditValues] = useState<Record<string, string>>({});
   const [savingKey, setSavingKey] = useState<string | null>(null);
   const [showCatForm, setShowCatForm] = useState(false);
   const [editingCatId, setEditingCatId] = useState<number | null>(null);
   const [catForm, setCatForm] = useState<{ name: string; description: string; parent_id: string; is_active: boolean }>({
      name: '',
      description: '',
      parent_id: '',
      is_active: true,
   });

   const fetchAll = useCallback(async () => {
      setLoading(true);
      try {
         const [settingsRes, catRes] = await Promise.all([
            adminService.getSettings(),
            adminService.getCategories(),
         ]);
         setSettings(settingsRes.data || []);
         setCategories(catRes.data || []);
         // Init edit values
         const vals: Record<string, string> = {};
         (settingsRes.data || []).forEach((s: any) => { vals[s.setting_key] = s.setting_value; });
         setEditValues(vals);
      } catch (e) {
         console.error(e);
      } finally {
         setLoading(false);
      }
   }, []);

   useEffect(() => { fetchAll(); }, [fetchAll]);

   const handleSaveSetting = async (key: string) => {
      setSavingKey(key);
      try {
         await adminService.updateSetting(key, editValues[key]);
         showToast("Cập nhật thông số thành công!", "success");
         fetchAll();
      } catch (e: any) {
         showToast(e.response?.data?.message || "Lỗi cập nhật", "error");
      } finally {
         setSavingKey(null);
      }
   };

   const resetCatForm = () => {
      setCatForm({ name: '', description: '', parent_id: '', is_active: true });
      setEditingCatId(null);
      setShowCatForm(false);
   };

   const handleSaveCategory = async () => {
      if (!catForm.name.trim()) return showToast("Tên danh mục là bắt buộc", "error");
      try {
         const payload = {
            name: catForm.name.trim(),
            description: catForm.description.trim(),
            parent_id: catForm.parent_id ? Number(catForm.parent_id) : null,
            is_active: catForm.is_active ? 1 : 0,
         };
         if (editingCatId) {
            await adminService.updateCategory(editingCatId, payload);
            showToast("Cập nhật danh mục thành công!", "success");
         } else {
            await adminService.createCategory(payload);
            showToast("Tạo danh mục thành công!", "success");
         }
         resetCatForm();
         fetchAll();
      } catch (e: any) {
         showToast(e.response?.data?.message || "Lỗi lưu danh mục", "error");
      }
   };

   const handleEditCategory = (cat: any) => {
      setEditingCatId(Number(cat.id));
      setCatForm({
         name: cat.name || '',
         description: cat.description || '',
         parent_id: cat.parent_id ? String(cat.parent_id) : '',
         is_active: cat.is_active !== false && cat.is_active !== 0,
      });
      setShowCatForm(true);
   };

   const handleToggleCategoryActive = async (cat: any) => {
      const nextActive = !(cat.is_active !== false && cat.is_active !== 0);
      try {
         await adminService.updateCategory(cat.id, { is_active: nextActive ? 1 : 0 });
         showToast(nextActive ? "Đã kích hoạt danh mục!" : "Đã ẩn danh mục!", "success");
         fetchAll();
      } catch (e: any) {
         showToast(e.response?.data?.message || "Lỗi cập nhật trạng thái danh mục", "error");
      }
   };

   const handleDeleteCategory = (id: number) => {
      showConfirm("Xác nhận xóa danh mục này?", async () => {
         try {
            await adminService.deleteCategory(id);
            showToast("Xóa danh mục thành công!", "success");
            fetchAll();
         } catch (e: any) {
            showToast(e.response?.data?.message || "Lỗi xóa danh mục", "error");
         }
      });
   };

   // Nhóm settings hiển thị đẹp
   const financialSettings = [
      { key: 'default_commission_rate', label: 'Tỷ lệ chiết khấu sàn', unit: '%', icon: <DollarSign size={18} className="text-green-500" /> },
      { key: 'payment_gateway_fee', label: 'Phí cổng thanh toán', unit: '%', icon: <CreditCard size={18} className="text-blue-500" /> },
      { key: 'tax_rate', label: 'Thuế giao dịch', unit: '%', icon: <FileDown size={18} className="text-purple-500" /> },
   ];

   if (loading) {
      return (
         <div className="flex items-center justify-center py-32">
            <Loader2 size={32} className="animate-spin text-gray-400" />
         </div>
      );
   }

   return (
      <div className="space-y-10">
         <div>
            <h1 className="text-3xl font-serif font-black tracking-tighter uppercase">Cấu hình thông số hệ thống</h1>
            <p className="text-gray-400 font-medium text-sm mt-1 italic">Thiết lập định mức tài chính và danh mục gốc cho sàn thương mại</p>
         </div>

         {/* Cấu hình tài chính */}
         <div className="bg-white border-2 border-black rounded-[2rem] p-8 shadow-sm">
            <h3 className="text-lg font-black uppercase tracking-tighter mb-8 flex items-center gap-3">
               <Settings size={20} /> Cấu hình tài chính cố định
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
               {financialSettings.map(fs => {
                  const current = editValues[fs.key] || '';
                  const original = settings.find((s: any) => s.setting_key === fs.key)?.setting_value || '';
                  const changed = current !== original;

                  return (
                     <div key={fs.key} className="border-2 border-black/10 rounded-2xl p-6 hover:border-black transition-all">
                        <div className="flex items-center gap-3 mb-4">
                           <div className="w-10 h-10 bg-gray-50 rounded-xl flex items-center justify-center border-2 border-black/5">{fs.icon}</div>
                           <label className="text-xs font-black uppercase tracking-widest text-gray-500">{fs.label}</label>
                        </div>
                        <div className="flex items-center gap-2">
                           <input
                              type="number" step="0.01" value={current}
                              onChange={e => setEditValues({ ...editValues, [fs.key]: e.target.value })}
                              className="flex-grow border-2 border-black rounded-xl px-4 py-3 font-black text-lg focus:outline-none focus:ring-4 focus:ring-red-500/10 text-center"
                           />
                           <span className="text-lg font-black text-gray-400">{fs.unit}</span>
                        </div>
                        {changed && (
                           <button
                              onClick={() => handleSaveSetting(fs.key)} disabled={savingKey === fs.key}
                              className="mt-4 w-full py-2.5 border-2 border-black rounded-xl font-black text-xs uppercase tracking-widest bg-red-600 text-white hover:bg-red-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                           >
                              {savingKey === fs.key ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Lưu thay đổi
                           </button>
                        )}
                     </div>
                  );
               })}
            </div>
         </div>

         {/* Cấu hình ví điểm */}
         <div className="bg-white border-2 border-black rounded-[2rem] p-8 shadow-sm">
            <h3 className="text-lg font-black uppercase tracking-tighter mb-8 flex items-center gap-3">
               <DollarSign size={20} /> Quy định ví điểm
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
               {[
                  { key: 'LOYALTY_POINT_EARN_RATE', label: 'Tỷ lệ tích điểm', unit: 'VND = 1 Điểm', icon: <DollarSign size={18} className="text-orange-500" /> },
                  { key: 'LOYALTY_POINT_REDEEM_RATE', label: 'Tỷ lệ quy đổi điểm', unit: 'VND = 1 Điểm', icon: <CreditCard size={18} className="text-orange-500" /> },
               ].map(fs => {
                  const current = editValues[fs.key] || '';
                  const original = settings.find((s: any) => s.setting_key === fs.key)?.setting_value || '';
                  const changed = current !== original;

                  return (
                     <div key={fs.key} className="border-2 border-black/10 rounded-2xl p-6 hover:border-black transition-all">
                        <div className="flex items-center gap-3 mb-4">
                           <div className="w-10 h-10 bg-gray-50 rounded-xl flex items-center justify-center border-2 border-black/5">{fs.icon}</div>
                           <label className="text-xs font-black uppercase tracking-widest text-gray-500">{fs.label}</label>
                        </div>
                        <div className="flex items-center gap-2">
                           <input
                              type="number" step="1" value={current}
                              onChange={e => setEditValues({ ...editValues, [fs.key]: e.target.value })}
                              className="flex-grow border-2 border-black rounded-xl px-4 py-3 font-black text-lg focus:outline-none focus:ring-4 focus:ring-red-500/10 text-center"
                           />
                           <span className="text-lg font-black text-gray-400">{fs.unit}</span>
                        </div>
                        {changed && (
                           <button
                              onClick={() => handleSaveSetting(fs.key)} disabled={savingKey === fs.key}
                              className="mt-4 w-full py-2.5 border-2 border-black rounded-xl font-black text-xs uppercase tracking-widest bg-red-600 text-white hover:bg-red-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                           >
                              {savingKey === fs.key ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Lưu thay đổi
                           </button>
                        )}
                     </div>
                  );
               })}
            </div>
         </div>

         {/* Ngành hàng & Danh mục toàn sàn */}
         <div className="bg-white border-2 border-black rounded-[2rem] p-8 shadow-sm">
            <div className="flex flex-wrap justify-between items-center gap-4 mb-8">
               <div>
                  <h3 className="text-lg font-black uppercase tracking-tighter flex items-center gap-3">
                     <FolderTree size={20} /> Quản lý Ngành hàng & Danh mục toàn sàn
                  </h3>
                  <p className="text-xs font-bold text-gray-400 mt-1">
                     Cấp 1 là Ngành hàng chính của Shop; các cấp con bên dưới là Danh mục sản phẩm.
                  </p>
               </div>
               <button
                  onClick={() => {
                     if (showCatForm && !editingCatId) {
                        resetCatForm();
                     } else {
                        setEditingCatId(null);
                        setCatForm({ name: '', description: '', parent_id: '', is_active: true });
                        setShowCatForm(true);
                     }
                  }}
                  className="px-6 py-3 border-2 border-black rounded-xl font-black text-xs uppercase tracking-widest bg-black text-white hover:bg-red-600 transition-all shadow-subtle active:translate-x-[2px] active:translate-y-[2px] active:shadow-none flex items-center gap-2 whitespace-nowrap"
               >
                  <Plus size={14} /> Thêm ngành hàng / danh mục
               </button>
            </div>

            {showCatForm && (
               <div className="mb-8 p-6 bg-gray-50 border-2 border-black rounded-2xl space-y-4">
                  <div className="flex items-center justify-between">
                     <h4 className="text-sm font-black uppercase">
                        {editingCatId ? "Chỉnh sửa ngành hàng / danh mục" : "Thêm mới ngành hàng / danh mục"}
                     </h4>
                     <button onClick={resetCatForm} className="p-1.5 rounded-lg hover:bg-gray-200 text-gray-500">
                        <X size={16} />
                     </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                     <div>
                        <label className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2 block">Tên *</label>
                        <input
                           type="text" value={catForm.name}
                           onChange={e => setCatForm({ ...catForm, name: e.target.value })}
                           placeholder="VD: Thời trang Nam, Áo thun..."
                           className="w-full border-2 border-black rounded-xl px-4 py-3 font-bold text-sm bg-white focus:outline-none focus:ring-4 focus:ring-red-500/10"
                        />
                     </div>
                     <div>
                        <label className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2 block">Thuộc ngành hàng / danh mục cha</label>
                        <select
                           value={catForm.parent_id}
                           onChange={e => setCatForm({ ...catForm, parent_id: e.target.value })}
                           className="w-full border-2 border-black rounded-xl px-4 py-3 font-bold text-sm bg-white focus:outline-none focus:ring-4 focus:ring-red-500/10"
                        >
                           <option value="">-- Ngành hàng gốc (Cấp 1) --</option>
                           {categories
                              .filter((c: any) => Number(c.id) !== Number(editingCatId))
                              .map((c: any) => (
                                 <option key={c.id} value={c.id}>
                                    {c.parent_id ? `↳ ${c.name}` : `[Ngành hàng] ${c.name}`}
                                 </option>
                              ))}
                        </select>
                     </div>
                     <div>
                        <label className="text-xs font-black uppercase tracking-widest text-gray-400 mb-2 block">Mô tả</label>
                        <input
                           type="text" value={catForm.description}
                           onChange={e => setCatForm({ ...catForm, description: e.target.value })}
                           placeholder="Mô tả ngắn"
                           className="w-full border-2 border-black rounded-xl px-4 py-3 font-bold text-sm bg-white focus:outline-none focus:ring-4 focus:ring-red-500/10"
                        />
                     </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                     <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                           type="checkbox"
                           checked={catForm.is_active}
                           onChange={e => setCatForm({ ...catForm, is_active: e.target.checked })}
                           className="w-4 h-4 accent-black"
                        />
                        Đang kích hoạt (hiển thị toàn sàn)
                     </label>
                     <div className="flex gap-3">
                        <button onClick={handleSaveCategory} className="px-6 py-2.5 border-2 border-black rounded-xl font-black text-xs uppercase tracking-widest bg-red-600 text-white hover:bg-red-700 transition-all flex items-center gap-2 whitespace-nowrap">
                           <Check size={12} /> {editingCatId ? "Lưu thay đổi" : "Tạo mới"}
                        </button>
                        <button onClick={resetCatForm} className="px-5 py-2.5 border-2 border-black rounded-xl font-black text-xs uppercase tracking-widest bg-white hover:bg-gray-100 transition-all whitespace-nowrap">
                           Hủy
                        </button>
                     </div>
                  </div>
               </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
               {categories.filter((c: any) => !c.parent_id).map((root: any) => {
                  const directChildren = categories.filter((c: any) => Number(c.parent_id) === Number(root.id));
                  const rootActive = root.is_active !== false && root.is_active !== 0;
                  return (
                     <div key={root.id} className={`border-2 rounded-2xl p-5 transition-all ${rootActive ? 'border-black/20 hover:border-black bg-white' : 'border-dashed border-gray-300 bg-gray-50 opacity-75'}`}>
                        <div className="flex items-center justify-between gap-3 pb-3 border-b border-black/10">
                           <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center text-red-600 font-black border-2 border-black/10 shrink-0">
                                 {root.name[0]}
                              </div>
                              <div className="min-w-0">
                                 <div className="flex items-center gap-2 flex-wrap">
                                    <p className="text-sm font-black truncate">{root.name}</p>
                                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${rootActive ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'}`}>
                                       {rootActive ? 'Ngành hàng' : 'Đang ẩn'}
                                    </span>
                                 </div>
                                 <p className="text-xs text-gray-400 font-bold truncate">{root.slug}</p>
                              </div>
                           </div>
                           <div className="flex items-center gap-1 shrink-0">
                              <button
                                 onClick={() => {
                                    setEditingCatId(null);
                                    setCatForm({ name: '', description: '', parent_id: String(root.id), is_active: true });
                                    setShowCatForm(true);
                                 }}
                                 className="p-2 rounded-xl text-gray-500 hover:text-black hover:bg-gray-100 transition-all"
                                 title="Thêm danh mục con vào ngành hàng này"
                              >
                                 <Plus size={14} />
                              </button>
                              <button
                                 onClick={() => handleEditCategory(root)}
                                 className="p-2 rounded-xl text-gray-500 hover:text-blue-600 hover:bg-blue-50 transition-all"
                                 title="Sửa ngành hàng"
                              >
                                 <Edit3 size={14} />
                              </button>
                              <button
                                 onClick={() => handleToggleCategoryActive(root)}
                                 className="p-2 rounded-xl text-gray-500 hover:text-amber-600 hover:bg-amber-50 transition-all"
                                 title={rootActive ? "Ẩn ngành hàng" : "Kích hoạt ngành hàng"}
                              >
                                 {rootActive ? <Eye size={14} /> : <EyeOff size={14} />}
                              </button>
                              <button
                                 onClick={() => handleDeleteCategory(root.id)}
                                 className="p-2 rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50 transition-all"
                                 title="Xóa ngành hàng"
                              >
                                 <Trash2 size={14} />
                              </button>
                           </div>
                        </div>

                        <div className="mt-3 space-y-1.5">
                           {directChildren.length === 0 ? (
                              <p className="text-xs text-gray-400 italic">Chưa có danh mục con.</p>
                           ) : (
                              directChildren.map((child: any) => {
                                 const grandChildren = categories.filter((gc: any) => Number(gc.parent_id) === Number(child.id));
                                 const childActive = child.is_active !== false && child.is_active !== 0;
                                 return (
                                    <div key={child.id} className="space-y-1">
                                       <div className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs ${childActive ? 'bg-gray-50' : 'bg-gray-100 opacity-60'}`}>
                                          <span className="font-bold text-gray-800 truncate">
                                             • {child.name} {!childActive && <em className="text-gray-400">(Ẩn)</em>}
                                          </span>
                                          <div className="flex items-center gap-1 shrink-0">
                                             <button onClick={() => handleEditCategory(child)} className="p-1 text-gray-400 hover:text-blue-600" title="Sửa">
                                                <Edit3 size={12} />
                                             </button>
                                             <button onClick={() => handleToggleCategoryActive(child)} className="p-1 text-gray-400 hover:text-amber-600" title={childActive ? "Ẩn" : "Hiện"}>
                                                {childActive ? <Eye size={12} /> : <EyeOff size={12} />}
                                             </button>
                                             <button onClick={() => handleDeleteCategory(child.id)} className="p-1 text-gray-400 hover:text-red-600" title="Xóa">
                                                <Trash2 size={12} />
                                             </button>
                                          </div>
                                       </div>
                                       {grandChildren.map((gc: any) => {
                                          const gcActive = gc.is_active !== false && gc.is_active !== 0;
                                          return (
                                             <div key={gc.id} className={`ml-5 flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px] ${gcActive ? 'bg-gray-50/70' : 'bg-gray-100 opacity-60'}`}>
                                                <span className="font-semibold text-gray-600 truncate">
                                                   ↳ {gc.name} {!gcActive && <em className="text-gray-400">(Ẩn)</em>}
                                                </span>
                                                <div className="flex items-center gap-1 shrink-0">
                                                   <button onClick={() => handleEditCategory(gc)} className="p-1 text-gray-400 hover:text-blue-600" title="Sửa">
                                                      <Edit3 size={11} />
                                                   </button>
                                                   <button onClick={() => handleToggleCategoryActive(gc)} className="p-1 text-gray-400 hover:text-amber-600" title={gcActive ? "Ẩn" : "Hiện"}>
                                                      {gcActive ? <Eye size={11} /> : <EyeOff size={11} />}
                                                   </button>
                                                   <button onClick={() => handleDeleteCategory(gc.id)} className="p-1 text-gray-400 hover:text-red-600" title="Xóa">
                                                      <Trash2 size={11} />
                                                   </button>
                                                </div>
                                             </div>
                                          );
                                       })}
                                    </div>
                                 );
                              })
                           )}
                        </div>
                     </div>
                  );
               })}
            </div>
         </div>
      </div>
   );
};
