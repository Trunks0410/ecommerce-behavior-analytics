import React, { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  Eye,
  Calendar,
  User,
  BookOpen,
  Loader2,
  Plus,
  X,
  ChevronDown,
  Check,
  Upload,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import managerService from "@/services/managerService";
import { axiosClient } from "@/shared/api/axiosClient";
import { useLanguage } from "@/shared/context/LanguageContext";
import useAuth from "@/hooks/useAuth";

const COMMUNITY_CATEGORIES = [
  "Hỏi - Đáp",
  "Đánh giá & Phản hồi",
  "Kinh nghiệm mua sắm",
  "Góp ý hệ thống",
];

const PAGE_SIZE = 10;

const isExcludedCategory = (cat?: string) =>
  /hướng\s*dẫn\s*(&|và)\s*chính\s*sách/i.test(String(cat || ""));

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

const buildContentBlocks = (text: string, images: string[]) => {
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

export const BlogListPage = () => {
  const { language, t } = useLanguage();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [blogs, setBlogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [contentImages, setContentImages] = useState<string[]>([]);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);

  const [form, setForm] = useState({
    title: "",
    category: "Hỏi - Đáp",
    summary: "",
    content: "",
  });

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const fetchBlogs = async () => {
    setLoading(true);
    setHasError(false);
    try {
      const data = await managerService.getBlogs({
        category: selectedCategory || undefined,
        search: search || undefined,
      });
      const visible = (data || []).filter((b: any) => !isExcludedCategory(b.category));
      setBlogs(visible);
      setCurrentPage(1);
    } catch (err) {
      console.error("Failed to load blog posts:", err);
      setHasError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchBlogs();
  }, [selectedCategory]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchBlogs();
  };

  const handleOpenCreate = () => {
    if (!isAuthenticated) {
      navigate("/auth/login");
      return;
    }
    setFormError(null);
    setContentImages([]);
    setImageUrlInput("");
    setShowCreateModal(true);
  };

  const handleUploadContentImage = async (file?: File | null) => {
    if (!file) return;
    setUploadingImage(true);
    setFormError(null);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await axiosClient.post("/blogs/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (res.data?.url) {
        setContentImages((prev) => [...prev, res.data.url]);
      }
    } catch (err: any) {
      setFormError(err?.response?.data?.message || "Không thể tải ảnh lên. Vui lòng thử lại.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddImageUrl = async () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    setUploadingImage(true);
    setFormError(null);
    try {
      const res = await axiosClient.post("/blogs/upload-url", { url: trimmed });
      if (res.data?.url) {
        setContentImages((prev) => [...prev, res.data.url]);
        setImageUrlInput("");
      }
    } catch (err: any) {
      setFormError(err?.response?.data?.message || "Không thể tải ảnh từ URL này.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.title.trim() || !form.content.trim()) {
      setFormError("Vui lòng nhập đầy đủ tiêu đề và nội dung bài viết.");
      return;
    }

    try {
      setSubmitting(true);
      let effectiveImages = [...contentImages];
      if (imageUrlInput.trim()) {
        const res = await axiosClient.post("/blogs/upload-url", { url: imageUrlInput.trim() });
        if (res.data?.url) {
          effectiveImages.push(res.data.url);
          setImageUrlInput("");
        }
      }
      const serializedContent =
        effectiveImages.length > 0
          ? buildContentBlocks(form.content, effectiveImages)
          : form.content.trim();

      await axiosClient.post("/blogs", {
        title: form.title.trim(),
        category: form.category,
        summary: form.summary.trim() || form.content.trim().slice(0, 140),
        content: serializedContent,
      });

      setForm({ title: "", category: "Hỏi - Đáp", summary: "", content: "" });
      setContentImages([]);
      setImageUrlInput("");
      setShowCreateModal(false);
      setSelectedCategory("");
      await fetchBlogs();
    } catch (err: any) {
      setFormError(err?.response?.data?.message || "Không thể đăng bài viết. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  };

  const allCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...COMMUNITY_CATEGORIES,
          ...blogs.map((b) => b.category).filter((cat) => cat && !isExcludedCategory(cat)),
        ])
      ),
    [blogs]
  );

  const totalPages = Math.max(1, Math.ceil(blogs.length / PAGE_SIZE));
  const pagedBlogs = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return blogs.slice(start, start + PAGE_SIZE);
  }, [blogs, currentPage]);

  const locale = language === "vi" ? "vi-VN" : "en-US";

  return (
    <div className="min-h-screen bg-[#F4F4F0] px-4 pt-8 pb-16 text-slate-900 animate-in fade-in duration-300 dark:bg-slate-950 dark:text-slate-100 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Compact Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs">
          <div>
            <span className="inline-block rounded-full bg-orange-50 dark:bg-orange-950/50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#ee4d2d]">
              Hỏi - Đáp · Đánh giá · Phản hồi
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 mt-2">
              Diễn đàn &amp; Blog MeeMart
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-slate-400 mt-1">
              Nơi khách hàng, nhà bán hàng và quản trị viên trao đổi kinh nghiệm và góp ý.
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#ee4d2d] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#d03e1e] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus size={15} />
            <span>{isAuthenticated ? "Đăng bài viết" : "Đăng nhập để đăng bài"}</span>
          </button>
        </div>

        {/* Filters & Search: Các mục nằm trên, thanh tìm kiếm căn giữa bên dưới */}
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-center gap-2 w-full">
            <button
              onClick={() => setSelectedCategory("")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                selectedCategory === ""
                  ? "bg-slate-900 text-white dark:bg-[#ee4d2d]"
                  : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-200"
              }`}
            >
              {t("blog_all_categories")}
            </button>
            {allCategories.map((cat: string) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? "bg-slate-900 text-white dark:bg-[#ee4d2d]"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-slate-800 dark:text-slate-200"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit} className="relative w-full max-w-md mx-auto">
            <input
              type="text"
              aria-label={t("blog_search")}
              placeholder="Tìm tiêu đề bài viết..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-gray-300 bg-gray-50 py-2.5 pl-4 pr-10 text-xs sm:text-sm text-slate-900 focus:border-[#ee4d2d] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              aria-label={t("blog_search")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
            >
              <Search size={16} />
            </button>
          </form>
        </div>

        {/* List */}
        {loading ? (
          <div className="flex justify-center rounded-2xl border border-gray-200 bg-white py-20 dark:border-slate-800 dark:bg-slate-900">
            <Loader2 className="animate-spin text-[#ee4d2d]" size={32} />
          </div>
        ) : hasError ? (
          <div className="rounded-2xl border border-gray-200 bg-white py-16 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">{t("blog_load_error")}</p>
            <button
              type="button"
              onClick={fetchBlogs}
              className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-[#ee4d2d] cursor-pointer"
            >
              {t("blog_retry")}
            </button>
          </div>
        ) : pagedBlogs.length === 0 ? (
          <div className="rounded-2xl border border-gray-200 bg-white py-16 text-center dark:border-slate-800 dark:bg-slate-900">
            <BookOpen size={40} className="mx-auto text-gray-300 mb-3" />
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t("blog_no_posts")}</h3>
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
              Hãy là người đầu tiên đặt câu hỏi, đánh giá hoặc chia sẻ ý kiến cùng cộng đồng MeeMart.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pagedBlogs.map((blog) => {
              const authorInfo = getNormalizedAuthor(blog.author);
              return (
                <article
                  key={blog.id}
                  onClick={() => navigate(`/blogs/${blog.slug}`)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate(`/blogs/${blog.slug}`);
                    }
                  }}
                  className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4 shadow-xs transition-all hover:border-[#ee4d2d] hover:shadow-md cursor-pointer dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-md bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 px-2 py-0.5 font-semibold">
                        {blog.category}
                      </span>
                      <span className="flex items-center gap-1 text-gray-400">
                        <Calendar size={11} />
                        {new Date(blog.created_at).toLocaleDateString(locale)}
                      </span>
                      <span className="flex items-center gap-1 text-gray-400">
                        <Eye size={11} />
                        {blog.views_count || 0}
                      </span>
                    </div>

                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-[#ee4d2d] transition-colors line-clamp-1">
                      {blog.title}
                    </h2>

                    <p className="text-xs text-gray-500 dark:text-slate-400 line-clamp-1">
                      {blog.summary || t("blog_summary_fallback")}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <User size={13} className="text-gray-400 shrink-0" />
                      <span className="text-xs font-semibold text-gray-700 dark:text-slate-300">
                        {authorInfo.name}
                      </span>
                      {authorInfo.name !== authorInfo.roleLabel && (
                        <span className="rounded bg-orange-50 dark:bg-orange-950/50 text-[#ee4d2d] px-1.5 py-0.5 text-[10px] font-bold">
                          {authorInfo.roleLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Pagination (tối đa 10 bài viết / trang) */}
        {!loading && !hasError && blogs.length > PAGE_SIZE && (
          <div className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <span className="text-gray-500 dark:text-slate-400">
              Trang {currentPage} / {totalPages} ({blogs.length} bài viết)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer dark:border-slate-700 dark:text-slate-200"
              >
                <ChevronLeft size={14} /> Trước
              </button>
              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  className={`min-w-[30px] rounded-lg px-2.5 py-1.5 font-bold cursor-pointer ${
                    page === currentPage
                      ? "bg-[#ee4d2d] text-white"
                      : "border border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:text-slate-200"
                  }`}
                >
                  {page}
                </button>
              ))}
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 cursor-pointer dark:border-slate-700 dark:text-slate-200"
              >
                Sau <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create Community Post Modal (Không cần ảnh bìa, có thêm ảnh nội dung) */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 sm:p-6">
          <div className="w-full max-w-2xl md:max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border-2 border-black bg-white p-6 sm:p-8 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-gray-100 dark:border-slate-800">
              <div>
                <h2 className="text-xl font-black uppercase text-gray-900 dark:text-slate-100">
                  Đăng bài chia sẻ / Hỏi - Đáp
                </h2>
                <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                  Bài viết sẽ hiển thị công khai để mọi người cùng tham khảo và phản hồi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-2 rounded-xl text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreatePost} className="mt-5 space-y-4">
              {formError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-red-700">
                  {formError}
                </div>
              )}

              <div className="relative" ref={categoryDropdownRef}>
                <label className="block text-xs font-bold uppercase text-gray-700 dark:text-slate-300 mb-1.5">
                  Chuyên mục
                </label>
                <button
                  type="button"
                  onClick={() => setCategoryDropdownOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-3 rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-gray-900 dark:text-slate-100 hover:border-[#ee4d2d] focus:outline-none focus:ring-2 focus:ring-orange-100 transition-all cursor-pointer"
                >
                  <span>{form.category}</span>
                  <ChevronDown
                    size={16}
                    className={`text-gray-400 transition-transform duration-150 ${
                      categoryDropdownOpen ? "rotate-180 text-[#ee4d2d]" : ""
                    }`}
                  />
                </button>

                {categoryDropdownOpen && (
                  <div className="absolute left-0 right-0 z-50 mt-2 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 shadow-xl">
                    {COMMUNITY_CATEGORIES.map((cat) => {
                      const active = form.category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setForm({ ...form, category: cat });
                            setCategoryDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-orange-50 dark:bg-orange-950/40 text-[#ee4d2d] font-semibold"
                              : "text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-700"
                          }`}
                        >
                          <span>{cat}</span>
                          {active && <Check size={15} className="text-[#ee4d2d]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-700 dark:text-slate-300 mb-1.5">
                  Tiêu đề bài viết
                </label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ví dụ: Kinh nghiệm chọn size áo / Góp ý tính năng..."
                  className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm text-gray-900 dark:text-slate-100 focus:border-[#ee4d2d] focus:outline-none focus:ring-2 focus:ring-orange-100"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-700 dark:text-slate-300 mb-1.5">
                  Tóm tắt ngắn (không bắt buộc)
                </label>
                <input
                  type="text"
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  placeholder="Mô tả ngắn gọn nội dung chính"
                  className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm text-gray-900 dark:text-slate-100 focus:border-[#ee4d2d] focus:outline-none focus:ring-2 focus:ring-orange-100"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-700 dark:text-slate-300 mb-1.5">
                  Nội dung chi tiết
                </label>
                <textarea
                  rows={5}
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                  placeholder="Nhập câu hỏi, đánh giá hoặc phản hồi ý kiến của bạn..."
                  className="w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm text-gray-900 dark:text-slate-100 focus:border-[#ee4d2d] focus:outline-none focus:ring-2 focus:ring-orange-100"
                  required
                />
              </div>

              {/* Ảnh nội dung bài viết */}
              <div className="space-y-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50/80 dark:bg-slate-800/50 p-4">
                <label className="flex items-center gap-1.5 text-xs font-bold uppercase text-gray-700 dark:text-slate-300">
                  <ImageIcon size={14} className="text-[#ee4d2d]" />
                  <span>Chèn ảnh vào nội dung bài viết (không bắt buộc)</span>
                </label>

                <div className="flex flex-col sm:flex-row gap-2">
                  <label className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-gray-700 dark:text-slate-200 hover:bg-gray-100 cursor-pointer shrink-0">
                    {uploadingImage ? (
                      <Loader2 size={14} className="animate-spin text-[#ee4d2d]" />
                    ) : (
                      <Upload size={14} className="text-[#ee4d2d]" />
                    )}
                    <span>{uploadingImage ? "Đang tải ảnh..." : "Tải ảnh lên"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={(e) => void handleUploadContentImage(e.target.files?.[0])}
                    />
                  </label>

                  <div className="flex flex-1 gap-2">
                    <input
                      type="url"
                      value={imageUrlInput}
                      onChange={(e) => setImageUrlInput(e.target.value)}
                      placeholder="Hoặc dán URL hình ảnh..."
                      className="flex-1 rounded-xl border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddImageUrl}
                      className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700 cursor-pointer shrink-0"
                    >
                      Chèn URL
                    </button>
                  </div>
                </div>

                {contentImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {contentImages.map((url, idx) => (
                      <div key={`${url}-${idx}`} className="relative group rounded-lg overflow-hidden border border-gray-200 bg-white h-20">
                        <img src={url} alt={`Ảnh ${idx + 1}`} className="w-full h-full object-cover" />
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
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl border border-gray-300 dark:border-slate-700 px-5 py-2.5 text-xs font-bold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-[#ee4d2d] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#d03e1e] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? "Đang đăng..." : "Đăng bài ngay"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BlogListPage;
