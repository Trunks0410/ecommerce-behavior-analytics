import axios from "axios";

const DEFAULT_GHN_URL = "https://dev-online-gateway.ghn.vn/shiip/public-api";

const getGhnConfig = () => {
  const baseUrl = (process.env.GHN_API_URL || DEFAULT_GHN_URL).replace(/\/+$/, "");
  const token = process.env.GHN_TOKEN || "";
  const shopId = Number(process.env.GHN_SHOP_ID) || 0;
  const dryRun = String(process.env.GHN_DRY_RUN || "false").toLowerCase() === "true";
  if (!token) {
    throw new Error("Thiếu cấu hình GHN_TOKEN trong file .env.");
  }
  return { baseUrl, token, shopId, dryRun };
};

const ghnRequest = async (method, path, data = undefined, includeShopId = true) => {
  const { baseUrl, token, shopId } = getGhnConfig();
  const headers = {
    "Content-Type": "application/json",
    Token: token,
  };
  if (includeShopId && shopId > 0) {
    headers.ShopId = String(shopId);
  }

  try {
    const response = await axios.request({
      method,
      url: `${baseUrl}${path}`,
      data,
      headers,
      timeout: 25000,
    });
    if (response.data?.code && response.data.code !== 200) {
      throw new Error(response.data.message || "GHN API error");
    }
    return response.data?.data ?? response.data;
  } catch (error) {
    if (error.response?.data?.message) {
      error.message = error.response.data.message;
    }
    throw error;
  }
};

// Cache Master Data trong RAM để giảm số lần gọi API GHN
let provinceCache = null;
const districtCache = new Map();
const wardCache = new Map();
const inFlightShipments = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Chỉ chấp nhận đầu số nhà mạng Việt Nam hợp lệ (loại bỏ số test như 0300000003 / 0500000005 để GHN không báo lỗi master_data_validate_phone)
const VN_PHONE_REGEX = /^((03[2-9]|05[2689]|07[06-9]|08[1-9]|09[0-9])\d{7}|02\d{9})$/;

const normalizeGhnPhone = (phone, fallback = "0909000111") => {
  let cleaned = String(phone || "").replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+84")) {
    cleaned = "0" + cleaned.slice(3);
  } else if (cleaned.startsWith("84") && cleaned.length >= 10) {
    cleaned = "0" + cleaned.slice(2);
  }
  if (VN_PHONE_REGEX.test(cleaned)) {
    return cleaned;
  }
  console.warn(`[GHN] Số điện thoại "${phone}" không hợp lệ theo chuẩn VN, dùng fallback "${fallback}".`);
  return fallback;
};

