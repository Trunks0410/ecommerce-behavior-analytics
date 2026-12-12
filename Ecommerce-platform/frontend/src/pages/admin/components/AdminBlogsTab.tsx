import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  BookOpen,
  Search,
  Eye,
  EyeOff,
  Trash2,
  Edit3,
  Loader2,
  X,
  CheckCircle2,
  User,
  Calendar,
  Plus,
  ChevronDown,
  Check,
  Upload,
  Image as ImageIcon,
} from "lucide-react";
import { managerService } from "@/services/managerService";

interface AdminBlogsTabProps {
  showToast: (message: string, type?: "success" | "error" | "info") => void;
  showConfirm: (message: string, onConfirm: () => void) => void;
}

const DEFAULT_CATEGORIES = [
  "Tin tức MeeMart",
  "Hỏi - Đáp",
  "Đánh giá & Phản hồi",
  "Kinh nghiệm mua sắm",
  "Góp ý hệ thống",
];

const getNormalizedAuthor = (author: any) => {
  const role = String(author?.role?.role_name || "").toLowerCase();
  const rawName = String(author?.profile?.full_name || "").trim();
  if (role === "admin" || role.startsWith("staff")) {
    return { name: "Quản trị viên", roleLabel: "Quản trị viên" };
  }
  if (role === "vendor") {
    const cleanName = rawName && !/^vendor$/i.test(rawName) ? rawName : "Nhà bán hàng";
    return { name: cleanName, roleLabel: "Nhà bán hàng" };
  }
  const cleanName =
    rawName && !/^(super\s*admin|admin|user|customer)$/i.test(rawName) ? rawName : "Khách";
  return { name: cleanName, roleLabel: "Khách" };
};

const extractTextAndImages = (rawContent: string): { text: string; images: string[] } => {
  try {
    const parsed = JSON.parse(rawContent);
    if (Array.isArray(parsed)) {
      const texts: string[] = [];
      const images: string[] = [];
      for (const b of parsed) {
        if (b?.type === "IMAGE" && b?.content) {
          images.push(String(b.content));
        } else if (b?.content) {
          texts.push(String(b.content));
        }
      }
      return { text: texts.join("\n\n"), images };
    }
  } catch {
    // Plain text
  }
  return { text: rawContent || "", images: [] };
};

const serializeContentWithImages = (text: string, images: string[]) => {
  if (images.length === 0) return text.trim();
  const blocks: any[] = [];
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0 && text.trim()) {
    blocks.push({ id: `p-${Date.now()}`, type: "PARAGRAPH", content: text.trim() });
  } else {
    paragraphs.forEach((p, idx) => {
      blocks.push({ id: `p-${Date.now()}-${idx}`, type: "PARAGRAPH", content: p });
    });
  }
  images.forEach((url, idx) => {
    if (url.trim()) {
      blocks.push({ id: `img-${Date.now()}-${idx}`, type: "IMAGE", content: url.trim() });
    }
  });
  return JSON.stringify(blocks);
};

const renderContentPreview = (rawContent: string) => {
  try {
    const parsed = JSON.parse(rawContent);
    if (Array.isArray(parsed)) {
      return parsed.map((b: any, i: number) => {
        if (b.type === "IMAGE") {
          return (
            <img
              key={i}
              src={b.content || b.url}
              alt={b.caption || "Ảnh nội dung"}
              referrerPolicy="no-referrer"
              className="rounded-xl max-h-72 object-cover border border-slate-200"
            />
          );
        }
        return (
          <p key={i} className={b.type?.startsWith("HEADING") ? "font-bold text-slate-900" : "text-slate-700"}>
            {b.content}
          </p>
        );
      });
    }
  } catch {
    // Plain text
  }
  return <p className="whitespace-pre-line text-slate-700 leading-relaxed">{rawContent}</p>;
};

