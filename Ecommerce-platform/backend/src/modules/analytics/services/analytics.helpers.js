export const RANGE_DAYS = {
  today: 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const VN_WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"]; // getUTCDay(): 0 = CN

export const getVietnamHour = (dateVal) => {
  const ts = new Date(dateVal).getTime();
  if (!Number.isFinite(ts)) return 0;
  return new Date(ts + VN_OFFSET_MS).getUTCHours();
};

export const getVietnamDayOfWeek = (dateVal) => {
  const ts = new Date(dateVal).getTime();
  if (!Number.isFinite(ts)) return 0;
  return new Date(ts + VN_OFFSET_MS).getUTCDay(); // 0=CN, 1=T2..6=T7
};

export const getVietnamDateLabel = (dateVal, includeHour = false) => {
  const ts = new Date(dateVal).getTime();
  const vn = new Date((Number.isFinite(ts) ? ts : Date.now()) + VN_OFFSET_MS);
  if (includeHour) {
    return `${String(vn.getUTCHours()).padStart(2, "0")}:00`;
  }
  return `${String(vn.getUTCDate()).padStart(2, "0")}/${String(vn.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const calcDeltaPct = (current, previous) => {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur > 0 ? 100 : 0;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
};

export const maskEmail = (email = "") => {
  const str = String(email || "");
  const [local, domain] = str.split("@");
  if (!domain) return str ? `${str.slice(0, 2)}***` : "Khách ẩn danh";
  const prefix = local.slice(0, Math.min(3, local.length));
  return `${prefix}***@${domain}`;
};