const normalizeVnName = (raw) => {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\b(thanh pho|tp\.?|tinh|quan|q\.?|huyen|h\.?|thi xa|tx\.?|phuong|p\.?|xa|thi tran|tt\.?)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const findBestMatch = (list, targetName, nameFields) => {
  const target = normalizeVnName(targetName);
  if (!target || !Array.isArray(list) || list.length === 0) return null;

  for (const item of list) {
    for (const field of nameFields) {
      const candidates = Array.isArray(item[field]) ? item[field] : [item[field]];
      for (const c of candidates) {
        if (normalizeVnName(c) === target) return item;
      }
    }
  }

  for (const item of list) {
    for (const field of nameFields) {
      const candidates = Array.isArray(item[field]) ? item[field] : [item[field]];
      for (const c of candidates) {
        const norm = normalizeVnName(c);
        if (norm && (norm.includes(target) || target.includes(norm))) {
          return item;
        }
      }
    }
  }

  return null;
};

let provincePromise = null;
export const getGhnProvinces = async () => {
  if (provinceCache) return provinceCache;
  if (!provincePromise) {
    provincePromise = ghnRequest("GET", "/master-data/province", undefined, false)
      .then((data) => {
        provinceCache = Array.isArray(data) ? data : [];
        return provinceCache;
      })
      .finally(() => {
        provincePromise = null;
      });
  }
  return provincePromise;
};

export const getGhnDistricts = async (provinceId) => {
  if (districtCache.has(provinceId)) return districtCache.get(provinceId);
  const data = await ghnRequest("POST", "/master-data/district", { province_id: Number(provinceId) }, false);
  const list = Array.isArray(data) ? data : [];
  districtCache.set(provinceId, list);
  return list;
};

export const getGhnWards = async (districtId) => {
  if (wardCache.has(districtId)) return wardCache.get(districtId);
  const data = await ghnRequest("POST", "/master-data/ward", { district_id: Number(districtId) }, false);
  const list = Array.isArray(data) ? data : [];
  wardCache.set(districtId, list);
  return list;
};

export const resolveGhnAddress = async ({ province, district, ward, strict = false } = {}) => {
  try {
    const provinces = await getGhnProvinces();
    const activeProvinces = provinces.filter((p) => p.Status === undefined || p.Status === 1);
    const provincePool = activeProvinces.length > 0 ? activeProvinces : provinces;
    const matchedProvince =
      findBestMatch(provincePool, province, ["ProvinceName", "NameExtension"]) ||
      (strict ? null : findBestMatch(provincePool, "Hồ Chí Minh", ["ProvinceName", "NameExtension"]));
    if (!matchedProvince) return null;

    const districts = await getGhnDistricts(matchedProvince.ProvinceID);
    const activeDistricts = districts.filter(
      (d) => (d.Status === undefined || d.Status === 1) && d.SupportType !== 0,
    );
    const districtPool = activeDistricts.length > 0 ? activeDistricts : districts;

    let matchedDistrict = findBestMatch(districtPool, district, ["DistrictName", "NameExtension"]);
    let matchedWard = null;

    // Nếu không có tên quận/huyện (mô hình 2 cấp: Tỉnh -> Phường/Xã) nhưng có tên phường/xã,
    // thử tìm quận/huyện đang hoạt động chứa phường/xã đó trước khi fallback
    if (!matchedDistrict && ward && !strict) {
      for (const cand of districtPool.slice(0, 12)) {
        const candWards = await getGhnWards(cand.DistrictID).catch(() => []);
        const activeCandWards = candWards.filter((w) => w.Status === undefined || w.Status === 1);
        const wardPool = activeCandWards.length > 0 ? activeCandWards : candWards;
        const foundWard = findBestMatch(wardPool, ward, ["WardName", "NameExtension"]);
        if (foundWard) {
          matchedDistrict = cand;
          matchedWard = foundWard;
          break;
        }
      }
    }

    if (!matchedDistrict) {
      matchedDistrict = strict ? null : districtPool[0];
    }
    if (!matchedDistrict) return null;

    if (!matchedWard) {
      const wards = await getGhnWards(matchedDistrict.DistrictID);
      const activeWards = wards.filter((w) => w.Status === undefined || w.Status === 1);
      const wardPool = activeWards.length > 0 ? activeWards : wards;
      matchedWard =
        findBestMatch(wardPool, ward, ["WardName", "NameExtension"]) ||
        (strict ? null : wardPool[0]);
    }
    if (!matchedWard) return null;

    return {
      provinceId: matchedProvince.ProvinceID,
      provinceName: matchedProvince.ProvinceName,
      districtId: matchedDistrict.DistrictID,
      districtName: matchedDistrict.DistrictName,
      wardCode: matchedWard.WardCode,
      wardName: matchedWard.WardName,
    };
  } catch (err) {
    console.warn("[GHN] Address resolution fallback:", err.message);
    return null;
  }
};

export const calculateGhnFeeDetail = async ({
  fromDistrictId,
  fromWardCode,
  toDistrictId,
  toWardCode,
  weight = 500,
  length = 20,
  width = 15,
  height = 10,
  codAmount = 0,
  insuranceValue = 0,
  serviceTypeId = 2,
  serviceId = undefined,
} = {}) => {
  const resolvedFromDistrictId = Number(fromDistrictId) || 1442;
  const resolvedToDistrictId = Number(toDistrictId) || 1442;

  let resolvedServiceId = serviceId ? Number(serviceId) : null;
  if (!resolvedServiceId) {
    const services = await getGhnAvailableServices({
      fromDistrictId: resolvedFromDistrictId,
      toDistrictId: resolvedToDistrictId,
    }).catch(() => []);
    if (Array.isArray(services) && services.length > 0) {
      const preferred =
        services.find((s) => Number(s.service_type_id) === Number(serviceTypeId || 2)) ||
        services[0];
      resolvedServiceId = Number(preferred.service_id);
    }
  }

  const body = {
    service_id: resolvedServiceId || 53320,
    service_type_id: Number(serviceTypeId) || 2,
    from_district_id: resolvedFromDistrictId,
    from_ward_code: String(fromWardCode || "20101"),
    to_district_id: resolvedToDistrictId,
    to_ward_code: String(toWardCode || "20101"),
    weight: Math.max(100, Math.round(Number(weight) || 500)),
    length: Math.max(1, Math.round(Number(length) || 20)),
    width: Math.max(1, Math.round(Number(width) || 15)),
    height: Math.max(1, Math.round(Number(height) || 10)),
    insurance_value: Math.min(5000000, Math.max(0, Math.round(Number(insuranceValue || codAmount) || 0))),
  };
  if (Number(codAmount) > 0) {
    body.cod_value = Math.min(50000000, Math.round(Number(codAmount)));
  }

  const data = await ghnRequest("POST", "/v2/shipping-order/fee", body);
  return {
    total: Number(data?.total || 0),
    service_fee: Number(data?.service_fee || 0),
    insurance_fee: Number(data?.insurance_fee || 0),
    cod_fee: Number(data?.cod_fee || 0),
    pick_station_fee: Number(data?.pick_station_fee || 0),
    coupon_value: Number(data?.coupon_value || 0),
    r2s_fee: Number(data?.r2s_fee || 0),
    document_return: Number(data?.document_return || 0),
    double_check: Number(data?.double_check || 0),
    raw: data,
  };
};

export const calculateGhnFee = async (params = {}) => {
  try {
    const detail = await calculateGhnFeeDetail(params);
    return Number(detail?.total || 30000);
  } catch (err) {
    console.warn("[GHN] Fee calculation fallback to 30000:", err.message);
    return 30000;
  }
};

export const getGhnAvailableServices = async ({ fromDistrictId, toDistrictId }) => {
  const { shopId } = getGhnConfig();
  return ghnRequest("POST", "/v2/shipping-order/available-services", {
    shop_id: shopId,
    from_district: Number(fromDistrictId),
    to_district: Number(toDistrictId),
  });
};

export const getGhnLeadtime = async ({
  fromDistrictId,
  fromWardCode,
  toDistrictId,
  toWardCode,
  serviceId,
} = {}) => {
  try {
    let resolvedServiceId = serviceId ? Number(serviceId) : null;
    if (!resolvedServiceId && fromDistrictId && toDistrictId) {
      const services = await getGhnAvailableServices({ fromDistrictId, toDistrictId }).catch(() => []);
      if (Array.isArray(services) && services.length > 0) {
        resolvedServiceId = Number(services[0].service_id);
      }
    }
    const data = await ghnRequest("POST", "/v2/shipping-order/leadtime", {
      from_district_id: Number(fromDistrictId) || 1442,
      from_ward_code: String(fromWardCode || "20101"),
      to_district_id: Number(toDistrictId) || 1442,
      to_ward_code: String(toWardCode || "20101"),
      service_id: resolvedServiceId || 53320,
    });
    if (data?.leadtime) {
      return new Date(Number(data.leadtime) * 1000).toISOString();
    }
    return null;
  } catch (err) {
    console.warn("[GHN] Leadtime lookup warning:", err.message);
    return null;
  }
};

const buildGhnOrderPayload = (payload, fromResolved, toResolved) => ({
  payment_type_id: payload.paymentMethod === "COD" ? 2 : 1,
  note: payload.note || "Đơn hàng MeeMart",
  required_note: payload.requiredNote || "CHOXEMHANGKHONGTHU",
  client_order_code: payload.orderReference,
  from_name: payload.pickupName,
  from_phone: normalizeGhnPhone(payload.pickupPhone, "0909121345"),
  from_address: payload.pickupAddress,
  from_ward_name: fromResolved?.wardName || payload.pickupWard || "Phường Bến Nghé",
  from_district_name: fromResolved?.districtName || payload.pickupDistrict || "Quận 1",
  from_province_name: fromResolved?.provinceName || payload.pickupProvince || "TP. Hồ Chí Minh",
  to_name: payload.recipientName,
  to_phone: normalizeGhnPhone(payload.recipientPhone, "0909000111"),
  to_address: payload.recipientAddress,
  to_ward_code: toResolved?.wardCode || payload.toWardCode || "20101",
  to_district_id: Number(toResolved?.districtId || payload.toDistrictId || 1442),
  cod_amount:
    payload.paymentMethod === "COD"
      ? Math.min(50000000, Math.max(0, Math.round(Number(payload.codAmount || 0))))
      : 0,
  insurance_value: Math.min(5000000, Math.max(0, Math.round(Number(payload.insuranceValue || 0)))),
  content: payload.content || "Hàng thời trang & tiêu dùng MeeMart",
  weight: Math.min(20000, Math.max(200, Math.round(Number(payload.weight || 500)))),
  length: Math.max(1, Math.round(Number(payload.length || 20))),
  width: Math.max(1, Math.round(Number(payload.width || 15))),
  height: Math.max(1, Math.round(Number(payload.height || 10))),
  service_type_id: Number(payload.serviceTypeId || 2),
  items:
    Array.isArray(payload.items) && payload.items.length > 0
      ? payload.items.map((it) => ({
          name: String(it.name || "Sản phẩm MeeMart").slice(0, 120),
          code: it.sku || undefined,
          quantity: Math.max(1, Number(it.quantity || 1)),
          price: Math.max(0, Math.round(Number(it.price || 0))),
        }))
      : [{ name: "Sản phẩm MeeMart", quantity: 1, price: 0 }],
});

export const previewGhnShipment = async (payload) => {
  const [fromResolved, toResolved] = await Promise.all([
    resolveGhnAddress({
      province: payload.pickupProvince,
      district: payload.pickupDistrict,
      ward: payload.pickupWard,
    }),
    resolveGhnAddress({
      province: payload.recipientProvince,
      district: payload.recipientDistrict,
      ward: payload.recipientWard,
    }),
  ]);

  const ghnBody = buildGhnOrderPayload(payload, fromResolved, toResolved);
  const data = await ghnRequest("POST", "/v2/shipping-order/preview", ghnBody);
  return {
    totalFee: Number(data?.total_fee || 0),
    fee: data?.fee || null,
    expectedDeliveryTime: data?.expected_delivery_time || data?.leadtime || null,
    fromResolved,
    toResolved,
    raw: data,
  };
};

export const createGhnShipment = async (payload) => {
  const dedupKey = payload.orderReference || String(Date.now());
  if (inFlightShipments.has(dedupKey)) {
    return inFlightShipments.get(dedupKey);
  }

  const run = (async () => {
    const { dryRun } = getGhnConfig();
    const [fromResolved, toResolved] = await Promise.all([
      resolveGhnAddress({
        province: payload.pickupProvince,
        district: payload.pickupDistrict,
        ward: payload.pickupWard,
      }),
      resolveGhnAddress({
        province: payload.recipientProvince,
        district: payload.recipientDistrict,
        ward: payload.recipientWard,
      }),
    ]);

    if (dryRun) {
      const suffix = String(payload.orderReference || Date.now()).slice(-6).toUpperCase();
      return {
        trackingNumber: `GHN-SIM-${suffix}`,
        status: "PENDING_PICKUP",
        shippingFee: Number(payload.shippingFee || 30000),
        dryRun: true,
        fromResolved,
        toResolved,
      };
    }

    const baseBody = buildGhnOrderPayload(payload, fromResolved, toResolved);

    const maxAttempts = 3;
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const clientOrderCode =
        attempt === 1
          ? baseBody.client_order_code
          : `${baseBody.client_order_code}-${Date.now().toString().slice(-4)}`;
      const ghnBody = { ...baseBody, client_order_code: clientOrderCode };

      try {
        const data = await ghnRequest("POST", "/v2/shipping-order/create", ghnBody);
        return {
          trackingNumber: data?.order_code,
          status: "PENDING_PICKUP",
          shippingFee: Number(data?.total_fee || payload.shippingFee || 30000),
          expectedDeliveryTime: data?.expected_delivery_time || null,
          raw: data,
        };
      } catch (err) {
        lastError = err;
        const msg = String(err?.message || "").toLowerCase();
        const statusCode = err?.response?.status || 0;
        const isTransient =
          msg.includes("too many request") ||
          msg.includes("is processing") ||
          msg.includes("timeout") ||
          msg.includes("econnreset") ||
          msg.includes("econnaborted") ||
          statusCode >= 500;
        if (!isTransient) {
          throw err;
        }

        // Kiểm tra xem request trước đã kịp tạo đơn trên GHN hay chưa
        try {
          const existing = await ghnRequest("POST", "/v2/shipping-order/detail-by-client-code", {
            client_order_code: ghnBody.client_order_code,
          });
          if (existing?.order_code) {
            return {
              trackingNumber: existing.order_code,
              status: "PENDING_PICKUP",
              shippingFee: Number(existing?.total_fee || payload.shippingFee || 30000),
              expectedDeliveryTime: existing?.expected_delivery_time || null,
              raw: existing,
            };
          }
        } catch {
          // Chưa tồn tại trên GHN -> đợi rồi thử lại với client_order_code mới
        }

        if (attempt < maxAttempts) {
          await sleep(1500 * attempt);
        }
      }
    }
    throw lastError;
  })();

  inFlightShipments.set(dedupKey, run);
  try {
    return await run;
  } finally {
    inFlightShipments.delete(dedupKey);
  }
};

