import { useState, useEffect, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Globe,
  Save,
  RotateCcw,
  Plus,
  Trash2,
  Loader2,
  Image as ImageIcon,
  FileText,
  PanelBottom,
  Upload,
  ChevronDown,
  Check,
  ExternalLink,
} from "lucide-react";
import { adminService } from "@/services/adminService";
import { managerService } from "@/services/managerService";
import {
  DEFAULT_WEBSITE_CONTENT,
  RESERVED_APP_PATHS,
  WebsiteContentConfig,
  createBlankInfoPage,
  mergeWebsiteContent,
  normalizePagePath,
} from "@/shared/config/websiteContent";

interface WebsiteContentTabProps {
  showToast: (message: string, type?: "success" | "error" | "info") => void;
  showConfirm: (message: string, onConfirm: () => void) => void;
}

type SubTab = "footer" | "banners" | "infoPages";

export const WebsiteContentTab = ({ showToast, showConfirm }: WebsiteContentTabProps) => {
  const queryClient = useQueryClient();
  const [subTab, setSubTab] = useState<SubTab>("footer");
  const [selectedPagePath, setSelectedPagePath] = useState<string>("/help");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [uploadingBannerIdx, setUploadingBannerIdx] = useState<number | null>(null);
  const [config, setConfig] = useState<WebsiteContentConfig>(DEFAULT_WEBSITE_CONTENT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminService.getSettings();
      const rows = res.data || [];
      const row = rows.find((s: any) => s.setting_key === "WEBSITE_CONTENT");
      if (row?.setting_value) {
        try {
          setConfig(mergeWebsiteContent(JSON.parse(row.setting_value)));
        } catch {
          setConfig(DEFAULT_WEBSITE_CONTENT);
        }
      } else {
        setConfig(DEFAULT_WEBSITE_CONTENT);
      }
    } catch {
      showToast("Không thể tải cấu hình nội dung Website", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const persistConfig = async (nextConfig: WebsiteContentConfig, successMsg: string) => {
    setSaving(true);
    try {
      await adminService.updateSetting("WEBSITE_CONTENT", JSON.stringify(nextConfig));
      await queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      showToast(successMsg, "success");
    } catch (e: any) {
      showToast(e?.response?.data?.message || "Lỗi lưu nội dung Website", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    await persistConfig(config, "Đã lưu nội dung Website và áp dụng lên giao diện!");
  };

  const handleReset = () => {
    showConfirm("Khôi phục toàn bộ nội dung Footer, Banner và Trang thông tin về mặc định?", async () => {
      setConfig(DEFAULT_WEBSITE_CONTENT);
      setSelectedPagePath("/help");
      await persistConfig(DEFAULT_WEBSITE_CONTENT, "Đã khôi phục nội dung mặc định!");
    });
  };

  // Tự động tạo trang nội dung tương ứng khi thêm hoặc sửa liên kết Footer
  const ensureInfoPageExists = (
    currentPages: Record<string, any>,
    rawPath: string,
    label: string,
    category: string
  ) => {
    const normalized = normalizePagePath(rawPath);
    if (RESERVED_APP_PATHS.has(normalized)) return currentPages;
    if (currentPages[normalized]) return currentPages;
    return {
      ...currentPages,
      [normalized]: createBlankInfoPage(label, category),
    };
  };

  const handleAddFooterLink = (field: "customerCareLinks" | "aboutLinks") => {
    const existingPaths = new Set([
      ...Object.keys(config.infoPages),
      ...config.footer.customerCareLinks.map((l) => normalizePagePath(l.path)),
      ...config.footer.aboutLinks.map((l) => normalizePagePath(l.path)),
    ]);

    let counter = 1;
    let newPath = `/trang-moi-${counter}`;
    while (existingPaths.has(newPath)) {
      counter += 1;
      newPath = `/trang-moi-${counter}`;
    }

    const newLabel = `Liên kết mới ${counter}`;
    const category = field === "customerCareLinks" ? "Chăm sóc khách hàng" : "Về MeeMart";
    const nextPages = ensureInfoPageExists(config.infoPages, newPath, newLabel, category);

    setConfig({
      ...config,
      footer: {
        ...config.footer,
        [field]: [...config.footer[field], { label: newLabel, path: newPath }],
      },
      infoPages: nextPages,
    });
    setSelectedPagePath(newPath);
    showToast(`Đã tạo liên kết "${newLabel}" (${newPath}). Bấm "Lưu thay đổi" để áp dụng.`, "info");
  };

  const handleUpdateFooterLink = (
    field: "customerCareLinks" | "aboutLinks",
    idx: number,
    updates: { label?: string; path?: string }
  ) => {
    const list = [...config.footer[field]];
    const prev = list[idx];
    const nextLabel = updates.label !== undefined ? updates.label : prev.label;
    const nextRawPath = updates.path !== undefined ? updates.path : prev.path;
    const nextPath = updates.path !== undefined ? normalizePagePath(nextRawPath) : prev.path;
    list[idx] = { label: nextLabel, path: nextRawPath };

    const category = field === "customerCareLinks" ? "Chăm sóc khách hàng" : "Về MeeMart";
    let nextPages = { ...config.infoPages };

    if (!RESERVED_APP_PATHS.has(nextPath)) {
      const oldPath = normalizePagePath(prev.path);
      if (updates.path !== undefined && oldPath !== nextPath && nextPages[oldPath] && !DEFAULT_WEBSITE_CONTENT.infoPages[oldPath]) {
        nextPages[nextPath] = { ...nextPages[oldPath], title: nextLabel || nextPages[oldPath].title };
        delete nextPages[oldPath];
      } else {
        nextPages = ensureInfoPageExists(nextPages, nextPath, nextLabel, category);
      }
      if (updates.label !== undefined && nextPages[nextPath] && nextPages[nextPath].title === prev.label) {
        nextPages[nextPath] = { ...nextPages[nextPath], title: nextLabel };
      }
    }

    setConfig({
      ...config,
      footer: { ...config.footer, [field]: list },
      infoPages: nextPages,
    });
  };

  const handleBannerImageUpload = async (idx: number, file?: File | null) => {
    if (!file) return;
    setUploadingBannerIdx(idx);
    try {
      const res = await managerService.uploadBlogImage(file);
      if (!res?.url) throw new Error("Không nhận được đường dẫn ảnh từ máy chủ");
      const nextBanners = [...config.banners];
      nextBanners[idx] = { ...nextBanners[idx], image: res.url };
      setConfig({ ...config, banners: nextBanners });
      showToast("Đã tải ảnh Banner lên thành công!", "success");
    } catch (e: any) {
      showToast(e?.response?.data?.message || e?.message || "Lỗi tải ảnh Banner", "error");
    } finally {
      setUploadingBannerIdx(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-32">
        <Loader2 size={32} className="animate-spin text-gray-400" />
      </div>
    );
  }

  // Tổng hợp tất cả các trang có thể chỉnh sửa nội dung (bao gồm trang mặc định + liên kết mới tạo)
  const footerCustomEntries = [
    ...config.footer.customerCareLinks,
    ...config.footer.aboutLinks,
    ...(config.footer.faqPath
      ? [{ label: config.footer.faqLabel || "Câu hỏi thường gặp", path: config.footer.faqPath }]
      : []),
  ].filter((item) => !RESERVED_APP_PATHS.has(normalizePagePath(item.path)));

  const pageOptionsMap = new Map<string, { path: string; label: string; category: string }>();
  for (const [path, data] of Object.entries(config.infoPages)) {
    pageOptionsMap.set(path, {
      path,
      label: data.title || path,
      category: data.category || "Trang thông tin",
    });
  }
  for (const link of footerCustomEntries) {
    const p = normalizePagePath(link.path);
    if (!pageOptionsMap.has(p)) {
      pageOptionsMap.set(p, {
        path: p,
        label: link.label || p,
        category: "Liên kết mới",
      });
    }
  }

  const pageOptions = Array.from(pageOptionsMap.values());
  const activeOption =
    pageOptions.find((o) => o.path === selectedPagePath) || pageOptions[0];
  const currentInfoPage =
    config.infoPages[activeOption?.path || "/help"] ||
    createBlankInfoPage(activeOption?.label || "Trang thông tin");

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <Globe size={24} className="text-[#F97316]" />
            Quản lý nội dung Website
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Chỉnh sửa trực tiếp Footer, Banner trang chủ và nội dung các trang Thông tin &amp; Hỗ trợ.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RotateCcw size={15} />
            <span>Khôi phục mặc định</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F97316] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#ea580c] cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span>{saving ? "Đang lưu..." : "Lưu thay đổi"}</span>
          </button>
        </div>
      </div>

      {/* Sub-tabs: Đã bỏ Header & Mạng xã hội, đổi tên chuẩn */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "footer" as SubTab, label: "Quản lý Footer", icon: <PanelBottom size={15} /> },
          { id: "banners" as SubTab, label: "Quản lý Banner", icon: <ImageIcon size={15} /> },
          { id: "infoPages" as SubTab, label: "Thông tin & Hỗ trợ", icon: <FileText size={15} /> },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === tab.id
                ? "bg-slate-900 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* 1. QUẢN LÝ FOOTER */}
      {subTab === "footer" && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Thông tin liên hệ &amp; Bản quyền</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Hotline</label>
                <input
                  type="text"
                  value={config.footer.hotline}
                  onChange={(e) =>
                    setConfig({ ...config, footer: { ...config.footer, hotline: e.target.value } })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Email hỗ trợ</label>
                <input
                  type="email"
                  value={config.footer.supportEmail}
                  onChange={(e) =>
                    setConfig({ ...config, footer: { ...config.footer, supportEmail: e.target.value } })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Địa chỉ văn phòng</label>
                <input
                  type="text"
                  value={config.footer.officeAddress}
                  onChange={(e) =>
                    setConfig({ ...config, footer: { ...config.footer, officeAddress: e.target.value } })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Dòng bản quyền (Copyright)</label>
                <input
                  type="text"
                  value={config.footer.copyright}
                  onChange={(e) =>
                    setConfig({ ...config, footer: { ...config.footer, copyright: e.target.value } })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nhãn Câu hỏi thường gặp</label>
                <input
                  type="text"
                  value={config.footer.faqLabel}
                  onChange={(e) =>
                    setConfig({ ...config, footer: { ...config.footer, faqLabel: e.target.value } })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Đường dẫn Câu hỏi thường gặp</label>
                <input
                  type="text"
                  value={config.footer.faqPath}
                  onChange={(e) =>
                    setConfig({ ...config, footer: { ...config.footer, faqPath: e.target.value } })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono"
                />
              </div>
            </div>
          </div>

          {[
            { field: "customerCareLinks" as const, title: "Cột 1: Chăm sóc khách hàng" },
            { field: "aboutLinks" as const, title: "Cột 2: Về MeeMart" },
          ].map((col) => (
            <div key={col.field} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{col.title}</h3>
                  <p className="text-xs text-slate-500">
                    Khi thêm liên kết mới, trang nội dung tương ứng được tạo tự động trong mục Thông tin &amp; Hỗ trợ.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddFooterLink(col.field)}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <Plus size={14} /> Thêm liên kết
                </button>
              </div>
              <div className="space-y-2.5 pt-1">
                {config.footer[col.field].map((item, idx) => {
                  const normalizedPath = normalizePagePath(item.path);
                  const canEditPage = !RESERVED_APP_PATHS.has(normalizedPath);
                  return (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={item.label}
                        placeholder="Tên hiển thị"
                        onChange={(e) =>
                          handleUpdateFooterLink(col.field, idx, { label: e.target.value })
                        }
                        className="sm:col-span-4 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        value={item.path}
                        placeholder="/duong-dan"
                        onChange={(e) =>
                          handleUpdateFooterLink(col.field, idx, { path: e.target.value })
                        }
                        className="sm:col-span-5 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                      />
                      {canEditPage ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPagePath(normalizedPath);
                            setSubTab("infoPages");
                          }}
                          className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-2.5 py-2 text-xs font-semibold text-[#ee4d2d] hover:bg-orange-100 cursor-pointer"
                          title="Sửa nội dung trang này"
                        >
                          <FileText size={13} />
                          <span>Sửa trang</span>
                        </button>
                      ) : (
                        <div className="sm:col-span-2 text-center text-[11px] font-medium text-slate-400">
                          Trang hệ thống
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const updated = config.footer[col.field].filter((_, i) => i !== idx);
                          setConfig({ ...config, footer: { ...config.footer, [col.field]: updated } });
                        }}
                        className="sm:col-span-1 inline-flex items-center justify-center rounded-xl border border-red-200 p-2 text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Xóa liên kết"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. QUẢN LÝ BANNER (Hỗ trợ upload ảnh trực tiếp từ máy tính) */}
      {subTab === "banners" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() =>
                setConfig({
                  ...config,
                  banners: [
                    ...config.banners,
                    {
                      tag: "KHUYẾN MÃI",
                      title: "Tiêu đề Banner mới",
                      subtitle: "Mô tả ngắn cho chương trình ưu đãi",
                      badge: "HOT",
                      buttonText: "XEM NGAY",
                      link: "/products",
                      bgGradient: "from-orange-500 to-red-500",
                      image: "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?q=80&w=1200",
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus size={15} /> Thêm slide Banner
            </button>
          </div>

          {config.banners.map((banner, idx) => (
            <div key={idx} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Slide Banner #{idx + 1}</h3>
                {config.banners.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        banners: config.banners.filter((_, i) => i !== idx),
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                  >
                    <Trash2 size={14} /> Xóa slide
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Nhãn nổi bật (Tag)</label>
                  <input
                    type="text"
                    value={banner.tag}
                    onChange={(e) => {
                      const next = [...config.banners];
                      next[idx] = { ...next[idx], tag: e.target.value };
                      setConfig({ ...config, banners: next });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Huy hiệu giảm giá (Badge)</label>
                  <input
                    type="text"
                    value={banner.badge}
                    onChange={(e) => {
                      const next = [...config.banners];
                      next[idx] = { ...next[idx], badge: e.target.value };
                      setConfig({ ...config, banners: next });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Tiêu đề chính</label>
                  <input
                    type="text"
                    value={banner.title}
                    onChange={(e) => {
                      const next = [...config.banners];
                      next[idx] = { ...next[idx], title: e.target.value };
                      setConfig({ ...config, banners: next });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mô tả ngắn</label>
                  <input
                    type="text"
                    value={banner.subtitle}
                    onChange={(e) => {
                      const next = [...config.banners];
                      next[idx] = { ...next[idx], subtitle: e.target.value };
                      setConfig({ ...config, banners: next });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Chữ trên nút</label>
                  <input
                    type="text"
                    value={banner.buttonText}
                    onChange={(e) => {
                      const next = [...config.banners];
                      next[idx] = { ...next[idx], buttonText: e.target.value };
                      setConfig({ ...config, banners: next });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Đường dẫn khi nhấn</label>
                  <input
                    type="text"
                    value={banner.link}
                    onChange={(e) => {
                      const next = [...config.banners];
                      next[idx] = { ...next[idx], link: e.target.value };
                      setConfig({ ...config, banners: next });
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>

                {/* Upload ảnh từ máy tính + Preview + URL */}
                <div className="md:col-span-2 space-y-2.5 pt-1">
                  <label className="block text-xs font-semibold text-slate-600">
                    Hình ảnh Banner (Tải từ thiết bị hoặc nhập URL)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <label className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0">
                      {uploadingBannerIdx === idx ? (
                        <Loader2 size={15} className="animate-spin text-[#F97316]" />
                      ) : (
                        <Upload size={15} className="text-[#F97316]" />
                      )}
                      <span>
                        {uploadingBannerIdx === idx ? "Đang tải ảnh..." : "Tải ảnh từ máy tính"}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingBannerIdx === idx}
                        onChange={(e) => void handleBannerImageUpload(idx, e.target.files?.[0])}
                      />
                    </label>
                    <input
                      type="url"
                      value={banner.image}
                      onChange={(e) => {
                        const next = [...config.banners];
                        next[idx] = { ...next[idx], image: e.target.value };
                        setConfig({ ...config, banners: next });
                      }}
                      placeholder="https://..."
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono"
                    />
                  </div>
                  {banner.image && (
                    <div className="relative h-32 w-full sm:w-72 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                      <img
                        src={banner.image}
                        alt={banner.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. THÔNG TIN & HỖ TRỢ (Dropdown CSS chỉnh chu + hỗ trợ liên kết mới) */}
      {subTab === "infoPages" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="relative w-full sm:w-[420px]" ref={dropdownRef}>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                Chọn trang cần chỉnh sửa nội dung
              </label>
              <button
                type="button"
                onClick={() => setDropdownOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-left text-sm font-semibold text-slate-800 shadow-xs hover:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100 transition-all cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="truncate">{activeOption?.label || selectedPagePath}</div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                    {activeOption?.path} · {activeOption?.category}
                  </div>
                </div>
                <ChevronDown
                  size={18}
                  className={`text-slate-400 shrink-0 transition-transform duration-150 ${
                    dropdownOpen ? "rotate-180 text-[#F97316]" : ""
                  }`}
                />
              </button>

              {dropdownOpen && (
                <div className="absolute left-0 right-0 z-30 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                  {pageOptions.map((opt) => {
                    const isSelected = opt.path === activeOption?.path;
                    return (
                      <button
                        key={opt.path}
                        type="button"
                        onClick={() => {
                          if (!config.infoPages[opt.path]) {
                            setConfig({
                              ...config,
                              infoPages: {
                                ...config.infoPages,
                                [opt.path]: createBlankInfoPage(opt.label, opt.category),
                              },
                            });
                          }
                          setSelectedPagePath(opt.path);
                          setDropdownOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-orange-50 text-[#ea580c]"
                            : "text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{opt.label}</div>
                          <div className="text-[11px] font-mono text-slate-400 truncate">
                            {opt.path} · {opt.category}
                          </div>
                        </div>
                        {isSelected && <Check size={16} className="text-[#ea580c] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {activeOption?.path && (
              <a
                href={activeOption.path}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <ExternalLink size={14} />
                <span>Xem trang ({activeOption.path})</span>
              </a>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nhóm chuyên mục</label>
              <input
                type="text"
                value={currentInfoPage.category}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    infoPages: {
                      ...config.infoPages,
                      [activeOption.path]: { ...currentInfoPage, category: e.target.value },
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tiêu đề trang</label>
              <input
                type="text"
                value={currentInfoPage.title}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    infoPages: {
                      ...config.infoPages,
                      [activeOption.path]: { ...currentInfoPage, title: e.target.value },
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Mô tả ngắn</label>
              <input
                type="text"
                value={currentInfoPage.subtitle}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    infoPages: {
                      ...config.infoPages,
                      [activeOption.path]: { ...currentInfoPage, subtitle: e.target.value },
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-800">Các mục nội dung trên trang</h4>
              <button
                type="button"
                onClick={() =>
                  setConfig({
                    ...config,
                    infoPages: {
                      ...config.infoPages,
                      [activeOption.path]: {
                        ...currentInfoPage,
                        sections: [
                          ...currentInfoPage.sections,
                          {
                            heading: `${currentInfoPage.sections.length + 1}. Mục mới`,
                            items: ["Nội dung chi tiết..."],
                          },
                        ],
                      },
                    },
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <Plus size={14} /> Thêm mục nội dung
              </button>
            </div>

            {currentInfoPage.sections.map((section, sIdx) => (
              <div key={sIdx} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-700">Tiêu đề mục {sIdx + 1}</label>
                  {currentInfoPage.sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextSections = currentInfoPage.sections.filter((_, i) => i !== sIdx);
                        setConfig({
                          ...config,
                          infoPages: {
                            ...config.infoPages,
                            [activeOption.path]: { ...currentInfoPage, sections: nextSections },
                          },
                        });
                      }}
                      className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Xóa mục
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={section.heading}
                  onChange={(e) => {
                    const nextSections = [...currentInfoPage.sections];
                    nextSections[sIdx] = { ...nextSections[sIdx], heading: e.target.value };
                    setConfig({
                      ...config,
                      infoPages: {
                        ...config.infoPages,
                        [activeOption.path]: { ...currentInfoPage, sections: nextSections },
                      },
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                />

                <label className="block text-xs font-bold text-slate-700">
                  Nội dung các dòng (mỗi dòng là một gạch đầu dòng)
                </label>
                <textarea
                  rows={4}
                  value={section.items.join("\n")}
                  onChange={(e) => {
                    const nextSections = [...currentInfoPage.sections];
                    nextSections[sIdx] = {
                      ...nextSections[sIdx],
                      items: e.target.value.split("\n"),
                    };
                    setConfig({
                      ...config,
                      infoPages: {
                        ...config.infoPages,
                        [activeOption.path]: { ...currentInfoPage, sections: nextSections },
                      },
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default WebsiteContentTab;
