import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import shipperApi, { ShopOrder } from "../api/shipperApi";
import StatusBadge from "../components/StatusBadge";

interface OverviewPartnerStats {
  total_orders?: number;
  pending_count?: number;
  in_transit_count?: number;
  delivering_count?: number;
  delivered_count?: number;
  failed_count?: number;
  returning_count?: number;
  returned_count?: number;
  success_rate?: number;
}

const formatCurrency = (amount?: number) => {
  if (!amount) return "0 đ";
  return `${Math.round(amount).toLocaleString("vi-VN")} đ`;
};

const formatDateTime = (value?: string) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

const formatShortDate = (date: Date) =>
  date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  });

const getOrderStatus = (order: ShopOrder) =>
  String(order.shipment?.status || order.status || "").toUpperCase();

const getTrackingCode = (order: ShopOrder) =>
  order.shipment?.tracking_number || order.shipment?.trackingNumber || order.shop_order_code;

const getCustomerName = (order: ShopOrder) => {
  const addr = order.parentOrder?.shipping_address;
  return addr?.recipient_name || addr?.full_name || addr?.name || "Khách hàng";
};

const getShippingFee = (order: ShopOrder) =>
  Number(order.shipment?.shipping_fee ?? order.shipment?.shippingFee ?? order.shipping_fee ?? 0);

const getCodAmount = (order: ShopOrder) => {
  if (order.parentOrder?.payment_method === "COD") {
    return Number(order.final_amount || 0);
  }
  return Number(order.cod_amount_collected || 0);
};

const IN_PROGRESS_STATUSES = new Set([
  "WAITING_FOR_PACKING",
  "AWAITING_PICKUP",
  "ASSIGNED",
  "PICKING_UP",
  "ACCEPTED",
  "PICKUP_FAILED",
  "PICKED_UP",
  "IN_TRANSIT",
  "DELIVERING",
  "OUT_FOR_DELIVERY",
  "REDELIVERY_REQUESTED",
  "RETURNING",
]);

const SUCCESS_STATUSES = new Set(["DELIVERED"]);

const ISSUE_STATUSES = new Set([
  "DELIVERY_FAILED",
  "FAILED",
  "RETURNED",
  "CANCELLED",
  "LOST",
  "DAMAGED",
  "EXCEPTION",
]);

interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