export const getGhnOrderDetail = async (orderCode) => {
  if (!orderCode || String(orderCode).startsWith("GHN-SIM-")) return null;
  return ghnRequest("POST", "/v2/shipping-order/detail", { order_code: orderCode });
};

export const getGhnOrderDetailByClientCode = async (clientOrderCode) => {
  if (!clientOrderCode) return null;
  return ghnRequest("POST", "/v2/shipping-order/detail-by-client-code", {
    client_order_code: clientOrderCode,
  });
};

export const printGhnOrderUrl = async (orderCodes, paperSize = "A5") => {
  const codes = Array.isArray(orderCodes) ? orderCodes.filter(Boolean) : [orderCodes].filter(Boolean);
  if (codes.length === 0) {
    throw new Error("Cần cung cấp ít nhất một mã vận đơn GHN để in.");
  }
  const data = await ghnRequest("POST", "/v2/a5/gen-token", { order_codes: codes });
  if (!data?.token) {
    throw new Error("GHN không trả về token in vận đơn.");
  }
  const { baseUrl } = getGhnConfig();
  const origin = baseUrl.replace(/\/shiip\/public-api$/i, "");
  const pageMap = {
    A5: "printA5",
    "80x80": "print80x80",
    "52x70": "print52x70",
  };
  const page = pageMap[paperSize] || "printA5";
  return {
    token: data.token,
    paperSize,
    printUrl: `${origin}/a5/public-api/${page}?token=${encodeURIComponent(data.token)}`,
  };
};

