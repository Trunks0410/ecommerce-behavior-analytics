import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Package, MapPin, CreditCard,
  CheckCircle, Calendar, Hash, Loader2, DollarSign,
  Star, X, Store, Camera, Video, Truck, Copy, Check, Wallet, Clock
} from 'lucide-react';
import { axiosClient } from '@/shared/api/axiosClient';
import PaymentCountdownButton from '@/shared/components/ui/PaymentCountdownButton';
import { useOrderDetail, useRetryPayment, useShipmentDetail } from '@/hooks/useOrders';
import { submitSepayCheckoutForm } from '@/shared/utils/paymentRedirect';
import { useCreateReview, useUpdateReview } from '@/hooks/useReviews';
import { OrderStatus } from '@/shared/types/order.types';
import { useSystemSettings } from '@/hooks/useSystemSettings';
import { useAddToCart } from '@/hooks/useCart';
import { ReturnOrderModal } from '@/shared/components/modals/ReturnOrderModal';
import orderService from '@/services/orderService';
import { useLanguage } from '@/shared/context/LanguageContext';
import { getOrderStatusLabel, getShipmentStatusLabel } from '@/shared/utils/statusUtils';

const OrderDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const { data: order, isLoading, isError } = useOrderDetail(Number(id));
  const { data: shipment, isLoading: isShipmentLoading } = useShipmentDetail(Number(id));
  const { data: systemSettings } = useSystemSettings() as any;
  const { language, t } = useLanguage();
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [copiedTracking, setCopiedTracking] = useState(false);

  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [selectedProductToReview, setSelectedProductToReview] =
    useState<any>(null);
  const [rating, setRating] = useState(5);
  
  const [comment, setComment] = useState('');
  const [reviewMediaFiles, setReviewMediaFiles] = useState<File[]>([]);
  const [existingMediaUrls, setExistingMediaUrls] = useState<string[]>([]);
  const [isUploadingReviewMedia, setIsUploadingReviewMedia] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const queryClient = useQueryClient();
  const [isUpdatingReview, setIsUpdatingReview] = useState(false);


  const createReviewMutation = useCreateReview();
  const updateReviewMutation = useUpdateReview();
  const retryPaymentMutation = useRetryPayment();
  const addToCartMutation = useAddToCart();

  const reviewSuggestions = language === 'vi'
    ? [
        'Chất lượng sản phẩm tuyệt vời',
        'Đóng gói đẹp và chắc chắn',
        'Giao hàng nhanh',
        'Shop phục vụ rất tốt',
        'Sản phẩm giống mô tả',
      ]
    : [
        'Excellent product quality',
        'Well-packaged and secure',
        'Fast delivery',
        'Great shop service',
        'Product matches the description',
      ];

  const handleSuggestionClick = (suggestion: string) => {
    setComment((prev) => (prev ? `${prev}. ${suggestion}` : suggestion));
  };

  const handleConfirmReceipt = async () => {
    const confirmText = t("order_detail_confirm_receipt");
    if (!window.confirm(confirmText)) return;
    setIsConfirming(true);
    try {
      if (order?.status === "SHIPPING" && shipment?.status === "DELIVERED") {
        await orderService.updateOrderStatus(Number(id), "DELIVERED");
      }
      await orderService.updateOrderStatus(Number(id), 'COMPLETED');
      alert(t("order_detail_confirmed_success"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["order", Number(id)] }),
        queryClient.invalidateQueries({ queryKey: ["shipment", Number(id)] }),
        queryClient.invalidateQueries({ queryKey: ["orders"] }),
        queryClient.invalidateQueries({ queryKey: ["orderCounts"] }),
      ]);
    } catch (error: any) {
      alert(`${t("error_label")}: ${error.response?.data?.message || error.message}`);
    } finally {
      setIsConfirming(false);
    }
  };

  const handleRetryPayment = (parentOrderId: number) => {
    retryPaymentMutation.mutate(parentOrderId, {
      onSuccess: (data) => {
        if (data.sepayCheckout) {
          submitSepayCheckoutForm(data.sepayCheckout);
        } else if (data.paymentUrl) {
          window.location.href = data.paymentUrl;
        }
      },
      onError: (error: any) => {
        alert(
          error.response?.data?.message || t("order_detail_retry_payment_error"),
        );
      },
    });
  };

  const handleRepurchase = async (items: any[]) => {
    try {
      const promises = items.map((item) => {
        const productId = item.product_id || item.variant?.product_id;
        const variantId = item.variant_id;
        const product = item.variant?.product || item.product;
        return addToCartMutation.mutateAsync({
          productId,
          variantId,
          quantity: item.quantity,
          product,
          variant: item.variant,
        });
      });
      await Promise.all(promises);
      navigate("/cart");
    } catch (error) {
      alert(t("order_detail_add_cart_error"));
    }
  };

  const handleOpenReviewModal = (item: any, existingReview?: any) => {
    setSelectedProductToReview(item);
    if (existingReview) {
      setRating(existingReview.rating);
      setComment(existingReview.comment || "");
      setExistingMediaUrls(Array.isArray(existingReview.images) ? existingReview.images : []);
      setReviewMediaFiles([]);
      setIsUpdatingReview(true);
    } else {
      setRating(5);
      setComment("");
      setExistingMediaUrls([]);
      setReviewMediaFiles([]);
      setIsUpdatingReview(false);
    }
    setReviewModalOpen(true);
  };

  // Tự động mở modal đánh giá khi điều hướng từ trang lịch sử đơn hàng (?action=review)
  useEffect(() => {
    if (searchParams.get("action") === "review" && order?.items?.length && order.status === "COMPLETED") {
      const firstUnreviewed = order.items.find((item: any) => {
        const pid = item.variant?.product_id || item.variant?.product?.id || item.product?.id;
        return !order.reviews?.some((r: any) => Number(r.product_id) === Number(pid));
      }) || order.items[0];
      const pid = firstUnreviewed.variant?.product_id || firstUnreviewed.variant?.product?.id || firstUnreviewed.product?.id;
      const existingReview = order.reviews?.find((r: any) => Number(r.product_id) === Number(pid));
      handleOpenReviewModal(firstUnreviewed, existingReview);
      searchParams.delete("action");
      setSearchParams(searchParams, { replace: true });
    }
  }, [order, searchParams]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductToReview) return;

    const productId =
      selectedProductToReview.variant?.product_id ||
      selectedProductToReview.variant?.product?.id ||
      selectedProductToReview.product?.id;

    let uploadedUrls: string[] = [];
    if (reviewMediaFiles.length > 0) {
      try {
        setIsUploadingReviewMedia(true);
        const formData = new FormData();
        reviewMediaFiles.forEach((file) => formData.append("images", file));
        const uploadRes = await axiosClient.post("/user/upload", formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        uploadedUrls = Array.isArray(uploadRes.data?.data) ? uploadRes.data.data : [];
      } catch (err: any) {
        alert(err?.response?.data?.message || "Không thể tải ảnh/video đánh giá lên. Vui lòng thử lại.");
        setIsUploadingReviewMedia(false);
        return;
      } finally {
        setIsUploadingReviewMedia(false);
      }
    }

    const payload = {
      order_id: order?.id,
      variant_id:
        selectedProductToReview.variant_id ||
        selectedProductToReview.variant?.id,
      rating,
      comment,
      images: [...existingMediaUrls, ...uploadedUrls],
    };

    if (isUpdatingReview) {
      updateReviewMutation.mutate(
        { productId, payload },
        {
          onSuccess: () => {
            setReviewModalOpen(false);
            alert(t("order_detail_review_updated"));
          },
          onError: (error: any) => {
            const errMsg =
              error?.response?.data?.message ||
              t("order_detail_review_update_error");
            alert(errMsg);
          },
        },
      );
    } else {
      createReviewMutation.mutate(
        { productId, payload },
        {
          onSuccess: () => {
            setReviewModalOpen(false);
            setComment("");
            setRating(5);
            alert(t("order_detail_review_success"));
          },
          onError: (error: any) => {
            const errMsg =
              error?.response?.data?.message ||
              t("order_detail_review_error");
            alert(errMsg);
          },
        },
      );
    }
  };

  const orderStatuses = language === 'vi'
    ? [
        { key: "PENDING", label: "Đơn mới" },
        { key: "CONFIRMED", label: "Đã xác nhận" },
        { key: "PREPARING", label: "Chuẩn bị hàng" },
        { key: "SHIPPING", label: "Đang giao" },
        { key: "COMPLETED", label: "Hoàn thành" },
      ]
    : [
        { key: "PENDING", label: "New order" },
        { key: "CONFIRMED", label: "Confirmed" },
        { key: "PREPARING", label: "Preparing" },
        { key: "SHIPPING", label: "Shipping" },
        { key: "COMPLETED", label: "Completed" },
      ];



  const getStatusColor = (status: OrderStatus) => {
    if (['DELIVERED', 'COMPLETED'].includes(status)) return 'bg-green-50 text-green-600 border-green-200 dark:bg-green-950/40 dark:text-green-300 dark:border-green-800';
    if (['SHIPPING'].includes(status)) return 'bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
    if (['CANCELLED', 'CANCEL_REQUESTED', 'FAILED'].includes(status)) return 'bg-red-50 text-red-600 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800';
    if (['RETURN_PENDING', 'RETURNED'].includes(status)) return 'bg-pink-50 text-pink-600 border-pink-200 dark:bg-pink-950/40 dark:text-pink-300 dark:border-pink-800';
    return 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800';
  };

  const renderReturnRequestTimeline = (retReq: any) => {
    const steps = [
      { key: "PENDING", label: t("orders_return_waiting_approval") },
      { key: "APPROVED", label: t("orders_return_accepted") },
      { key: "SHIPPING", label: t("orders_return_waiting_pickup") },
      { key: "COMPLETED", label: t("orders_return_done") }
    ];

    let currentIndex = 0;
    if (retReq.status === "COMPLETED" || order?.status === "RETURNED") {
      currentIndex = 4;
    } else if (retReq.status === "PENDING") {
      currentIndex = 0;
    } else if (retReq.status === "REJECTED") {
      steps[1] = { key: "REJECTED", label: t("orders_return_rejected_waiting_admin") };
      currentIndex = 1;
    } else if (retReq.status === "APPROVED_BY_SHOP" || retReq.status === "RESOLVED_BY_ADMIN") {
      currentIndex = 2; // shipping / in-transit is next
    }

    return (
      <div className="flex flex-row w-full mt-8 px-4 relative">
        {steps.map((s, idx) => {
          const isCompleted = idx < currentIndex;
          const isActive = idx <= currentIndex;

          let stepColor = 'bg-pink-500 border-pink-500';
          let textColor = 'text-pink-600';
          let shadowColor = 'rgba(236,72,153,0.3)';

          if (s.key === "REJECTED") {
            stepColor = 'bg-red-500 border-red-500';
            textColor = 'text-red-600';
            shadowColor = 'rgba(239,68,68,0.3)';
          }

          return (
            <div key={s.key} className="flex-1 flex flex-col items-center relative group">
              {idx < steps.length - 1 && (
                <div className={`absolute top-5 left-1/2 w-full h-[3px] ${isActive && s.key !== "REJECTED" ? 'bg-pink-500' : 'bg-gray-200'} -z-10 transition-all`}></div>
              )}
              <div className={`w-10 h-10 rounded-full flex items-center justify-center border-[3px] text-sm transition-all duration-300 ${isActive ? `${stepColor} text-white shadow-[0_0_15px_${shadowColor}] scale-110` : 'bg-white border-gray-300 text-gray-400 font-bold dark:bg-slate-800 dark:border-slate-600'}`}>
                {isCompleted ? <CheckCircle size={20} /> : idx + 1}
              </div>
              <p className={`text-xs mt-4 font-black uppercase tracking-wider text-center transition-all ${isActive ? `${textColor} translate-y-1` : 'text-gray-400'}`}>
                {s.label}
              </p>
            </div>
          );
        })}
      </div>
    );
  };

  const isFailedDeliveryReturn = order && ['RETURN_PENDING', 'RETURNED'].includes(order.status) && (!order.returnRequests || order.returnRequests.length === 0);
  const displayStatus = isFailedDeliveryReturn
    ? 'FAILED'
    : order?.status === "SHIPPING" && shipment?.status === "DELIVERED"
      ? "DELIVERED"
      : order?.status === "SHIPPING" && shipment?.status === "RETURNED"
        ? "RETURNED"
        : order?.status;

  const renderTimeline = (currentStatus: string) => {
    if (!order) return null;
    if (['CANCELLED', 'CANCEL_REQUESTED', 'FAILED', 'RETURN_PENDING', 'RETURNED'].includes(currentStatus)) {
      let title = t("order_detail_cancelled");
      let desc = t("order_detail_cancelled_desc");
      let colorClass = "text-red-600";
      let bgClass = "bg-red-50 border-red-200";
      let borderClass = "border-red-500";
      let symbol = "!";

      if (currentStatus === 'FAILED') {
        title = t("order_detail_delivery_failed");
        const failedHistory = shipment?.histories?.find(h => ['FAILED', 'DELIVERY_FAILED'].includes(h.status));
        desc = failedHistory?.note ? `${t("order_detail_reason_prefix")} ${failedHistory.note}` : t("order_detail_order_failed");
      } else if (currentStatus === 'RETURN_PENDING') {
        if (order.returnRequests && order.returnRequests.length > 0) {
          const retReq = order.returnRequests[0];
          if (retReq.status === "PENDING") {
            title = t("order_detail_return_waiting");
            desc = t("order_detail_return_waiting_desc");
          } else if (retReq.status === "APPROVED_BY_SHOP") {
            title = t("order_detail_return_accepted");
            desc = t("order_detail_return_accepted_desc");
          } else if (retReq.status === "REJECTED") {
            title = t("order_detail_return_rejected");
            desc = t("order_detail_return_rejected_desc");
          } else {
            title = t("order_detail_return_processing");
            desc = t("order_detail_return_processing_desc");
          }
        } else {
          title = t("order_detail_returning");
          desc = t("order_detail_returning_desc");
        }
        colorClass = "text-pink-600";
        bgClass = "bg-pink-50 border-pink-200";
        borderClass = "border-pink-500";
      } else if (currentStatus === 'RETURNED') {
        title = t("order_detail_returned");
        desc = t("order_detail_returned_desc");
        colorClass = "text-gray-600";
        bgClass = "bg-gray-50 border-gray-200";
        borderClass = "border-gray-500";
      }

      return (
        <div className="space-y-6">
          <div className={`flex flex-col items-center justify-center rounded-2xl border-2 p-8 ${bgClass}`}>
            <div className={`mb-4 flex h-16 w-16 items-center justify-center rounded-full border-4 bg-white dark:bg-slate-800 ${borderClass}`}>
              <span className={`${colorClass} font-black text-2xl`}>{symbol}</span>
            </div>
            <h3 className={`text-xl font-black ${colorClass} uppercase mb-2`}>{title}</h3>
            <p className="text-sm font-bold text-gray-500 dark:text-slate-300">{desc}</p>
          </div>
          {order.returnRequests && order.returnRequests.length > 0 && (
            renderReturnRequestTimeline(order.returnRequests[0])
          )}
        </div>
      );
    }

    const effectiveStatus = currentStatus === "DELIVERED" ? "SHIPPING" : currentStatus;
    const currentIndex = orderStatuses.findIndex(s => s.key === effectiveStatus);

    return (
      <div className="flex flex-row w-full mt-8 px-4 relative">
        {orderStatuses.map((s, idx) => {
          const isCompleted = idx < currentIndex;
          const isActive = idx <= currentIndex;

          return (
            <div key={s.key} className="flex-1 flex flex-col items-center relative group">
              {idx < orderStatuses.length - 1 && (
                <div className={`absolute top-5 left-1/2 w-full h-[3px] ${isActive ? 'bg-primary' : 'bg-gray-200'} -z-10 transition-all`}></div>
              )}
              <div className={`w-10 h-10 rounded-full flex items-center justify-center border-[3px] text-sm transition-all duration-300 ${isActive ? 'bg-primary border-primary text-white shadow-[0_0_15px_rgba(var(--color-primary),0.3)] scale-110' : 'bg-white border-gray-300 text-gray-400 font-bold dark:bg-slate-800 dark:border-slate-600'}`}>
                {isCompleted ? <CheckCircle size={20} /> : idx + 1}
              </div>
              <p className={`text-xs mt-4 font-black uppercase tracking-wider text-center transition-all ${isActive ? 'text-black translate-y-1' : 'text-gray-400'}`}>
                {s.label}
              </p>
            </div>
          );
        })}
      </div>
    );
  };

  const renderShipmentHistory = () => {
    // Hợp nhất thương hiệu hiển thị: luôn hiển thị UTE Express cho cả đơn cũ & mới
    const carrierLabel = "UTE Express";
    const rawPaymentMethod = String(
      order?.parentOrder?.payment_method || order?.payment_method || "COD",
    ).toUpperCase();
    const rawPaymentStatus = String(
      order?.parentOrder?.payment_status || order?.payment_status || "UNPAID",
    ).toUpperCase();
    const isCodOrder = rawPaymentMethod === "COD";
    const codAmount = isCodOrder
      ? (shipment?.cod_info?.cod_amount ??
        shipment?.cod_amount ??
        Number(order?.final_amount || 0))
      : 0;
    const codStatus = shipment?.cod_status || (order as any)?.cod_status || (isCodOrder ? "PENDING" : "NOT_COD");
    const deliveryAttempts = Number(shipment?.delivery_attempts ?? (order as any)?.delivery_attempts ?? 0);
    const failureReason = shipment?.failure_reason || null;
    const currentShipState = shipment?.status || order?.status;

    const rawTimeline = shipment?.timeline || shipment?.histories || [];
    const displayHistories = rawTimeline;

    const handleCopyTracking = () => {
      if (!shipment?.tracking_number) return;
      navigator.clipboard.writeText(shipment.tracking_number);
      setCopiedTracking(true);
      setTimeout(() => setCopiedTracking(false), 2000);
    };

    const getCodStatusText = () => {
      if (!isCodOrder) {
        if (rawPaymentStatus === "PAID") return "Đã thanh toán / Không thu hộ COD";
        if (rawPaymentStatus === "REFUNDED") return "Đã hoàn tiền / Không thu hộ COD";
        return "Chưa thanh toán / Không thu hộ COD";
      }
      if (shipment?.cod_info?.cod_reconciliation_label) {
        return `${shipment.cod_info.cod_reconciliation_label} (${Number(codAmount).toLocaleString(locale)}₫)`;
      }
      if (codStatus === "CONFIRMED" || codStatus === "SUBMITTED") {
        return `Đã thu hộ ${Number(codAmount).toLocaleString(locale)}₫ (Đã đối soát)`;
      }
      if (codStatus === "HELD_BY_SHIPPER" || codStatus === "COLLECTED") {
        return `Đã thu hộ ${Number(codAmount).toLocaleString(locale)}₫`;
      }
      return `Thu hộ COD: ${Number(codAmount).toLocaleString(locale)}₫ (Chưa thanh toán)`;
    };

    return (
      <div className="mt-8 border-t-2 border-gray-100 dark:border-slate-800 pt-8 space-y-6">
        <h3 className="text-xl font-black uppercase flex items-center gap-2 text-slate-900 dark:text-slate-100">
          <Truck className="text-primary" size={24} /> Thông tin vận chuyển
        </h3>

        {/* Thẻ Thông tin vận chuyển UTE Express */}
        <div className="rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs shrink-0 bg-[#F97316] text-white">
                UTE
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Đơn vị vận chuyển
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-slate-100">
                  {carrierLabel}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {shipment?.tracking_number ? (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="text-xs text-slate-500 font-semibold">Mã vận đơn:</span>
                  <span className="font-mono text-xs font-black text-primary">
                    {shipment.tracking_number}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyTracking}
                    className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-primary transition-colors cursor-pointer"
                    title="Sao chép mã vận đơn"
                  >
                    {copiedTracking ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  </button>
                </div>
              ) : (
                <span className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold">
                  Chưa có mã vận đơn (Chờ bàn giao)
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-200 dark:border-slate-700 text-xs">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Truck size={15} className="text-[#F97316] shrink-0" />
              <span className="text-slate-500">Trạng thái vận chuyển:</span>
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {shipment?.state_meta?.label || getShipmentStatusLabel(currentShipState, language)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Wallet size={15} className="text-primary shrink-0" />
              <span className="text-slate-500">Trạng thái COD:</span>
              <span className="font-bold text-slate-900 dark:text-slate-100">{getCodStatusText()}</span>
            </div>
            {shipment?.estimated_delivery_date && (
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Calendar size={15} className="text-emerald-600 shrink-0" />
                <span className="text-slate-500">Dự kiến giao:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {new Date(shipment.estimated_delivery_date).toLocaleDateString(locale)}
                </span>
              </div>
            )}
            {deliveryAttempts > 0 && (
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Clock size={15} className="text-slate-500 shrink-0" />
                <span className="text-slate-500">Số lần giao hàng:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">{deliveryAttempts} lần</span>
              </div>
            )}
          </div>

          {/* Thông báo giao hàng thất bại / chuyển hoàn nếu có */}
          {(currentShipState === "DELIVERY_FAILED" || currentShipState === "FAILED" || failureReason) && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
              <div className="font-bold">Giao hàng chưa thành công</div>
              {failureReason && <div>Lý do: {failureReason}</div>}
            </div>
          )}

          {["RETURNING", "RETURNED", "RETURN_PENDING"].includes(currentShipState || "") && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold">
              {currentShipState === "RETURNED"
                ? "Kiện hàng đã được hoàn trả về nhà bán hàng."
                : "Kiện hàng đang trong quá trình chuyển hoàn về nhà bán hàng."}
            </div>
          )}
        </div>

        {/* Timeline hành trình theo chiều dọc (mới nhất lên trên) */}
        {displayHistories.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 text-center">
            Đơn hàng đang được xử lý, hành trình vận chuyển sẽ hiển thị ngay khi đơn vị vận chuyển tiếp nhận.
          </div>
        ) : (
          <div className="relative pl-6">
            <div className="absolute left-[11px] top-4 bottom-4 w-[2px] bg-gray-200 dark:bg-slate-700"></div>
            <div className="space-y-6">
              {displayHistories.map((h: any, idx: number) => (
                <div key={h.id || idx} className="relative flex gap-4">
                  <div
                    className={`absolute -left-6 top-1 w-6 h-6 rounded-full border-4 border-white dark:border-slate-900 ${
                      idx === 0 ? 'bg-primary shadow-[0_0_10px_rgba(var(--color-primary),0.5)]' : 'bg-gray-300 dark:bg-slate-600'
                    }`}
                  ></div>
                  <div className="flex-1">
                    <p className={`font-bold ${idx === 0 ? 'text-black dark:text-slate-100' : 'text-gray-500 dark:text-slate-400'}`}>
                      {h.title || getShipmentStatusLabel(h.status, language)}
                    </p>
                    {h.location && (
                      <p className="mt-1 flex items-center gap-1 text-sm font-medium text-gray-600 dark:text-slate-300">
                        <MapPin size={14} /> {h.location}
                      </p>
                    )}
                    {h.note && h.note !== h.title && (
                      <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">{h.note}</p>
                    )}
                    {h.proof_image_url && (
                      <img
                        src={h.proof_image_url}
                        alt={t("order_detail_cover_proof")}
                        className="mt-3 h-auto max-w-[200px] rounded-lg border border-gray-200 object-cover dark:border-slate-700"
                      />
                    )}
                    {h.created_at && (
                      <p className="text-xs font-bold text-gray-400 mt-2">
                        {new Date(h.created_at).toLocaleString(locale)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  if (isLoading || isShipmentLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F4F0] dark:bg-slate-950">
        <Loader2 className="animate-spin text-primary" size={48} />
      </div>
    );
  }

  if (isError || !order) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F4F0] px-6 pt-24 pb-32 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <h1 className="text-3xl font-black uppercase mb-4">
          {t("order_detail_not_found")}
        </h1>
        <Link
          to="/orders"
          className="text-primary hover:underline font-bold uppercase text-sm"
        >
          {t("order_detail_back_list")}
        </Link>
      </div>
    );
  }

  const canReturn = (() => {
    if (displayStatus === 'DELIVERED') return true;
    if (displayStatus === 'COMPLETED') {
      const completedDate = new Date(order.updated_at);
      const daysSinceCompleted = (new Date().getTime() - completedDate.getTime()) / (1000 * 3600 * 24);
      return daysSinceCompleted <= 15;
    }
    return false;
  })();

  return (
    <div className="min-h-screen bg-[#F4F4F0] px-4 sm:px-6 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="max-w-4xl mx-auto">
        <div className="overflow-hidden rounded-2xl border-2 border-black bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
          {/* Header */}
          <div className="flex flex-col items-start justify-between gap-4 border-b-2 border-black/5 bg-gray-50 p-5 sm:p-6 dark:border-slate-700 dark:bg-slate-800 md:flex-row md:items-center">
            <div>
              <h1 className="text-xl sm:text-2xl font-serif font-black tracking-tight uppercase mb-3 flex items-center gap-2.5">
                <Package className="text-primary" size={24} /> {t("order_detail_title")}
              </h1>
              <div className="flex items-center gap-4 sm:gap-5 flex-wrap">
                <div className="flex items-center gap-2 border-r-2 border-gray-200 pr-4 sm:pr-5">
                  <Store size={20} className="text-primary" />
                  <div className="flex flex-col">
                    <span className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5 mb-0.5">
                      Shop
                    </span>
                    <span className="font-black text-xs sm:text-sm uppercase text-black dark:text-slate-100">
                      {order.shop?.shop_name || order.shop?.name || "MeeMart Mall"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col hidden md:flex">
                  <span className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5 mb-0.5">
                    <Hash size={12} /> {t("order_detail_code")}
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-black text-black dark:text-slate-100">
                    {order.shop_order_code || order.order_code}
                  </span>
                </div>
                <div className="w-[2px] h-7 bg-gray-200 hidden md:block"></div>
                <div className="flex flex-col">
                  <span className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5 mb-0.5">
                    <Calendar size={12} /> {t("order_detail_date")}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-black dark:text-slate-100">
                    {new Date(order.created_at).toLocaleString(locale)}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <div className={`inline-flex items-center whitespace-nowrap px-3.5 py-2 rounded-lg border font-bold text-xs uppercase tracking-wide ${getStatusColor(displayStatus as OrderStatus)}`}>
                {getOrderStatusLabel(displayStatus as OrderStatus, language)}
              </div>

              {displayStatus === 'DELIVERED' && (
                <button
                  onClick={handleConfirmReceipt}
                  disabled={isConfirming}
                  className="inline-flex items-center justify-center whitespace-nowrap px-4 py-2 bg-[#ee4d2d] hover:bg-[#d9461c] text-white font-bold text-xs uppercase tracking-wide rounded-lg transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {isConfirming ? t("orders_processing") : t("orders_received")}
                </button>
              )}

              {canReturn && (
                order.returnRequests && order.returnRequests.length > 0 ? (
                  <div className="flex flex-col items-start sm:items-end gap-1">
                    <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-red-600 dark:border-red-900 dark:bg-red-950/30">
                      {order.returnRequests[0].status === "PENDING"
                        ? t("order_detail_return_sent")
                        : order.returnRequests[0].status === "APPROVED_BY_SHOP"
                          ? t("order_detail_return_approved_waiting")
                          : order.returnRequests[0].status === "REJECTED"
                            ? t("order_detail_return_rejected_waiting")
                            : order.returnRequests[0].status === "RESOLVED_BY_ADMIN"
                              ? t("order_detail_return_admin_resolved")
                              : t("order_detail_return_complete")}
                    </span>
                    {order.returnRequests[0].status === "REJECTED" && (
                      <span className="text-xs font-bold text-red-600 max-w-[260px] text-right leading-tight block">
                        {t("order_detail_return_reject")} {order.returnRequests[0].resolve_note || t("order_detail_unknown_reason")}
                      </span>
                    )}
                    {order.returnRequests[0].status === "RESOLVED_BY_ADMIN" && (
                      <span className="text-xs font-bold text-gray-500 max-w-[260px] text-right leading-tight block">
                        {t("order_detail_return_admin_conclusion")} {order.returnRequests[0].resolve_note || t("order_detail_dispute_closed")}
                      </span>
                    )}
                  </div>
                ) : (
                  <button
                    onClick={() => setReturnModalOpen(true)}
                    className="inline-flex items-center justify-center whitespace-nowrap px-4 py-2 bg-white text-red-600 border border-red-200 rounded-lg font-bold text-xs uppercase tracking-wide hover:bg-red-50 hover:border-red-300 transition-all cursor-pointer"
                  >
                    {t("orders_return_refund")}
                  </button>
                )
              )}

              {displayStatus === 'COMPLETED' && (
                <>
                  {(() => {
                    const targetItem = order.items?.find((item: any) => {
                      const pid = item.variant?.product_id || item.variant?.product?.id || item.product?.id;
                      return !order.reviews?.some((r: any) => Number(r.product_id) === Number(pid));
                    }) || order.items?.[0];
                    if (!targetItem) return null;
                    const pid = targetItem.variant?.product_id || targetItem.variant?.product?.id || targetItem.product?.id;
                    const existingReview = order.reviews?.find((r: any) => Number(r.product_id) === Number(pid));
                    return (
                      <button
                        onClick={() => handleOpenReviewModal(targetItem, existingReview)}
                        className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-300 font-bold text-xs uppercase tracking-wide rounded-lg transition-all cursor-pointer"
                      >
                        <Star size={14} className="fill-amber-400 text-amber-500" />
                        {existingReview ? t("order_detail_review_again") : t("order_detail_review")}
                      </button>
                    );
                  })()}
                  <button
                    onClick={() => handleRepurchase(order.items || [])}
                    disabled={addToCartMutation.isPending}
                    className="inline-flex items-center justify-center whitespace-nowrap px-4 py-2 bg-[#ee4d2d] hover:bg-[#d9461c] text-white font-bold text-xs uppercase tracking-wide rounded-lg transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {t("orders_repurchase")}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="border-b-2 border-black/5 p-5 sm:p-6 dark:border-slate-700">
            {renderTimeline(displayStatus || '')}
            {renderShipmentHistory()}
          </div>

          <div className="grid grid-cols-1 gap-5 border-b-2 border-black/5 bg-gray-50/30 p-5 sm:p-6 dark:border-slate-700 dark:bg-slate-800/50 md:grid-cols-2">
            <div className="space-y-4">
              <h3 className="text-base font-black uppercase tracking-tight flex items-center gap-2 border-b-2 border-black/10 pb-2.5">
                <MapPin className="text-primary" size={18} /> {t("order_detail_shipping_info")}
              </h3>
              <div className="rounded-xl border-2 border-black/5 bg-white p-4 sm:p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <p className="text-sm font-medium leading-relaxed text-gray-600 dark:text-slate-300">
                  {(() => {
                    const rawAddr = order.parentOrder?.shipping_address || order.shipping_address;
                    if (!rawAddr) return t("order_detail_no_shipping_info");
                    const cleaned = String(rawAddr)
                      .split(",")
                      .map((p) => p.trim())
                      .filter((p) => p && p.toLowerCase() !== "unknown");
                    const uniqueParts: string[] = [];
                    for (const part of cleaned) {
                      if (!uniqueParts.includes(part)) uniqueParts.push(part);
                    }
                    return uniqueParts.length > 0 ? uniqueParts.join(", ") : t("order_detail_no_shipping_info");
                  })()}
                </p>
                {order.parentOrder?.note && (
                  <div className="mt-4 pt-4 border-t border-dashed border-gray-200">
                    <p className="text-xs font-black uppercase tracking-widest text-gray-400 mb-1">
                      {t("order_detail_note")}
                    </p>
                    <p className="text-sm font-medium italic text-gray-600 dark:text-slate-300">
                      {order.parentOrder.note}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-base font-black uppercase tracking-tight flex items-center gap-2 border-b-2 border-black/10 pb-2.5">
                <CreditCard className="text-primary" size={18} /> {t("order_detail_payment")}
              </h3>
              <div className="space-y-3 rounded-xl border-2 border-black/5 bg-white p-4 sm:p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <div className="flex justify-between items-center pb-4 border-b border-dashed border-gray-200">
                  <span className="text-xs font-black uppercase text-gray-500">
                    {t("order_detail_payment_method")}
                  </span>
                  <span className="text-sm font-black uppercase">
                    {(() => {
                      const method = String(
                        order.parentOrder?.payment_method || order.payment_method || "COD",
                      ).toUpperCase();
                      if (method === "VNPAY") return "VNPay";
                      if (method === "SEPAY") return "SePay";
                      return "COD";
                    })()}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-black uppercase text-gray-500">
                    {t("order_detail_payment_status")}
                  </span>
                  {(() => {
                    const method = String(
                      order.parentOrder?.payment_method || order.payment_method || "COD",
                    ).toUpperCase();
                    const pStatus = String(
                      order.parentOrder?.payment_status || order.payment_status || "UNPAID",
                    ).toUpperCase();
                    const codSt = String((order as any).cod_status || "NOT_COD").toUpperCase();
                    const isCod = method === "COD";
                    const isPaid = isCod
                      ? pStatus === "PAID" ||
                        ["HELD_BY_SHIPPER", "COLLECTED", "SUBMITTED", "CONFIRMED"].includes(codSt) ||
                        ["DELIVERED", "COMPLETED"].includes(order.status)
                      : pStatus === "PAID";

                    if (pStatus === "REFUNDED") {
                      return (
                        <span className="px-3 py-1 rounded-md text-xs font-black uppercase tracking-widest bg-slate-100 text-slate-700">
                          Đã hoàn tiền
                        </span>
                      );
                    }

                    return (
                      <span
                        className={`px-3 py-1 rounded-md text-xs font-black uppercase tracking-widest ${
                          isPaid
                            ? "bg-green-100 text-green-700"
                            : "bg-orange-100 text-orange-700"
                        }`}
                      >
                        {isPaid
                          ? t("order_detail_paid")
                          : t("order_detail_unpaid")}
                      </span>
                    );
                  })()}
                </div>
                {["VNPAY", "SEPAY"].includes(
                  order.parentOrder?.payment_method || order.payment_method || ""
                ) &&
                  (order.parentOrder?.payment_status ||
                    order.payment_status) === "UNPAID" &&
                  order.status !== "CANCELLED" &&
                  (new Date().getTime() -
                    new Date(order.created_at).getTime()) /
                    (1000 * 60 * 60) <=
                    24 && (
                    <PaymentCountdownButton
                      createdAt={order.created_at}
                      onRetryPayment={() =>
                        handleRetryPayment(
                          order.parentOrder?.id || order.parent_order_id || 0,
                        )
                      }
                      className="w-full mt-2 py-3 bg-primary text-white font-black text-xs uppercase tracking-widest rounded-xl hover:bg-black transition-colors"
                    />
                  )}
              </div>
            </div>
          </div>

          <div className="p-8">
            <h3 className="text-lg font-black uppercase tracking-tighter flex items-center gap-2 mb-6">
              <Package className="text-primary" /> {t("order_detail_products")}
            </h3>

            <div className="space-y-4">
              {order.items?.map((item, idx) => {
                const product = item.variant?.product || item.product;
                const rawImageUrl =
                  item.product_image_url ||
                  product?.images?.find((img: any) => img.is_primary)
                    ?.image_url ||
                  product?.images?.[0]?.image_url ||
                  "/placeholder.jpg";
                const imageUrl =
                  rawImageUrl.startsWith("http") ||
                  rawImageUrl.startsWith("data:")
                    ? rawImageUrl
                    : `${import.meta.env.VITE_API_BASE_URL || "http://localhost:8088"}${rawImageUrl}`;
                const navigateProductId =
                  product?.slug ||
                  product?.id ||
                  item.variant?.product_id;
                const color = item.color || item.variant_color;
                const size = item.size || item.variant_size;

                return (
                  <div
                    key={idx}
                    className="flex items-center gap-6 rounded-2xl border-2 border-black/5 bg-gray-50 p-4 transition-colors hover:border-black/20 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <div
                      onClick={() =>
                        navigateProductId &&
                        navigate(`/products/${navigateProductId}`)
                      }
                      className="h-24 w-20 flex-shrink-0 cursor-pointer overflow-hidden rounded-xl border border-black/10 bg-white transition-colors hover:border-primary dark:border-slate-700 dark:bg-slate-900"
                    >
                      <img
                        src={imageUrl}
                        alt={item.product_name || product?.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-grow">
                      <p
                        onClick={() =>
                          navigateProductId &&
                          navigate(`/products/${navigateProductId}`)
                        }
                        className="text-sm font-black uppercase cursor-pointer hover:text-primary transition-colors"
                      >
                        {item.product_name || product?.name}
                      </p>
                      <p className="text-xs font-bold text-gray-400 mt-1">
                        {color || size
                          ? `${t("order_detail_variant_label")} ${size || ""} ${color ? `/ ${color}` : ""}`
                          : t("order_detail_default_variant")}
                      </p>
                      <div className="flex justify-between items-center mt-3">
                        <div className="flex items-center gap-3">
                          <p className="text-sm font-black text-primary">
                            {Number(item.unit_price).toLocaleString()}₫
                          </p>
                          <p className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs font-black text-gray-500 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                            x{item.quantity}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer Summary */}
          <div className="bg-black text-white p-8 sm:p-10 flex flex-col sm:flex-row justify-between items-center gap-8 shadow-[inset_0_10px_20px_rgba(0,0,0,0.2)]">
            <div className="flex items-center gap-3 w-full sm:w-auto border-b border-white/20 sm:border-none pb-6 sm:pb-0 justify-center sm:justify-start">
              <DollarSign size={32} className="text-primary" />
              <div className="text-left">
                <p className="text-xs font-black text-gray-400 uppercase tracking-widest mb-1">
                  {t("order_detail_thanks")}
                </p>
                <p className="text-sm font-bold">{t("order_detail_hope_enjoy")}</p>
              </div>
            </div>

            <div className="w-full sm:w-80 space-y-4">
              <div className="flex justify-between text-sm font-bold text-gray-400">
                <span>{t("order_detail_subtotal")}</span>
                <span className="text-white">
                  {Number(order.subtotal || 0).toLocaleString()}₫
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-gray-400">
                <span>{t("order_detail_shipping_fee")}</span>
                <span className="text-white">
                  {Number(order.shipping_fee).toLocaleString()}₫
                </span>
              </div>
              {Number(order.discount_amount) > 0 && (
                <div className="flex justify-between text-sm font-bold text-gray-400">
                  <span>{t("order_detail_discount")}</span>
                  <span className="text-red-400">
                    -{Number(order.discount_amount).toLocaleString()}₫
                  </span>
                </div>
              )}
              {Number(order.points_used) > 0 && (
                <div className="flex justify-between text-sm font-bold text-gray-400">
                  <span>{t("order_detail_points_used")}</span>
                  <span className="text-red-400">
                    -
                    {(
                      Number(order.points_used) *
                      (systemSettings?.redeemRate || 100)
                    ).toLocaleString()}
                    ₫ ({order.points_used} {t("order_detail_points_unit")})
                  </span>
                </div>
              )}
              <div className="flex justify-between items-end pt-4 border-t border-white/20">
                <span className="text-sm font-black uppercase tracking-widest">
                  {t("order_detail_total")}
                </span>
                <span className="text-4xl font-black text-primary tracking-tighter">
                  {Number(
                    order.final_amount || order.total_amount || 0,
                  ).toLocaleString()}
                  ₫
                </span>
              </div>
              {Number(order.points_earned) > 0 && (
                <div className="flex justify-between text-xs font-bold text-gray-400 mt-2">
                  <span>{t("order_detail_points_earned")}</span>
                  <span className="text-green-400">
                    +{order.points_earned} {t("order_detail_points_unit")}
                  </span>
                </div>
              )}
            </div>
          </div>
          {/* Action Buttons */}
          {order.status === "DELIVERED" && order.returnRequests && order.returnRequests.length > 0 ? (
            <div className="flex justify-end gap-3 border-t-2 border-black/5 bg-white p-8 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex flex-col items-end gap-2">
                <span className="rounded-xl border border-red-100 bg-red-50 px-5 py-3 text-xs font-black uppercase tracking-widest text-red-500 dark:border-red-900 dark:bg-red-950/30">
                  {order.returnRequests[0].status === "PENDING"
                    ? t("order_detail_return_sent")
                    : order.returnRequests[0].status === "APPROVED_BY_SHOP"
                      ? t("order_detail_return_approved_waiting")
                      : order.returnRequests[0].status === "REJECTED"
                        ? t("order_detail_return_rejected_waiting")
                        : order.returnRequests[0].status === "RESOLVED_BY_ADMIN"
                          ? t("order_detail_return_admin_resolved")
                          : t("order_detail_return_complete")}
                </span>
                {order.returnRequests[0].status === "REJECTED" && (
                  <span className="max-w-[400px] text-right text-xs font-bold text-red-500">
                    {t("order_detail_return_reason")} {order.returnRequests[0].resolve_note || t("order_detail_unknown_reason")}
                  </span>
                )}
                {order.returnRequests[0].status === "RESOLVED_BY_ADMIN" && (
                  <span className="max-w-[400px] text-right text-xs font-bold text-gray-500">
                    {t("order_detail_return_admin_conclusion")} {order.returnRequests[0].resolve_note || t("order_detail_dispute_closed")}
                  </span>
                )}
              </div>
            </div>
          ) : (order.status === "CANCELLED" || order.status === "CANCEL_REQUESTED") ? (
            <div className="flex justify-end border-t-2 border-black/5 bg-white p-8 dark:border-slate-700 dark:bg-slate-900">
              <button
                onClick={() => handleRepurchase(order.items || [])}
                disabled={addToCartMutation.isPending}
                className="flex items-center gap-2 px-8 py-4 bg-primary text-white border-2 border-primary rounded-xl font-black text-sm uppercase tracking-widest hover:bg-black hover:border-black transition-all shadow-[4px_4px_0px_0px_rgba(0,0,0,0.2)] hover:shadow-none hover:translate-x-1 hover:translate-y-1 active:translate-y-1 disabled:opacity-50"
              >
                {t("orders_repurchase")}
              </button>
            </div>
          ) : null}

        </div>
      </div>

      <ReturnOrderModal
        isOpen={returnModalOpen}
        onClose={() => setReturnModalOpen(false)}
        order={order}
      />

      {/* Review Modal */}
      {reviewModalOpen && selectedProductToReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-sm">
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in rounded-2xl border-2 border-black bg-white p-5 sm:p-6 duration-200 dark:border-slate-700 dark:bg-slate-900">
            <button
              onClick={() => setReviewModalOpen(false)}
              className="absolute top-4 right-4 text-gray-400 transition-all hover:rotate-90 hover:text-black dark:hover:text-white cursor-pointer"
            >
              <X size={22} />
            </button>
            <h2 className="text-xl font-black uppercase tracking-tight mb-1">
              {t("order_detail_review_title")}
            </h2>
            <p className="text-xs sm:text-sm text-gray-500 mb-4 font-medium">
              {t("order_detail_review_desc")}
            </p>

            <div className="mb-4 flex items-center gap-3.5 rounded-xl border border-black/10 bg-gray-50 p-3 dark:border-slate-700 dark:bg-slate-800">
              {(() => {
                const product =
                  selectedProductToReview.variant?.product ||
                  selectedProductToReview.product;
                const rawImg =
                  selectedProductToReview.product_image_url ||
                  product?.images?.find((img: any) => img.is_primary)
                    ?.image_url ||
                  product?.images?.[0]?.image_url ||
                  "/placeholder.jpg";
                const finalImgUrl =
                  rawImg.startsWith("http") || rawImg.startsWith("data:")
                    ? rawImg
                    : `${import.meta.env.VITE_API_BASE_URL || "http://localhost:8088"}${rawImg}`;
                const color =
                  selectedProductToReview.color ||
                  selectedProductToReview.variant_color;
                const size =
                  selectedProductToReview.size ||
                  selectedProductToReview.variant_size;
                return (
                  <>
                    <img
                      src={finalImgUrl}
                      alt="Product"
                      className="h-16 w-16 rounded-xl border border-black/10 bg-white object-cover dark:border-slate-700 dark:bg-slate-900"
                    />
                    <div>
                      <p className="font-black text-sm uppercase leading-tight line-clamp-2 mb-1">
                        {selectedProductToReview.product_name || product?.name}
                      </p>
                      <p className="text-xs text-gray-500 font-bold">
                        {color || size
                          ? `${t("order_detail_variant_label")} ${size || ""} ${color ? `/ ${color}` : ""}`
                          : t("order_detail_default_variant")}
                      </p>
                    </div>
                  </>
                );
              })()}
            </div>

            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div>
                <label className="block text-xs font-black uppercase tracking-widest text-gray-500 mb-2 text-center">
                  {t("order_detail_review_quality")}
                </label>
                <div className="flex justify-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      className="focus:outline-none transform hover:scale-110 transition-transform"
                    >
                      <Star
                        size={32}
                        className={`${star <= rating ? "fill-yellow-400 text-yellow-400" : "text-gray-300"}`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-widest text-gray-500 mb-2">
                  {t("order_detail_review_details")}
                </label>
                <div className="flex flex-wrap gap-2 mb-3">
                  {reviewSuggestions.map((suggestion, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSuggestionClick(suggestion)}
                      className="rounded-full border border-gray-200 bg-gray-100 px-3 py-1.5 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-200 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      + {suggestion}
                    </button>
                  ))}
                </div>
                <textarea
                  className="h-24 w-full resize-none rounded-xl border-2 border-black/20 p-3 text-sm font-medium outline-none transition-all focus:border-black dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:border-slate-400"
                  placeholder={t("order_detail_review_placeholder")}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  required
                ></textarea>
              </div>

              {/* Upload Hình ảnh / Video đánh giá */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-500">
                    Hình ảnh / Video thực tế (Tối đa 5)
                  </label>
                  <span className="text-xs font-semibold text-gray-400">
                    {existingMediaUrls.length + reviewMediaFiles.length}/5
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {existingMediaUrls.map((url, idx) => {
                    const isVideo = /\.(mp4|mov|webm)(\?|$)/i.test(url);
                    return (
                      <div key={`existing-${idx}`} className="relative h-16 w-16 rounded-xl overflow-hidden border border-gray-200 bg-gray-100">
                        {isVideo ? (
                          <video src={url} className="h-full w-full object-cover" />
                        ) : (
                          <img src={url} alt="Review media" className="h-full w-full object-cover" />
                        )}
                        <button
                          type="button"
                          onClick={() => setExistingMediaUrls((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center text-xs"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}

                  {reviewMediaFiles.map((file, idx) => {
                    const previewUrl = URL.createObjectURL(file);
                    const isVideo = file.type.startsWith("video/");
                    return (
                      <div key={`new-${idx}`} className="relative h-16 w-16 rounded-xl overflow-hidden border border-gray-200 bg-gray-100">
                        {isVideo ? (
                          <video src={previewUrl} className="h-full w-full object-cover" />
                        ) : (
                          <img src={previewUrl} alt={file.name} className="h-full w-full object-cover" />
                        )}
                        <button
                          type="button"
                          onClick={() => setReviewMediaFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center text-xs"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}

                  {existingMediaUrls.length + reviewMediaFiles.length < 5 && (
                    <label className="h-16 px-3 rounded-xl border-2 border-dashed border-gray-300 hover:border-[#ee4d2d] text-gray-500 hover:text-[#ee4d2d] flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-xs font-bold">
                      <Camera size={16} />
                      <Video size={16} />
                      <span>Thêm ảnh / video</span>
                      <input
                        type="file"
                        accept="image/*,video/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const selected = Array.from(e.target.files || []);
                          const remaining = 5 - (existingMediaUrls.length + reviewMediaFiles.length);
                          if (selected.length > 0 && remaining > 0) {
                            setReviewMediaFiles((prev) => [...prev, ...selected.slice(0, remaining)]);
                          }
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  isUploadingReviewMedia ||
                  createReviewMutation.isPending ||
                  updateReviewMutation.isPending
                }
                className="w-full py-4 bg-primary text-white border-2 border-black rounded-xl font-black uppercase tracking-widest hover:bg-black transition-colors active:translate-y-1 shadow-subtle hover:shadow-none disabled:opacity-50"
              >
                {isUploadingReviewMedia
                  ? "ĐANG TẢI ẢNH / VIDEO..."
                  : createReviewMutation.isPending ||
                      updateReviewMutation.isPending
                    ? t("order_detail_sending")
                    : isUpdatingReview
                      ? t("order_detail_update_review")
                      : t("order_detail_submit_review")}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderDetailPage;
