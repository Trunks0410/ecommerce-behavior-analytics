import axios from "axios";

const getShipmentServiceConfig = () => {
  const baseUrl = process.env.UTE_SHIPMENT_SERVICE_URL;
  const apiKey = process.env.UTE_SHIPMENT_SERVICE_API_KEY;
  if (!baseUrl || !apiKey) {
    throw new Error("GHN proxy requires UTE_SHIPMENT_SERVICE_URL and UTE_SHIPMENT_SERVICE_API_KEY.");
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey };
};

// Mọi cuộc gọi tới GHN Sandbox được chuyển tiếp qua Shipment Service (Port 8090)
const ghnProxyRequest = async (method, path, data = undefined) => {
  const { baseUrl, apiKey } = getShipmentServiceConfig();
  try {
    const response = await axios.request({
      method,
      url: `${baseUrl}/api/v1/ghn${path}`,
      data,
      headers: { "x-service-api-key": apiKey },
      timeout: 30000,
    });
    return response.data?.data ?? response.data;
  } catch (error) {
    if (error.response?.data?.message) {
      error.message = error.response.data.message;
    }
    throw error;
  }
};

export const getGhnProvinces = () => ghnProxyRequest("GET", "/provinces");

export const getGhnDistricts = (provinceId) =>
  ghnProxyRequest("POST", "/districts", { provinceId });

export const getGhnWards = (districtId) =>
  ghnProxyRequest("POST", "/wards", { districtId });

export const resolveGhnAddress = (params = {}) =>
  ghnProxyRequest("POST", "/resolve-address", params);

export const calculateGhnFeeDetail = (params = {}) =>
  ghnProxyRequest("POST", "/fee-detail", params);

export const calculateGhnFee = async (params = {}) => {
  try {
    const fee = await ghnProxyRequest("POST", "/fee", params);
    return Number(fee || 30000);
  } catch (err) {
    console.warn("[GHN Proxy] Fee calculation fallback to 30000:", err.message);
    return 30000;
  }
};

export const getGhnAvailableServices = (params = {}) =>
  ghnProxyRequest("POST", "/available-services", params);

export const getGhnLeadtime = async (params = {}) => {
  try {
    return await ghnProxyRequest("POST", "/leadtime", params);
  } catch (err) {
    console.warn("[GHN Proxy] Leadtime lookup warning:", err.message);
    return null;
  }
};

export const previewGhnShipment = (payload) =>
  ghnProxyRequest("POST", "/preview", payload);

export const createGhnShipment = (payload) =>
  ghnProxyRequest("POST", "/orders", payload);

export const getGhnOrderDetail = async (orderCode) => {
  if (!orderCode || String(orderCode).startsWith("GHN-SIM-")) return null;
  return ghnProxyRequest("POST", "/orders/detail", { orderCode });
};

export const getGhnOrderDetailByClientCode = async (clientOrderCode) => {
  if (!clientOrderCode) return null;
  return ghnProxyRequest("POST", "/orders/detail-by-client-code", { clientOrderCode });
};

export const printGhnOrderUrl = (orderCodes, paperSize = "A5") =>
  ghnProxyRequest("POST", "/orders/print-url", { orderCodes, paperSize });

export const cancelGhnOrders = (orderCodes) =>
  ghnProxyRequest("POST", "/orders/cancel", { orderCodes });

export const deliveryAgainGhnOrders = (orderCodes) =>
  ghnProxyRequest("POST", "/orders/delivery-again", { orderCodes });

export const returnGhnOrders = (orderCodes) =>
  ghnProxyRequest("POST", "/orders/return", { orderCodes });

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
