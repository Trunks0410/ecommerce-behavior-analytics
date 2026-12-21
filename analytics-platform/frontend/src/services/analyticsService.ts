import axios from 'axios';
import type { CronHistoryConfig, RecommendationConfigData, TimeRange } from '../types/analytics.types';

const getRuntimeEnv = (key: string, fallback: string) => {
  const runtimeVal = typeof window !== 'undefined' ? (window as any).__ENV__?.[key] : undefined;
  if (typeof runtimeVal === 'string' && runtimeVal.trim() !== '') return runtimeVal.trim();
  const buildVal = (import.meta.env as Record<string, string | undefined>)?.[key];
  if (typeof buildVal === 'string' && buildVal.trim() !== '') return buildVal.trim();
  return fallback;
};

const getDefaultEcommerceUrl = () => {
  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
      return `${protocol}//${hostname.replace(/^analytics\./i, '')}`;
    }
  }
  return 'http://localhost:5173';
};

const getDefaultAdminUrl = () => {
  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
      return `${protocol}//admin.${hostname.replace(/^analytics\./i, '')}`;
    }
  }
  return 'http://localhost:5176';
};

export const ANALYTICS_API_URL = getRuntimeEnv('VITE_ANALYTICS_API_URL', 'http://localhost:8088').replace(/\/+$/, '');
export const ECOMMERCE_URL = getRuntimeEnv('VITE_ECOMMERCE_URL', getDefaultEcommerceUrl()).replace(/\/+$/, '');
export const ADMIN_URL = getRuntimeEnv('VITE_ADMIN_URL', getDefaultAdminUrl()).replace(/\/+$/, '');

let inflightSsoPromise: Promise<any> | null = null;
let inflightSsoCode: string | null = null;

export const analyticsService = {
  login: (emailOrPhone: string, password: string) =>
    axios.post(`${ANALYTICS_API_URL}/auth/login`, {
      email_or_phone: emailOrPhone.trim(),
      password,
    }),

  verifyToken: (token: string) =>
    axios.get(`${ANALYTICS_API_URL}/auth/verify`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 8000,
    }),

  exchangeSsoCodeOnce: (code: string) => {
    if (inflightSsoCode !== code || !inflightSsoPromise) {
      inflightSsoCode = code;
      inflightSsoPromise = axios.post(`${ANALYTICS_API_URL}/auth/sso-exchange`, { code }, { timeout: 8000 });
    }
    return inflightSsoPromise;
  },

  createSsoCode: (token: string) =>
    axios.post(
      `${ANALYTICS_API_URL}/auth/sso-code`,
      {},
      {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 8000,
      }
    ),

  getDashboard: (
    token: string,
    params: { range: TimeRange; categoryId?: string; shopId?: string }
  ) => {
    const query: Record<string, string> = { range: params.range };
    if (params.categoryId) query.categoryId = params.categoryId;
    if (params.shopId) query.shopId = params.shopId;

    return axios.get(`${ANALYTICS_API_URL}/api/v1/analytics/dashboard`, {
      params: query,
      headers: { Authorization: `Bearer ${token}` },
      timeout: 12000,
    });
  },

  getFraudInsights: () =>
    axios.get(`${ANALYTICS_API_URL}/api/v1/analytics/gnn-insights`, { timeout: 8000 }),

  reloadFraudModel: () =>
    axios.post(`${ANALYTICS_API_URL}/api/v1/recommendations/gnn-reload`),

  getCronJobs: (token: string, params?: { jobId?: string; status?: string }) =>
    axios.get(`${ANALYTICS_API_URL}/api/v1/analytics/cron-jobs`, {
      params,
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
    }),

  updateCronJob: (
    token: string,
    jobId: string,
    payload: {
      enabled?: boolean;
      cronExpression?: string;
      skipIfNoChange?: boolean;
      minNewEvents?: number;
    }
  ) =>
    axios.put(
      `${ANALYTICS_API_URL}/api/v1/analytics/cron-jobs/${encodeURIComponent(jobId)}`,
      payload,
      {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 10000,
      }
    ),

  runCronJob: (token: string, jobId: string, force = false) =>
    axios.post(
      `${ANALYTICS_API_URL}/api/v1/analytics/cron-jobs/${encodeURIComponent(jobId)}/run`,
      { force },
      {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 60000,
      }
    ),

  updateCronHistoryConfig: (token: string, config: Partial<CronHistoryConfig>) =>
    axios.put(`${ANALYTICS_API_URL}/api/v1/analytics/cron-jobs/history-config`, config, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
    }),

  clearCronHistory: (token: string, params?: { jobId?: string; status?: string }) =>
    axios.delete(`${ANALYTICS_API_URL}/api/v1/analytics/cron-jobs/history`, {
      params,
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
    }),

  getRecommendationConfig: (token: string) =>
    axios.get(`${ANALYTICS_API_URL}/api/v1/analytics/recommendation-config`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 8000,
    }),

  updateRecommendationConfig: (token: string, payload: Partial<RecommendationConfigData>) =>
    axios.put(`${ANALYTICS_API_URL}/api/v1/analytics/recommendation-config`, payload, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 8000,
    }),

  resetRecommendationConfig: (token: string) =>
    axios.post(
      `${ANALYTICS_API_URL}/api/v1/analytics/recommendation-config/reset`,
      {},
      {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 8000,
      }
    ),
};
