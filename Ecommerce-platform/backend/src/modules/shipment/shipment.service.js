import axios from "axios";

const getShipmentServiceConfig = () => {
  const baseUrl = process.env.UTE_SHIPMENT_SERVICE_URL;
  const apiKey = process.env.UTE_SHIPMENT_SERVICE_API_KEY;
  if (!baseUrl || !apiKey) {
    throw new Error("UTE Express integration requires UTE_SHIPMENT_SERVICE_URL and UTE_SHIPMENT_SERVICE_API_KEY.");
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ""), apiKey };
};

const request = async (method, path, data) => {
  const { baseUrl, apiKey } = getShipmentServiceConfig();
  try {
    const response = await axios.request({
      method,
      url: `${baseUrl}/api/v1${path}`,
      data,
      headers: { "x-service-api-key": apiKey },
      timeout: 8000,
    });
    return response.data.data;
  } catch (error) {
    if (error.response?.data?.message) error.message = error.response.data.message;
    throw error;
  }
};

export const createUteExpressShipment = (payload) =>
  request("POST", "/shipments", payload);

export const getUteExpressShipmentByOrderReference = async (orderReference) => {
  try {
    return await request("GET", `/shipments/by-reference/${encodeURIComponent(orderReference)}`);
  } catch (error) {
    if (error.response?.status === 404) return null;
    throw error;
  }
};

export const calculateUteExpressFee = ({
  province = "",
  weight = 500,
} = {}) => {
  const normProvince = String(province || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const isNoiThanhHcm =
    normProvince.includes("ho chi minh") ||
    normProvince.includes("hcm") ||
    normProvince.includes("sai gon");

  const baseFee = isNoiThanhHcm ? 22000 : 30000;
  const parsedWeight = Math.max(100, Number(weight) || 500);
  const extraKg = parsedWeight > 2000 ? Math.ceil((parsedWeight - 2000) / 1000) : 0;
  const weightSurcharge = extraKg * 5000;
  const totalFee = baseFee + weightSurcharge;

  const estimatedDays = isNoiThanhHcm ? 1 : 3;
  const expectedDelivery = new Date(Date.now() + estimatedDays * 24 * 60 * 60 * 1000).toISOString();

  return {
    provider: "UTE_EXPRESS",
    shipping_fee: totalFee,
    expected_delivery_time: expectedDelivery,
    breakdown: {
      service_fee: baseFee,
      weight_surcharge: weightSurcharge,
      insurance_fee: 0,
      cod_fee: 0,
      zone: isNoiThanhHcm ? "NOI_THANH_HCM" : "LIEN_TINH",
    },
  };
};