const runGhnSwitchStatus = async (path, orderCodes, actionLabel) => {
  const codes = Array.isArray(orderCodes) ? orderCodes.filter(Boolean) : [orderCodes].filter(Boolean);
  if (codes.length === 0) {
    throw new Error(`Thiếu mã vận đơn GHN để thực hiện ${actionLabel}.`);
  }
  const data = await ghnRequest("POST", path, { order_codes: codes });
  const results = Array.isArray(data) ? data : [];
  const first = results[0];
  if (first && first.result === false) {
    throw new Error(first.message || `GHN từ chối thao tác ${actionLabel}.`);
  }
  return results;
};

export const cancelGhnOrders = (orderCodes) =>
  runGhnSwitchStatus("/v2/switch-status/cancel", orderCodes, "hủy đơn");

export const deliveryAgainGhnOrders = (orderCodes) =>
  runGhnSwitchStatus("/v2/switch-status/storing", orderCodes, "giao lại");

export const returnGhnOrders = (orderCodes) =>
  runGhnSwitchStatus("/v2/switch-status/return", orderCodes, "trả hàng");

export const mapGhnStatusToShipmentStatus = (ghnStatus) => {
  const s = String(ghnStatus || "").toLowerCase();
  if (["ready_to_pick", "picking", "money_collect_picking", "cancel_fail"].includes(s)) {
    return "PENDING_PICKUP";
  }
  if (["picked"].includes(s)) return "PICKED_UP";
  if (["storing", "transporting", "sorting"].includes(s)) return "IN_TRANSIT";
  if (["delivering", "money_collect_delivering"].includes(s)) return "OUT_FOR_DELIVERY";
  if (["delivered"].includes(s)) return "DELIVERED";
  if (["delivery_fail"].includes(s)) return "FAILED";
  if (["waiting_to_return", "return", "return_transporting", "return_sorting", "returning", "returned"].includes(s)) {
    return "RETURNED";
  }
  return "PENDING_PICKUP";
};

export const mapGhnStatusToMeeMart = (ghnStatus) => {
  const s = String(ghnStatus || "").toLowerCase();
  if (["delivered"].includes(s)) return "DELIVERED";
  if (["delivery_fail"].includes(s)) return "FAILED";
  if (["waiting_to_return", "return", "return_transporting", "return_sorting", "returning"].includes(s)) {
    return "RETURN_PENDING";
  }
  if (["returned"].includes(s)) return "RETURNED";
  if (["cancel", "damage", "lost"].includes(s)) return "CANCELLED";
  if (["ready_to_pick", "picking", "cancel_fail", "money_collect_picking", "picked", "storing", "transporting", "sorting", "delivering", "money_collect_delivering"].includes(s)) {
    return "SHIPPING";
  }
  return "SHIPPING";
};