const DonutChart: React.FC<{
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
}> = ({ segments, centerValue, centerLabel }) => {
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  const size = 164;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  let accumulated = 0;

  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth={strokeWidth}
        />
        {total > 0 &&
          segments.map((seg) => {
            if (seg.value <= 0) return null;
            const dashLength = (seg.value / total) * circumference;
            const dashOffset = -accumulated;
            accumulated += dashLength;
            return (
              <circle
                key={seg.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dashLength} ${circumference - dashLength}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            );
          })}
      </svg>
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          pointerEvents: "none",
        }}
      >
        <strong style={{ fontSize: 24, lineHeight: 1.1, color: "#0f172a" }}>
          {centerValue}
        </strong>
        <span style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{centerLabel}</span>
      </div>
    </div>
  );
};

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [partnerStats, setPartnerStats] = useState<OverviewPartnerStats | null>(null);
  const [recentOrders, setRecentOrders] = useState<ShopOrder[]>([]);
  const [allOrders, setAllOrders] = useState<ShipmentOrderList>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [chartMode, setChartMode] = useState<"chart" | "table">("chart");

  type ShipmentOrderList = ShopOrder[];

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [overviewData, orderResponse] = await Promise.all([
        shipperApi.getOverview(),
        shipperApi.getOrders({ limit: 200 }),
      ]);
      setPartnerStats((overviewData?.partners?.[0] as OverviewPartnerStats) || null);
      const ordersList = orderResponse?.orders || [];
      setAllOrders(ordersList);
      setRecentOrders(ordersList.slice(0, 6));
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Không thể tải dữ liệu tổng quan.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const stats = {
    total_orders: Number(partnerStats?.total_orders ?? allOrders.length ?? 0),
    pending_count: Number(partnerStats?.pending_count ?? 0),
    in_transit_count: Number(partnerStats?.in_transit_count ?? 0),
    delivering_count: Number(partnerStats?.delivering_count ?? 0),
    delivered_count: Number(partnerStats?.delivered_count ?? 0),
    failed_count: Number(partnerStats?.failed_count ?? 0),
    returning_count: Number(partnerStats?.returning_count ?? 0),
    returned_count: Number(partnerStats?.returned_count ?? 0),
    success_rate: Number(partnerStats?.success_rate ?? 0),
  };

  const metricCards = [
    {
      label: "Tổng vận đơn",
      value: stats.total_orders,
      tone: "blue",
      path: "/orders",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <path d="M3.3 7 12 12l8.7-5" />
          <path d="M12 22V12" />
        </svg>
      ),
    },
    {
      label: "Chờ lấy hàng",
      value: stats.pending_count,
      tone: "amber",
      path: "/orders?status=AWAITING_PICKUP",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      ),
    },
    {
      label: "Đang vận chuyển",
      value: stats.in_transit_count,
      tone: "blue",
      path: "/orders?status=IN_TRANSIT",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M1 3h15v13H1z" />
          <path d="M16 8h4l3 3v5h-7V8z" />
          <circle cx="5.5" cy="18.5" r="2.5" />
          <circle cx="18.5" cy="18.5" r="2.5" />
        </svg>
      ),
    },
    {
      label: "Đang giao",
      value: stats.delivering_count,
      tone: "indigo",
      path: "/orders?status=DELIVERING",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect x="2" y="6" width="13" height="11" rx="1.5" />
          <path d="M15 10h4l3 3v4h-7v-7Z" />
          <circle cx="7" cy="18.5" r="1.5" />
          <circle cx="18.5" cy="18.5" r="1.5" />
        </svg>
      ),
    },
    {
      label: "Giao thành công",
      value: stats.delivered_count,
      tone: "green",
      path: "/orders?status=DELIVERED",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 12.2 2.4 2.4 4.8-5.1" />
        </svg>
      ),
    },
    {
      label: "Giao thất bại",
      value: stats.failed_count,
      tone: "red",
      path: "/orders?status=DELIVERY_FAILED",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="9" />
          <path d="m9.5 9.5 5 5" />
          <path d="m14.5 9.5-5 5" />
        </svg>
      ),
    },
    {
      label: "Đang chuyển hoàn",
      value: stats.returning_count,
      tone: "amber",
      path: "/orders?status=RETURNING",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M3 7v6h6" />
          <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
        </svg>
      ),
    },
    {
      label: "Đã hoàn hàng",
      value: stats.returned_count,
      tone: "blue",
      path: "/orders?status=RETURNED",
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
        </svg>
      ),
    },
  ];

  const timelineRows = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const bucketMap = new Map<
      string,
      {
        key: string;
        label: string;
        inProgress: number;
        delivered: number;
        issue: number;
        total: number;
      }
    >();

    for (let i = rangeDays - 1; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
      bucketMap.set(key, {
        key,
        label: formatShortDate(d),
        inProgress: 0,
        delivered: 0,
        issue: 0,
        total: 0,
      });
    }

    for (const order of allOrders) {
      const rawDate = order.updated_at || order.created_at;
      if (!rawDate) continue;
      const d = new Date(rawDate);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
      const bucket = bucketMap.get(key);
      if (!bucket) continue;

      const status = getOrderStatus(order);
      if (SUCCESS_STATUSES.has(status)) {
        bucket.delivered += 1;
      } else if (ISSUE_STATUSES.has(status)) {
        bucket.issue += 1;
      } else if (IN_PROGRESS_STATUSES.has(status)) {
        bucket.inProgress += 1;
      } else {
        bucket.inProgress += 1;
      }
      bucket.total += 1;
    }

    return Array.from(bucketMap.values());
  }, [allOrders, rangeDays]);

  const maxDayTotal = useMemo(
    () => Math.max(1, ...timelineRows.map((row) => row.total)),
    [timelineRows]
  );

  const inProgressTotal =
    stats.pending_count +
    stats.in_transit_count +
    stats.delivering_count +
    stats.returning_count;

  const inProgressSegments: DonutSegment[] = [
    { label: "Chờ lấy hàng", value: stats.pending_count, color: "#d97706" },
    { label: "Đang vận chuyển", value: stats.in_transit_count, color: "#475569" },
    { label: "Đang giao", value: stats.delivering_count, color: "#1d4ed8" },
    { label: "Đang chuyển hoàn", value: stats.returning_count, color: "#f97316" },
  ];

  const completedTotal =
    stats.delivered_count + stats.failed_count + stats.returned_count;

  const completedSegments: DonutSegment[] = [
    { label: "Giao thành công", value: stats.delivered_count, color: "#16a34a" },
    { label: "Giao thất bại", value: stats.failed_count, color: "#dc2626" },
    { label: "Đã hoàn hàng", value: stats.returned_count, color: "#64748b" },
  ];

  const successRateDisplay = `${stats.success_rate.toFixed(1)}%`;

  return (
    <div className="home-dashboard">
      <section className="home-dashboard__header">
        <div />
        <div style={{ display: "flex", gap: 10 }}>
          <button
            type="button"
            className="home-dashboard__primary-link"
            onClick={() => navigate("/orders")}
          >
            Xem vận đơn
          </button>
        </div>
      </section>

      {error && (
        <div className="home-dashboard__error">
          <span>{error}</span>
          <button type="button" onClick={() => void loadData()}>
            Thử lại
          </button>
        </div>
      )}

      {/* 8 KPI cân đối: 4 thẻ hàng trên + 4 thẻ hàng dưới */}
      <section
        className="home-dashboard__metrics"
        aria-label="Thống kê vận đơn"
        style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
      >
        {metricCards.map((card) => (
          <article key={card.label} className={`home-metric home-metric--${card.tone}`}>
            <div className="home-metric__top">
              <span className="home-metric__label">{card.label}</span>
              <span className="home-metric__icon" aria-hidden="true">
                {card.icon}
              </span>
            </div>
            <strong className="home-metric__value">{loading ? "—" : card.value}</strong>
            <button
              type="button"
              className="home-metric__action"
              onClick={() => navigate(card.path)}
            >
              Xem danh sách
            </button>
          </article>
        ))}
      </section>

      {/* Biểu đồ tiến độ xử lý vận đơn theo thời gian */}
      <section className="home-dashboard__orders" style={{ padding: 20 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>
              Tiến độ xử lý vận đơn
            </h2>
            <span style={{ fontSize: 13, color: "#64748b" }}>
              Thống kê vận đơn phát sinh và cập nhật trong {rangeDays} ngày gần nhất
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div
              style={{
                display: "inline-flex",
                background: "#f1f5f9",
                borderRadius: 8,
                padding: 3,
                gap: 4,
              }}
            >
              {([7, 14, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setRangeDays(days)}
                  style={{
                    border: "none",
                    borderRadius: 6,
                    padding: "6px 12px",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                    background: rangeDays === days ? "#ffffff" : "transparent",
                    color: rangeDays === days ? "#0f172a" : "#64748b",
                    boxShadow: rangeDays === days ? "0 1px 2px rgba(15, 23, 42, 0.08)" : "none",
                  }}
                >
                  {days} ngày
                </button>
              ))}
            </div>

            <div
              style={{
                display: "inline-flex",
                background: "#f1f5f9",
                borderRadius: 8,
                padding: 3,
                gap: 4,
              }}
            >
              <button
                type="button"
                onClick={() => setChartMode("chart")}
                style={{
                  border: "none",
                  borderRadius: 6,
                  padding: "6px 12px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: chartMode === "chart" ? "#1d4ed8" : "transparent",
                  color: chartMode === "chart" ? "#ffffff" : "#64748b",
                }}
              >
                Biểu đồ
              </button>
              <button
                type="button"
                onClick={() => setChartMode("table")}
                style={{
                  border: "none",
                  borderRadius: 6,
                  padding: "6px 12px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: chartMode === "table" ? "#1d4ed8" : "transparent",
                  color: chartMode === "table" ? "#ffffff" : "#64748b",
                }}
              >
                Bảng
              </button>
            </div>
          </div>
        </div>

        {chartMode === "chart" ? (
          <div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${timelineRows.length}, minmax(0, 1fr))`,
                gap: rangeDays > 14 ? 6 : 12,
                alignItems: "end",
                minHeight: 228,
                padding: "16px 12px 16px",
                borderBottom: "1px solid #e2e8f0",
              }}
            >
              {timelineRows.map((row) => {
                const deliveredPct = (row.delivered / maxDayTotal) * 100;
                const inProgressPct = (row.inProgress / maxDayTotal) * 100;
                const issuePct = (row.issue / maxDayTotal) * 100;
                return (
                  <div
                    key={row.key}
                    title={`${row.label}: ${row.total} vận đơn (Thành công: ${row.delivered}, Đang xử lý: ${row.inProgress}, Thất bại/Hoàn: ${row.issue})`}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600, color: "#475569", minHeight: 16 }}>
                      {row.total > 0 ? row.total : ""}
                    </span>
                    <div
                      style={{
                        width: "100%",
                        maxWidth: rangeDays > 14 ? 18 : 34,
                        height: 156,
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "flex-end",
                        borderRadius: 7,
                        overflow: "hidden",
                        background: "#f8fafc",
                      }}
                    >
                      {row.issue > 0 && (
                        <div
                          style={{
                            height: `${Math.max(issuePct, 6)}%`,
                            background: "#dc2626",
                          }}
                        />
                      )}
                      {row.inProgress > 0 && (
                        <div
                          style={{
                            height: `${Math.max(inProgressPct, 6)}%`,
                            background: "#1d4ed8",
                          }}
                        />
                      )}
                      {row.delivered > 0 && (
                        <div
                          style={{
                            height: `${Math.max(deliveredPct, 6)}%`,
                            background: "#16a34a",
                          }}
                        />
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: rangeDays > 14 ? 11 : 12,
                        color: "#64748b",
                        whiteSpace: "nowrap",
                        marginTop: 6,
                        lineHeight: 1.2,
                      }}
                    >
                      {rangeDays === 30 && Number(row.label.slice(0, 2)) % 3 !== 0
                        ? ""
                        : row.label}
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: 20,
                flexWrap: "wrap",
                marginTop: 14,
                fontSize: 13,
                color: "#334155",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "#16a34a" }} />
                Giao thành công
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "#1d4ed8" }} />
                Đang xử lý
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "#dc2626" }} />
                Thất bại / Hoàn hàng
              </span>
            </div>
          </div>
        ) : (
          <div className="home-dashboard__table-scroll">
            <table className="home-dashboard__table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Tổng vận đơn</th>
                  <th>Đang xử lý</th>
                  <th>Giao thành công</th>
                  <th>Thất bại / Hoàn</th>
                  <th>Tỷ lệ thành công</th>
                </tr>
              </thead>
              <tbody>
                {timelineRows
                  .slice()
                  .reverse()
                  .filter((row) => row.total > 0)
                  .slice(0, 10)
                  .map((row) => {
                    const rate = row.total > 0 ? ((row.delivered / row.total) * 100).toFixed(1) : "0.0";
                    return (
                      <tr key={row.key}>
                        <td>{row.label}</td>
                        <td>{row.total}</td>
                        <td>{row.inProgress}</td>
                        <td>{row.delivered}</td>
                        <td>{row.issue}</td>
                        <td>{rate}%</td>
                      </tr>
                    );
                  })}
                {timelineRows.every((row) => row.total === 0) && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: "center", color: "#64748b", padding: 20 }}>
                      Chưa có vận đơn phát sinh trong khoảng thời gian đã chọn.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Hai thẻ phân tích trạng thái: Đang xử lý & Đã hoàn tất */}
      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: 16,
        }}
      >
        <div className="home-dashboard__orders" style={{ padding: 20 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 16,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
                Đang xử lý
              </h3>
              <span style={{ fontSize: 13, color: "#64748b" }}>
                Vận đơn đang trong quá trình lấy hàng và vận chuyển
              </span>
            </div>
            <strong style={{ fontSize: 14, color: "#1d4ed8" }}>{inProgressTotal} đơn</strong>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 24,
              flexWrap: "wrap",
            }}
          >
            <DonutChart
              segments={inProgressSegments}
              centerValue={String(inProgressTotal)}
              centerLabel="Đang xử lý"
            />
            <div style={{ flex: 1, minWidth: 180, display: "grid", gap: 10 }}>
              {inProgressSegments.map((seg) => {
                const pct =
                  inProgressTotal > 0 ? ((seg.value / inProgressTotal) * 100).toFixed(1) : "0.0";
                return (
                  <div
                    key={seg.label}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 13,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#334155" }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: seg.color,
                        }}
                      />
                      {seg.label}
                    </span>
                    <strong style={{ color: "#0f172a" }}>
                      {seg.value} ({pct}%)
                    </strong>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="home-dashboard__orders" style={{ padding: 20 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 16,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
                Đã hoàn tất
              </h3>
              <span style={{ fontSize: 13, color: "#64748b" }}>
                Kết quả giao hàng và xử lý hoàn tất vận đơn
              </span>
            </div>
            <strong style={{ fontSize: 14, color: "#16a34a" }}>{completedTotal} đơn</strong>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 24,
              flexWrap: "wrap",
            }}
          >
            <DonutChart
              segments={completedSegments}
              centerValue={successRateDisplay}
              centerLabel="Tỷ lệ thành công"
            />
            <div style={{ flex: 1, minWidth: 180, display: "grid", gap: 10 }}>
              {completedSegments.map((seg) => {
                const pct =
                  completedTotal > 0 ? ((seg.value / completedTotal) * 100).toFixed(1) : "0.0";
                return (
                  <div
                    key={seg.label}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontSize: 13,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#334155" }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: seg.color,
                        }}
                      />
                      {seg.label}
                    </span>
                    <strong style={{ color: "#0f172a" }}>
                      {seg.value} ({pct}%)
                    </strong>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Bảng vận đơn cập nhật gần đây */}
      <section className="home-dashboard__orders">
        <div className="home-dashboard__section-header">
          <div>
            <h3>Vận đơn cập nhật gần đây</h3>
            <p>{stats.total_orders} vận đơn trên hệ thống</p>
          </div>
          <button
            type="button"
            className="home-dashboard__text-link"
            style={{ background: "none", border: "none", cursor: "pointer" }}
            onClick={() => navigate("/orders")}
          >
            Tất cả vận đơn →
          </button>
        </div>

        <div className="home-dashboard__table-scroll">
          <table className="home-dashboard__table">
            <thead>
              <tr>
                <th>Mã vận đơn</th>
                <th>Mã đơn hàng</th>
                <th>Người nhận</th>
                <th>Phí vận chuyển</th>
                <th>Thu hộ (COD)</th>
                <th>Trạng thái</th>
                <th>Cập nhật</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="home-dashboard__empty">
                    Đang tải danh sách vận đơn...
                  </td>
                </tr>
              )}
              {!loading && recentOrders.length === 0 && (
                <tr>
                  <td colSpan={7} className="home-dashboard__empty">
                    Chưa có vận đơn nào trong hệ thống.
                  </td>
                </tr>
              )}
              {!loading &&
                recentOrders.map((order) => {
                  const trackingCode = getTrackingCode(order);
                  return (
                    <tr
                      key={order.id}
                      onClick={() =>
                        navigate(`/orders?code=${encodeURIComponent(trackingCode)}`)
                      }
                    >
                      <td className="home-dashboard__tracking">{trackingCode}</td>
                      <td>{order.shop_order_code || "—"}</td>
                      <td>{getCustomerName(order)}</td>
                      <td>{formatCurrency(getShippingFee(order))}</td>
                      <td>{formatCurrency(getCodAmount(order))}</td>
                      <td>
                        <StatusBadge status={getOrderStatus(order)} />
                      </td>
                      <td>{formatDateTime(order.updated_at || order.created_at)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default DashboardPage;