export const AdminBlogsTab = ({ showToast, showConfirm }: AdminBlogsTabProps) => {
  const [blogs, setBlogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PUBLISHED" | "DRAFT">("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [filterCatOpen, setFilterCatOpen] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [uploadingContentImg, setUploadingContentImg] = useState(false);

  const [previewBlog, setPreviewBlog] = useState<any | null>(null);
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [catDropdownOpen, setCatDropdownOpen] = useState(false);
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);

  const filterCatRef = useRef<HTMLDivElement>(null);
  const catDropRef = useRef<HTMLDivElement>(null);
  const statusDropRef = useRef<HTMLDivElement>(null);

  const [imageUrlInput, setImageUrlInput] = useState("");
  const [contentImages, setContentImages] = useState<string[]>([]);
  const [form, setForm] = useState({
    title: "",
    category: "Tin tức MeeMart",
    summary: "",
    content: "",
    status: "PUBLISHED" as "PUBLISHED" | "DRAFT",
  });

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (filterCatRef.current && !filterCatRef.current.contains(e.target as Node)) {
        setFilterCatOpen(false);
      }
      if (catDropRef.current && !catDropRef.current.contains(e.target as Node)) {
        setCatDropdownOpen(false);
      }
      if (statusDropRef.current && !statusDropRef.current.contains(e.target as Node)) {
        setStatusDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const loadBlogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await managerService.getManagerBlogs();
      setBlogs(Array.isArray(data) ? data : []);
    } catch {
      showToast("Không thể tải danh sách bài viết / blogs", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadBlogs();
  }, [loadBlogs]);

  const categories = useMemo(
    () => Array.from(new Set([...DEFAULT_CATEGORIES, ...blogs.map((b) => b.category).filter(Boolean)])),
    [blogs]
  );

  const filteredBlogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return blogs.filter((b) => {
      if (statusFilter !== "ALL" && b.status !== statusFilter) return false;
      if (categoryFilter !== "ALL" && b.category !== categoryFilter) return false;
      if (!q) return true;
      const authorInfo = getNormalizedAuthor(b.author);
      return (
        String(b.title || "").toLowerCase().includes(q) ||
        String(b.category || "").toLowerCase().includes(q) ||
        authorInfo.name.toLowerCase().includes(q)
      );
    });
  }, [blogs, search, statusFilter, categoryFilter]);

  const handleToggleVisibility = async (blog: any) => {
    const nextStatus = blog.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    setBusyId(blog.id);
    try {
      await managerService.updateBlog(blog.id, { status: nextStatus });
      showToast(
        nextStatus === "DRAFT"
          ? "Đã ẩn bài viết khỏi diễn đàn công khai"
          : "Đã hiển thị lại bài viết công khai",
        "success"
      );
      await loadBlogs();
    } catch (e: any) {
      showToast(e?.response?.data?.message || "Không thể cập nhật trạng thái bài viết", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (blog: any) => {
    showConfirm(`Xác nhận xóa vĩnh viễn bài viết "${blog.title}"?`, async () => {
      setBusyId(blog.id);
      try {
        await managerService.deleteBlog(blog.id);
        showToast("Đã xóa bài viết thành công!", "success");
        await loadBlogs();
      } catch (e: any) {
        showToast(e?.response?.data?.message || "Lỗi xóa bài viết", "error");
      } finally {
        setBusyId(null);
      }
    });
  };

  const openCreateModal = () => {
    setEditingId(null);
    setForm({
      title: "",
      category: "Tin tức MeeMart",
      summary: "",
      content: "",
      status: "PUBLISHED",
    });
    setContentImages([]);
    setImageUrlInput("");
    setCatDropdownOpen(false);
    setStatusDropdownOpen(false);
    setModalMode("create");
  };

  const openEditModal = (blog: any) => {
    setEditingId(blog.id);
    const extracted = extractTextAndImages(blog.content || "");
    setForm({
      title: blog.title || "",
      category: blog.category || "Hỏi - Đáp",
      summary: blog.summary || "",
      content: extracted.text,
      status: blog.status === "DRAFT" ? "DRAFT" : "PUBLISHED",
    });
    setContentImages(extracted.images);
    setImageUrlInput("");
    setCatDropdownOpen(false);
    setStatusDropdownOpen(false);
    setModalMode("edit");
  };

  const handleUploadContentImage = async (file?: File | null) => {
    if (!file) return;
    setUploadingContentImg(true);
    try {
      const res = await managerService.uploadBlogImage(file);
      if (res?.url) {
        setContentImages((prev) => [...prev, res.url]);
        showToast("Đã tải ảnh nội dung lên thành công!", "success");
      }
    } catch (e: any) {
      showToast(e?.response?.data?.message || "Lỗi tải ảnh nội dung", "error");
    } finally {
      setUploadingContentImg(false);
    }
  };

  const handleAddImageUrl = async () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    setUploadingContentImg(true);
    try {
      const res = await managerService.uploadBlogImageFromUrl(trimmed);
      if (res?.url) {
        setContentImages((prev) => [...prev, res.url]);
        setImageUrlInput("");
        showToast("Đã tải và chèn ảnh từ URL thành công!", "success");
      }
    } catch (e: any) {
      showToast(e?.response?.data?.message || "Không thể tải ảnh từ URL này", "error");
    } finally {
      setUploadingContentImg(false);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.content.trim()) {
      showToast("Vui lòng nhập đầy đủ tiêu đề và nội dung bài viết", "error");
      return;
    }

    let effectiveImages = [...contentImages];
    if (imageUrlInput.trim()) {
      try {
        setUploadingContentImg(true);
        const res = await managerService.uploadBlogImageFromUrl(imageUrlInput.trim());
        if (res?.url) {
          effectiveImages.push(res.url);
          setImageUrlInput("");
        }
      } catch (err: any) {
        setUploadingContentImg(false);
        showToast(err?.response?.data?.message || "URL ảnh không hợp lệ hoặc không thể tải", "error");
        return;
      } finally {
        setUploadingContentImg(false);
      }
    }
    const finalContent = serializeContentWithImages(form.content, effectiveImages);
    setBusyId(editingId ?? -1);
    try {
      if (modalMode === "create") {
        await managerService.createBlog({
          title: form.title.trim(),
          category: form.category,
          summary: form.summary.trim() || form.content.trim().slice(0, 140),
          content: finalContent,
          status: form.status,
        });
        showToast("Đã đăng bài viết mới thành công!", "success");
      } else if (modalMode === "edit" && editingId !== null) {
        await managerService.updateBlog(editingId, {
          title: form.title.trim(),
          category: form.category,
          summary: form.summary.trim(),
          content: finalContent,
          status: form.status,
        });
        showToast("Đã cập nhật nội dung bài viết!", "success");
      }
      setModalMode(null);
      await loadBlogs();
    } catch (e: any) {
      showToast(e?.response?.data?.message || "Không thể lưu bài viết", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <BookOpen size={24} className="text-[#F97316]" />
            Quản lý Diễn đàn
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Đăng bài mới, kiểm duyệt, xem trước, chỉnh sửa, ẩn hoặc xóa bài viết trên hệ thống.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F97316] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#ea580c] shadow-xs cursor-pointer shrink-0"
        >
          <Plus size={16} />
          <span>Đăng bài</span>
        </button>
      </div>

      {/* Filters (Không overflow-hidden để dropdown chuyên mục không bị cắt) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-wrap gap-2">
          {[
            { id: "ALL" as const, label: `Tất cả (${blogs.length})` },
            {
              id: "PUBLISHED" as const,
              label: `Đang hiển thị (${blogs.filter((b) => b.status === "PUBLISHED").length})`,
            },
            {
              id: "DRAFT" as const,
              label: `Đã ẩn (${blogs.filter((b) => b.status !== "PUBLISHED").length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          {/* Custom Dropdown "Tất cả chuyên mục" */}
          <div className="relative" ref={filterCatRef}>
            <button
              type="button"
              onClick={() => setFilterCatOpen((prev) => !prev)}
              className="w-full sm:w-52 flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100 cursor-pointer"
            >
              <span className="truncate">
                {categoryFilter === "ALL" ? "Tất cả chuyên mục" : categoryFilter}
              </span>
              <ChevronDown
                size={15}
                className={`text-slate-400 shrink-0 transition-transform ${
                  filterCatOpen ? "rotate-180 text-[#F97316]" : ""
                }`}
              />
            </button>

            {filterCatOpen && (
              <div className="absolute left-0 sm:right-0 sm:left-auto z-40 mt-2 w-full sm:w-60 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {[
                  { value: "ALL", label: "Tất cả chuyên mục" },
                  ...categories.map((cat) => ({ value: cat, label: cat })),
                ].map((opt) => {
                  const active = categoryFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setCategoryFilter(opt.value);
                        setFilterCatOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? "bg-orange-50 text-[#ea580c] font-bold"
                          : "text-slate-700 hover:bg-slate-50 font-medium"
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {active && <Check size={14} className="text-[#ea580c] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tiêu đề, tác giả..."
              className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 size={28} className="animate-spin text-slate-400" />
          </div>
        ) : filteredBlogs.length === 0 ? (
          <div className="text-center py-20 text-sm text-slate-500">
            Không có bài viết nào phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase">
                  <th className="px-4 py-3.5">Bài viết</th>
                  <th className="px-4 py-3.5">Chuyên mục</th>
                  <th className="px-4 py-3.5">Người đăng</th>
                  <th className="px-4 py-3.5">Trạng thái</th>
                  <th className="px-4 py-3.5">Lượt xem</th>
                  <th className="px-4 py-3.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredBlogs.map((blog) => {
                  const isPublished = blog.status === "PUBLISHED";
                  const authorInfo = getNormalizedAuthor(blog.author);
                  return (
                    <tr key={blog.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 max-w-xs">
                        <div className="font-semibold text-slate-900 line-clamp-1">{blog.title}</div>
                        <div className="text-xs text-slate-400 line-clamp-1 mt-0.5">
                          {blog.summary || "Không có tóm tắt"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-block rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          {blog.category}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-xs font-semibold text-slate-800">{authorInfo.name}</div>
                        {authorInfo.name !== authorInfo.roleLabel && (
                          <div className="text-[11px] text-[#F97316] font-medium">{authorInfo.roleLabel}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {isPublished ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 size={12} /> Đang hiển thị
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                            <EyeOff size={12} /> Đã ẩn
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-slate-600">
                        {blog.views_count || 0}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewBlog(blog)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Xem trước"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(blog)}
                            className="rounded-lg border border-slate-200 p-1.5 text-blue-600 hover:bg-blue-50 cursor-pointer"
                            title="Chỉnh sửa"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === blog.id}
                            onClick={() => void handleToggleVisibility(blog)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                              isPublished
                                ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                            title={isPublished ? "Ẩn bài viết" : "Hiển thị lại bài viết"}
                          >
                            {isPublished ? "Ẩn" : "Hiện"}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === blog.id}
                            onClick={() => handleDelete(blog)}
                            className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                            title="Xóa bài viết"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewBlog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 sm:p-6">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 sm:p-8 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <span className="inline-block rounded-lg bg-orange-50 px-2.5 py-1 text-xs font-bold text-[#F97316]">
                  {previewBlog.category}
                </span>
                <h2 className="text-xl font-bold text-slate-900 mt-2">{previewBlog.title}</h2>
                <div className="flex items-center gap-4 text-xs text-slate-500 mt-2">
                  <span className="inline-flex items-center gap-1">
                    <User size={13} />
                    {getNormalizedAuthor(previewBlog.author).name}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={13} />
                    {new Date(previewBlog.created_at).toLocaleDateString("vi-VN")}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewBlog(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-sm">{renderContentPreview(previewBlog.content)}</div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal (Bỏ ảnh bìa, thay bằng chèn ảnh nội dung) */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 sm:p-6">
          <div className="w-full max-w-2xl md:max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {modalMode === "create" ? "Đăng bài viết mới" : "Chỉnh sửa bài viết"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bài viết hiển thị công khai trên Diễn đàn / Blogs khi đặt trạng thái Đang hiển thị.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tiêu đề bài viết</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Nhập tiêu đề bài viết..."
                  className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="relative" ref={catDropRef}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Chuyên mục</label>
                  <button
                    type="button"
                    onClick={() => {
                      setCatDropdownOpen((prev) => !prev);
                      setStatusDropdownOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100 cursor-pointer"
                  >
                    <span className="truncate">{form.category}</span>
                    <ChevronDown
                      size={16}
                      className={`text-slate-400 shrink-0 transition-transform ${
                        catDropdownOpen ? "rotate-180 text-[#F97316]" : ""
                      }`}
                    />
                  </button>
                  {catDropdownOpen && (
                    <div className="absolute left-0 right-0 z-50 mt-2 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                      {categories.map((cat) => {
                        const active = form.category === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setForm({ ...form, category: cat });
                              setCatDropdownOpen(false);
                            }}
                            className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                              active
                                ? "bg-orange-50 text-[#ea580c] font-semibold"
                                : "text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <span>{cat}</span>
                            {active && <Check size={15} className="text-[#ea580c]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="relative" ref={statusDropRef}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Trạng thái hiển thị</label>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusDropdownOpen((prev) => !prev);
                      setCatDropdownOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100 cursor-pointer"
                  >
                    <span>{form.status === "PUBLISHED" ? "Đang hiển thị" : "Đã ẩn"}</span>
                    <ChevronDown
                      size={16}
                      className={`text-slate-400 shrink-0 transition-transform ${
                        statusDropdownOpen ? "rotate-180 text-[#F97316]" : ""
                      }`}
                    />
                  </button>
                  {statusDropdownOpen && (
                    <div className="absolute left-0 right-0 z-50 mt-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                      {[
                        { value: "PUBLISHED" as const, label: "Đang hiển thị" },
                        { value: "DRAFT" as const, label: "Đã ẩn" },
                      ].map((opt) => {
                        const active = form.status === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setForm({ ...form, status: opt.value });
                              setStatusDropdownOpen(false);
                            }}
                            className={`w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                              active
                                ? "bg-orange-50 text-[#ea580c] font-semibold"
                                : "text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && <Check size={15} className="text-[#ea580c]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tóm tắt ngắn</label>
                <input
                  type="text"
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  placeholder="Mô tả ngắn gọn nội dung chính..."
                  className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nội dung bài viết</label>
                <textarea
                  rows={6}
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                  placeholder="Nhập nội dung bài viết..."
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100"
                  required
                />
              </div>

              {/* Chèn ảnh nội dung bài viết */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <ImageIcon size={14} className="text-[#F97316]" />
                  <span>Chèn ảnh vào nội dung bài viết (không bắt buộc)</span>
                </label>

                <div className="flex flex-col sm:flex-row gap-2">
                  <label className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0">
                    {uploadingContentImg ? (
                      <Loader2 size={14} className="animate-spin text-[#F97316]" />
                    ) : (
                      <Upload size={14} className="text-[#F97316]" />
                    )}
                    <span>{uploadingContentImg ? "Đang tải..." : "Tải ảnh lên"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingContentImg}
                      onChange={(e) => void handleUploadContentImage(e.target.files?.[0])}
                    />
                  </label>

                  <div className="flex flex-1 gap-2">
                    <input
                      type="url"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      placeholder="Hoặc dán URL hình ảnh..."
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={uploadingContentImg || !imageUrlInput.trim()}
                      onClick={() => void handleAddImageUrl()}
                      className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {uploadingContentImg ? "Đang tải..." : "Chèn URL"}
                    </button>
                  </div>
                </div>

                {contentImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {contentImages.map((url, idx) => (
                      <div key={`${url}-${idx}`} className="relative rounded-lg overflow-hidden border border-slate-200 bg-white h-20">
                        <img src={url} alt={`Ảnh nội dung ${idx + 1}`} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setContentImages((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-1 right-1 rounded-full bg-black/70 p-1 text-white hover:bg-red-600 cursor-pointer"
                          title="Xóa ảnh"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="rounded-xl border border-slate-300 px-5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busyId !== null}
                  className="rounded-xl bg-[#F97316] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#ea580c] disabled:opacity-60 cursor-pointer"
                >
                  {busyId !== null ? "Đang lưu..." : modalMode === "create" ? "Đăng bài ngay" : "Lưu cập nhật"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminBlogsTab;
