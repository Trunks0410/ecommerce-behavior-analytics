import React, { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Eye, Package, Search, X } from "lucide-react";
import { managerService } from "@/services/managerService";

interface ProductApprovalTabProps {
  showToast: (msg: string, type?: "success" | "error") => void;
}

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  PENDING: {
    label: "Chờ duyệt",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  APPROVED: {
    label: "Đã duyệt",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  REJECTED: {
    label: "Từ chối",
    className: "bg-red-50 text-red-700 border-red-200",
  },
  HIDDEN: {
    label: "Đã ẩn",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

export const ProductApprovalTab: React.FC<ProductApprovalTabProps> = ({ showToast }) => {
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"PENDING" | "APPROVED" | "REJECTED" | "HIDDEN" | "ALL">("PENDING");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [previewProduct, setPreviewProduct] = useState<any | null>(null);
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const [pending, active] = await Promise.all([
        managerService.getPendingProducts().catch(() => []),
        managerService.getActiveProducts().catch(() => []),
      ]);
      const merged = [...(Array.isArray(pending) ? pending : []), ...(Array.isArray(active) ? active : [])];
      const byId = new Map<number, any>();
      merged.forEach((p: any) => {
        if (p?.id && !byId.has(Number(p.id))) {
          byId.set(Number(p.id), p);
        }
      });
      setProducts(Array.from(byId.values()));
    } catch {
      showToast("Không thể tải danh sách sản phẩm cần duyệt", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchProducts();
  }, []);

  const counts = useMemo(() => {
    const c = { ALL: products.length, PENDING: 0, APPROVED: 0, REJECTED: 0, HIDDEN: 0 };
    products.forEach((p) => {
      if (p.approval_status === "PENDING") c.PENDING += 1;
      else if (p.approval_status === "APPROVED") c.APPROVED += 1;
      else if (p.approval_status === "REJECTED") c.REJECTED += 1;
      else if (p.approval_status === "HIDDEN") c.HIDDEN += 1;
    });
    return c;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter !== "ALL" && p.approval_status !== statusFilter) return false;
      if (!q) return true;
      const name = String(p.name || "").toLowerCase();
      const shopName = String(p.shop?.shop_name || "").toLowerCase();
      const sku = String(p.variants?.[0]?.sku || "").toLowerCase();
      return name.includes(q) || shopName.includes(q) || sku.includes(q);
    });
  }, [products, statusFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, searchTerm]);

  const handleUpdateStatus = async (productId: number, status: "APPROVED" | "REJECTED" | "HIDDEN", reason?: string) => {
    setProcessingId(productId);
    try {
      await managerService.updateProductStatus(productId, status, reason);
      setProducts((prev) =>
        prev.map((p) => (Number(p.id) === Number(productId) ? { ...p, approval_status: status } : p)),
      );
      if (previewProduct && Number(previewProduct.id) === Number(productId)) {
        setPreviewProduct((prev: any) => (prev ? { ...prev, approval_status: status } : null));
      }
      showToast(
        status === "APPROVED"
          ? "Đã phê duyệt sản phẩm thành công"
          : status === "REJECTED"
            ? "Đã từ chối sản phẩm"
            : "Đã ẩn sản phẩm",
        "success",
      );
      setRejectTarget(null);
      setRejectReason("");
    } catch (err: any) {
      showToast(err?.response?.data?.message || "Không thể cập nhật trạng thái sản phẩm", "error");
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#1E293B] flex items-center gap-2">
            <Package className="text-[#ee4d2d]" size={22} />
            Phê duyệt sản phẩm
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Kiểm duyệt sản phẩm mới hoặc sản phẩm vừa chỉnh sửa từ nhà bán hàng trước khi hiển thị công khai trên sàn.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm tên sản phẩm, shop, SKU..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#ee4d2d]"
          />
        </div>
      </div>

      {/* Bộ lọc trạng thái */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: "PENDING", label: `Chờ duyệt (${counts.PENDING})` },
          { id: "APPROVED", label: `Đã duyệt (${counts.APPROVED})` },
          { id: "REJECTED", label: `Từ chối (${counts.REJECTED})` },
          { id: "HIDDEN", label: `Đã ẩn (${counts.HIDDEN})` },
          { id: "ALL", label: `Tất cả (${counts.ALL})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id as any)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === tab.id
                ? "bg-[#1E293B] text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Bảng danh sách sản phẩm */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse table-fixed">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-3 whitespace-nowrap w-[25%]">Sản phẩm</th>
                <th className="px-3 py-3 whitespace-nowrap w-[12%]">Shop</th>
                <th className="px-3 py-3 whitespace-nowrap w-[14%]">Danh mục</th>
                <th className="px-3 py-3 whitespace-nowrap w-[17%]">Mã SKU</th>
                <th className="px-3 py-3 whitespace-nowrap w-[10%]">Giá bán</th>
                <th className="px-3 py-3 whitespace-nowrap w-[10%]">Trạng thái</th>
                <th className="px-3 py-3 whitespace-nowrap text-right w-[12%]">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Đang tải danh sách sản phẩm...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    Không có sản phẩm nào phù hợp.
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((p) => {
                  const primaryImg =
                    p.images?.find((img: any) => img.is_primary)?.image_url ||
                    p.images?.[0]?.image_url ||
                    "/placeholder.jpg";
                  const skuList: string[] = Array.isArray(p.variants) && p.variants.length > 0
                    ? p.variants.map((v: any) => v.sku).filter(Boolean)
                    : [`PROD-${p.id}`];
                  const skuText = skuList.join(", ");
                  const badge = STATUS_BADGES[p.approval_status] || STATUS_BADGES.PENDING;
                  const isBusy = processingId === p.id;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-3 py-3 align-middle">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={primaryImg}
                            alt={p.name}
                            className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                          <span className="font-semibold text-slate-800 line-clamp-2 break-words" title={p.name}>
                            {p.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-600 align-middle">
                        <span className="block break-words leading-snug" title={p.shop?.shop_name || `Shop #${p.shop_id}`}>
                          {p.shop?.shop_name || `Shop #${p.shop_id}`}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-600 align-middle">
                        <span className="block break-words leading-snug" title={p.category?.name || "—"}>
                          {p.category?.name || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-500 align-middle">
                        <div className="space-y-0.5" title={skuText}>
                          {skuList.slice(0, 3).map((s, sIdx) => (
                            <div key={sIdx} className="break-words leading-snug text-[11px]">
                              {s}
                            </div>
                          ))}
                          {skuList.length > 3 && (
                            <div className="text-[10px] font-sans font-semibold text-slate-400">
                              +{skuList.length - 3} SKU khác
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-bold text-slate-800 whitespace-nowrap align-middle">
                        {Number(p.sale_price || p.price || 0).toLocaleString("vi-VN")}₫
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap align-middle">
                        <span className={`inline-flex items-center whitespace-nowrap px-2 py-1 rounded-md text-[11px] font-bold border ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap align-middle">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewProduct(p)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Xem nhanh"
                          >
                            <Eye size={14} />
                          </button>
                          {p.approval_status !== "APPROVED" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleUpdateStatus(p.id, "APPROVED")}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <Check size={13} />
                              <span>Duyệt</span>
                            </button>
                          )}
                          {p.approval_status !== "REJECTED" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectTarget(p);
                                setRejectReason("");
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <X size={13} />
                              <span>Từ chối</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang 20 sản phẩm / trang */}
        {!loading && filteredProducts.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <span className="text-slate-600 font-medium">
              Hiển thị{" "}
              <strong className="text-slate-900">
                {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredProducts.length)}
              </strong>{" "}
              trên tổng <strong className="text-slate-900">{filteredProducts.length}</strong> sản phẩm (Trang{" "}
              {safePage}/{totalPages})
            </span>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 font-semibold cursor-pointer"
                >
                  <ChevronLeft size={14} /> Trước
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((pNum) => {
                    if (totalPages <= 7) return true;
                    if (pNum === 1 || pNum === totalPages) return true;
                    return Math.abs(pNum - safePage) <= 1;
                  })
                  .reduce<Array<number | "ellipsis">>((acc, pNum, idx, arr) => {
                    if (idx > 0 && pNum - arr[idx - 1] > 1) acc.push("ellipsis");
                    acc.push(pNum);
                    return acc;
                  }, [])
                  .map((item, idx) =>
                    item === "ellipsis" ? (
                      <span key={`e-${idx}`} className="px-2 text-slate-400">
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setPage(item)}
                        className={`min-w-[32px] h-8 px-2 rounded-lg border font-bold transition-colors cursor-pointer ${
                          safePage === item
                            ? "bg-[#1E293B] text-white border-[#1E293B]"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {item}
                      </button>
                    ),
                  )}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 font-semibold cursor-pointer"
                >
                  Sau <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal xem nhanh sản phẩm */}
      {previewProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{previewProduct.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Shop: <strong>{previewProduct.shop?.shop_name || "—"}</strong> · Danh mục:{" "}
                  <strong>{previewProduct.category?.name || "—"}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewProduct(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 p-3 rounded-xl">
              <div>
                <span className="text-slate-400 block">Giá niêm yết</span>
                <strong className="text-slate-800">{Number(previewProduct.price || 0).toLocaleString("vi-VN")}₫</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Giá khuyến mãi</span>
                <strong className="text-[#ee4d2d]">
                  {previewProduct.sale_price
                    ? `${Number(previewProduct.sale_price).toLocaleString("vi-VN")}₫`
                    : "Không có"}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Mã SKU</span>
                <strong className="font-mono text-slate-800">
                  {previewProduct.variants?.[0]?.sku || `PROD-${previewProduct.id}`}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Tồn kho</span>
                <strong className="text-slate-800">
                  {(previewProduct.variants || []).reduce(
                    (s: number, v: any) => s + Number(v.stock_quantity || 0),
                    0,
                  )}
                </strong>
              </div>
            </div>

            {previewProduct.images?.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {previewProduct.images.map((img: any, idx: number) => (
                  <img
                    key={idx}
                    src={img.image_url}
                    alt={`${previewProduct.name} ${idx + 1}`}
                    className="w-20 h-20 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                ))}
              </div>
            )}

            {previewProduct.description && (
              <div className="text-xs text-slate-600 bg-slate-50/70 p-3 rounded-xl max-h-40 overflow-y-auto whitespace-pre-line">
                {previewProduct.description}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              {previewProduct.approval_status !== "REJECTED" && (
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(previewProduct);
                    setRejectReason("");
                  }}
                  className="px-4 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  Từ chối
                </button>
              )}
              {previewProduct.approval_status !== "APPROVED" && (
                <button
                  type="button"
                  onClick={() => handleUpdateStatus(previewProduct.id, "APPROVED")}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Phê duyệt sản phẩm
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal nhập lý do từ chối */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Từ chối phê duyệt sản phẩm</h3>
            <p className="text-xs text-slate-500">
              Sản phẩm: <strong>{rejectTarget.name}</strong>
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Nhập lý do từ chối (tùy chọn) để gửi thông báo cho nhà bán hàng..."
              className="w-full border border-slate-200 rounded-xl p-3 text-xs focus:outline-none focus:border-[#ee4d2d]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={processingId === rejectTarget.id}
                onClick={() => handleUpdateStatus(rejectTarget.id, "REJECTED", rejectReason)}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Xác nhận từ chối
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
