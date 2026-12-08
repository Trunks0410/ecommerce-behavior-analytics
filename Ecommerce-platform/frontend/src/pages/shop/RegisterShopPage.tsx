import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Store, ChevronLeft, ChevronDown, X } from "lucide-react";
import { vendorService } from "@/services/vendorService";
import { categoryService } from "@/services/categoryService";
import { useAppDispatch } from "@/app/stores/hooks";
import { initAuthThunk } from "@/app/stores/slices/authSlice";
import { AddressCombobox, ComboboxOption } from "@/shared/components/address/AddressCombobox";
import { AddressMapPicker } from "@/shared/components/address/AddressMapPicker";
import {
  getProvinces34,
  getWardsByProvinceCode,
  VNProvince,
  VNWard,
} from "@/shared/services/vietnamAddressApi";

const RegisterShopPage = () => {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [loading, setLoading] = useState(false);
  const [industryOpen, setIndustryOpen] = useState(false);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [agreedPolicy, setAgreedPolicy] = useState(false);
  const industryRef = useRef<HTMLDivElement>(null);

  const [rootIndustries, setRootIndustries] = useState<Array<{ id: number; name: string }>>([]);
  const [provincesList, setProvincesList] = useState<VNProvince[]>([]);
  const [wardsList, setWardsList] = useState<VNWard[]>([]);
  const [selectedProvinceCode, setSelectedProvinceCode] = useState<string | null>(null);
  const [isLoadingWards, setIsLoadingWards] = useState(false);

  const [pickupProvince, setPickupProvince] = useState("");
  const [pickupWard, setPickupWard] = useState("");
  const [pickupStreet, setPickupStreet] = useState("");

  const [registerForm, setRegisterForm] = useState({
    name: "",
    phone: "",
    industry: "",
    primary_industry_id: null as number | null,
    secondary_industry_ids: [] as number[],
    address: "",
    description: "",
  });

  useEffect(() => {
    getProvinces34().then(setProvincesList).catch(() => {});
    categoryService
      .getAllCategories()
      .then((res) => {
        const all = Array.isArray(res) ? res : (res as any)?.data || [];
        const roots = all.filter((c: any) => !c.parent_id);
        setRootIndustries(roots);
        if (roots.length > 0) {
          setRegisterForm((prev) => ({
            ...prev,
            primary_industry_id: prev.primary_industry_id ?? Number(roots[0].id),
            industry: prev.industry || roots[0].name,
          }));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedProvinceCode) {
      setWardsList([]);
      return;
    }
    setIsLoadingWards(true);
    getWardsByProvinceCode(selectedProvinceCode)
      .then(setWardsList)
      .catch(() => setWardsList([]))
      .finally(() => setIsLoadingWards(false));
  }, [selectedProvinceCode]);

  useEffect(() => {
    const composed = [pickupStreet.trim(), pickupWard.trim(), pickupProvince.trim()]
      .filter(Boolean)
      .join(", ");
    setRegisterForm((prev) => ({ ...prev, address: composed }));
  }, [pickupStreet, pickupWard, pickupProvince]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (industryRef.current && !industryRef.current.contains(event.target as Node)) {
        setIndustryOpen(false);
      }
    };
    if (industryOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [industryOpen]);

  const provinceOptions: ComboboxOption[] = useMemo(
    () =>
      provincesList.map((p) => ({
        value: p.name,
        label: p.name,
        code: p.code,
      })),
    [provincesList]
  );

  const wardOptions: ComboboxOption[] = useMemo(
    () =>
      wardsList.map((w) => ({
        value: w.name,
        label: w.name,
        code: w.code,
      })),
    [wardsList]
  );

  const handleRegisterShopSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registerForm.primary_industry_id) {
      alert("Vui lòng chọn ngành hàng chính cho gian hàng!");
      return;
    }
    if (!pickupProvince.trim() || !pickupWard.trim() || !pickupStreet.trim()) {
      alert("Vui lòng chọn đầy đủ Tỉnh/Thành phố, Phường/Xã và nhập địa chỉ cụ thể kho lấy hàng!");
      return;
    }
    setLoading(true);
    try {
      const fullAddress = [pickupStreet.trim(), pickupWard.trim(), pickupProvince.trim()]
        .filter(Boolean)
        .join(", ");
      const res = await vendorService.registerShop({
        ...registerForm,
        address: fullAddress,
      });
      if (res && res.data) {
        alert("Khởi tạo gian hàng thành công!");
        // Cập nhật lại thông tin user để nhận role mới (VENDOR)
        await dispatch(initAuthThunk());
        navigate("/vendor");
      }
    } catch (err: any) {
      console.error(err);
      alert(
        err.response?.data?.message || "Đăng ký thất bại. Vui lòng thử lại!",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F4F0] pt-24 pb-12 px-6">
      <div className="max-w-2xl w-full mx-auto">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-sm font-black uppercase tracking-widest hover:text-primary transition-all mb-8"
        >
          <ChevronLeft size={20} /> Quay lại
        </button>

        <div className="text-center mb-10">
          <div className="w-16 h-16 bg-black text-white rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-brutal">
            <Store size={32} />
          </div>
          <h1 className="text-4xl font-serif font-black tracking-tighter uppercase">
            Trở thành Người bán hàng
          </h1>
          <p className="text-gray-500 font-medium mt-2">
            Mở gian hàng của bạn trên MeeMart và bắt đầu kinh doanh ngay hôm nay
          </p>
        </div>

        <div className="bg-white border-2 border-black rounded-[2.5rem] p-10 shadow-brutal">
          <form className="space-y-8" onSubmit={handleRegisterShopSubmit}>
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-gray-400 ml-1">
                  Tên gian hàng
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: MeeMart Official"
                  className="w-full bg-gray-50 border-2 border-black rounded-xl px-5 py-4 font-bold focus:outline-none focus:ring-4 focus:ring-primary/10 transition-all"
                  value={registerForm.name}
                  onChange={(e) =>
                    setRegisterForm({ ...registerForm, name: e.target.value })
                  }
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-400 ml-1">
                    Số điện thoại kinh doanh
                  </label>
                  <input
                    type="tel"
                    placeholder="0xxx xxx xxx"
                    className="w-full bg-gray-50 border-2 border-black rounded-xl px-5 py-4 font-bold focus:outline-none focus:ring-4 focus:ring-primary/10 transition-all"
                    value={registerForm.phone}
                    onChange={(e) =>
                      setRegisterForm({
                        ...registerForm,
                        phone: e.target.value,
                      })
                    }
                    required
                  />
                </div>
                <div className="space-y-2 relative" ref={industryRef}>
                  <label className="text-xs font-black uppercase tracking-widest text-gray-400 ml-1">
                    Ngành hàng chính *
                  </label>
                  <button
                    type="button"
                    onClick={() => setIndustryOpen((o) => !o)}
                    className="w-full bg-gray-50 border-2 border-black rounded-xl px-5 py-4 font-bold text-left focus:outline-none focus:ring-4 focus:ring-primary/10 transition-all flex items-center justify-between cursor-pointer"
                  >
                    <span className="truncate">{registerForm.industry || "-- Chọn ngành hàng chính --"}</span>
                    <ChevronDown
                      size={18}
                      className={`shrink-0 transition-transform duration-200 ${industryOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {industryOpen && (
                    <ul className="absolute top-full left-0 mt-1.5 w-full bg-white border-2 border-black rounded-xl z-50 shadow-xl max-h-60 overflow-y-auto divide-y divide-black/10">
                      {rootIndustries.map((ind) => (
                        <li
                          key={ind.id}
                          onClick={() => {
                            const nextId = Number(ind.id);
                            setRegisterForm((prev) => ({
                              ...prev,
                              primary_industry_id: nextId,
                              industry: ind.name,
                              secondary_industry_ids: prev.secondary_industry_ids.filter((id) => id !== nextId),
                            }));
                            setIndustryOpen(false);
                          }}
                          className={`px-4 py-3 text-sm font-bold cursor-pointer transition-colors ${
                            Number(registerForm.primary_industry_id) === Number(ind.id)
                              ? "bg-primary/15 text-black font-black"
                              : "hover:bg-gray-50 text-gray-700 hover:text-black"
                          }`}
                        >
                          {ind.name}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {rootIndustries.length > 1 && (
                <div className="space-y-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-400 ml-1">
                    Ngành hàng kinh doanh phụ (Tùy chọn — có thể chọn nhiều)
                  </label>
                  <div className="flex flex-wrap gap-2 p-4 rounded-2xl border-2 border-black/15 bg-gray-50/70">
                    {rootIndustries
                      .filter((ind) => Number(ind.id) !== Number(registerForm.primary_industry_id))
                      .map((ind) => {
                        const indId = Number(ind.id);
                        const selected = registerForm.secondary_industry_ids.includes(indId);
                        return (
                          <button
                            key={ind.id}
                            type="button"
                            onClick={() => {
                              setRegisterForm((prev) => ({
                                ...prev,
                                secondary_industry_ids: selected
                                  ? prev.secondary_industry_ids.filter((id) => id !== indId)
                                  : [...prev.secondary_industry_ids, indId],
                              }));
                            }}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold border-2 transition-all cursor-pointer ${
                              selected
                                ? "bg-black text-white border-black shadow-subtle"
                                : "bg-white text-gray-700 border-black/20 hover:border-black"
                            }`}
                          >
                            {selected ? `✓ ${ind.name}` : `+ ${ind.name}`}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="space-y-4 p-5 rounded-2xl border-2 border-black bg-gray-50/60">
                <label className="block text-xs font-black uppercase tracking-widest text-gray-500">
                  Địa chỉ kho hàng (Lấy hàng)
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <AddressCombobox
                    label="Tỉnh / Thành phố"
                    required
                    placeholder="Gõ hoặc chọn Tỉnh / Thành phố..."
                    value={pickupProvince}
                    options={provinceOptions}
                    onChange={(val, opt) => {
                      setPickupProvince(val);
                      setPickupWard("");
                      setSelectedProvinceCode(opt?.code || null);
                    }}
                  />
                  <AddressCombobox
                    label="Phường / Xã / Đặc khu"
                    required
                    placeholder={pickupProvince ? "Gõ để lọc Phường / Xã..." : "Chọn Tỉnh/TP trước..."}
                    value={pickupWard}
                    options={wardOptions}
                    disabled={!pickupProvince}
                    loading={isLoadingWards}
                    onChange={(val) => setPickupWard(val)}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-gray-700">
                    Địa chỉ cụ thể (Số nhà, tên đường, khu vực...) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Số nhà, tên đường, tòa nhà..."
                    className="w-full bg-white border-2 border-black rounded-xl px-4 py-3 font-bold text-sm focus:outline-none focus:ring-4 focus:ring-primary/10 transition-all"
                    value={pickupStreet}
                    onChange={(e) => setPickupStreet(e.target.value)}
                    required
                  />
                </div>

                <AddressMapPicker
                  province={pickupProvince}
                  ward={pickupWard}
                  street={pickupStreet}
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-widest text-gray-400 ml-1">
                  Mô tả shop (Giới thiệu ngắn gọn)
                </label>
                <input
                  type="text"
                  placeholder="Giới thiệu phong cách sản phẩm của shop..."
                  className="w-full bg-gray-50 border-2 border-black rounded-xl px-5 py-4 font-bold focus:outline-none focus:ring-4 focus:ring-primary/10 transition-all"
                  value={registerForm.description}
                  onChange={(e) =>
                    setRegisterForm({
                      ...registerForm,
                      description: e.target.value,
                    })
                  }
                />
              </div>

              <div className="flex items-start gap-3 p-4 bg-primary/5 border border-primary/20 rounded-2xl">
                <input
                  type="checkbox"
                  checked={agreedPolicy}
                  onChange={(e) => setAgreedPolicy(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-black text-primary focus:ring-primary cursor-pointer"
                  required
                />
                <p className="text-xs font-bold text-gray-600 uppercase tracking-widest leading-relaxed">
                  Tôi đồng ý với các{" "}
                  <button
                    type="button"
                    onClick={() => setShowPolicyModal(true)}
                    className="text-primary underline cursor-pointer font-black hover:opacity-80"
                  >
                    Điều khoản &amp; Chính sách
                  </button>{" "}
                  dành cho Người bán của MeeMart.
                </p>
              </div>
            </div>

            <button
              disabled={loading}
              type="submit"
              className="w-full rounded-xl border-2 border-black bg-black text-white py-4 text-sm font-black uppercase tracking-widest hover:bg-primary transition-all shadow-subtle active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-50 cursor-pointer"
            >
              {loading ? "ĐANG XỬ LÝ..." : "KHỞI TẠO GIAN HÀNG NGAY"}
            </button>
          </form>
        </div>
      </div>

      {showPolicyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowPolicyModal(false)}
        >
          <div
            className="bg-white border-2 border-black rounded-3xl w-full max-w-xl p-6 shadow-brutal space-y-5 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-3">
              <h3 className="text-lg font-serif font-black uppercase tracking-tight">
                Điều khoản &amp; Chính sách Người bán
              </h3>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="p-1.5 border-2 border-black rounded-xl hover:bg-gray-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-sm text-gray-700 leading-relaxed">
              <p>
                <strong>1. Thông tin &amp; Sản phẩm:</strong> Người bán cam kết cung cấp thông tin
                gian hàng chính xác, đăng bán sản phẩm hợp pháp, đúng mô tả và hình ảnh thực tế.
              </p>
              <p>
                <strong>2. Xử lý đơn &amp; Giao nhận:</strong> Chủ động xác nhận đơn hàng đúng hạn,
                đóng gói đúng quy chuẩn và bàn giao cho đơn vị vận chuyển UTE Express tại địa chỉ kho đã đăng ký.
              </p>
              <p>
                <strong>3. Trả hàng &amp; Hoàn tiền:</strong> Tuân thủ quy trình kiểm tra, tiếp nhận
                hàng hoàn khi có yêu cầu hợp lệ từ khách hàng hoặc quyết định giải quyết khiếu nại từ sàn.
              </p>
              <p>
                <strong>4. Doanh thu &amp; Rút tiền:</strong> Doanh thu thực nhận được cộng vào ví
                sau khi đơn hàng giao thành công / hoàn tất (đã trừ phí sàn, thuế và đơn hoàn nếu có).
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-black/10">
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="px-4 py-2.5 rounded-xl border-2 border-black bg-white text-xs font-black uppercase tracking-wider hover:bg-gray-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  setAgreedPolicy(true);
                  setShowPolicyModal(false);
                }}
                className="px-5 py-2.5 rounded-xl border-2 border-black bg-black text-white text-xs font-black uppercase tracking-wider hover:bg-primary cursor-pointer"
              >
                Đồng ý &amp; Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RegisterShopPage;
