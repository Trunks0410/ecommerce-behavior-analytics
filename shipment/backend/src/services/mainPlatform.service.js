import { ServiceError } from "../domain/errors.js";

const getMainBackendConfig = () => {
  const baseUrl = (process.env.MAIN_BACKEND_URL || "http://localhost:8080").replace(/\/+$/, "");
  const apiKey = process.env.UTE_SHIPMENT_SERVICE_API_KEY || "";
  return { baseUrl, apiKey };
};

const requestMain = async (method, path, body = undefined) => {
  const { baseUrl, apiKey } = getMainBackendConfig();
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "x-service-api-key": apiKey } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ServiceError(res.status, "MAIN_BACKEND_ERROR", json.message || "Không thể kết nối hệ thống vận chuyển chính.");
  }
  return json.data;
};

export const fetchPortalOrders = async ({ page = 1, limit = 100, status, search } = {}) => {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));
  if (status) params.set("status", String(status));
  if (search) params.set("search", String(search));
  return requestMain("GET", `/shipments/portal/orders?${params.toString()}`);
};

export const fetchPortalOverview = async () => {
  return requestMain("GET", "/shipments/portal/overview");
};

export const executePortalGlobalAction = async (action, payload = {}) => {
  return requestMain("POST", "/shipments/portal/global-action", {
    action,
    ...payload,
  });
};

export const executePortalOrderAction = async (orderId, action, payload = {}) => {
  return requestMain("POST", `/shipments/portal/orders/${orderId}/action`, {
    action,
    ...payload,
  });
};
