import { axiosClient } from "@/shared/api/axiosClient";

export interface ShipmentHistory {
  id: number | string;
  shipment_id: number | null;
  status: string;
  location?: string | null;
  note?: string | null;
  proof_image_url?: string | null;
  created_at: string;
}

export interface GhnDetailSummary {
  order_code: string;
  client_order_code?: string;
  status: string;
  sender?: { name?: string; phone?: string; address?: string };
  receiver?: { name?: string; phone?: string; address?: string };
  package?: {
    weight?: number;
    converted_weight?: number;
    length?: number;
    width?: number;
    height?: number;
    content?: string;
    cod_amount?: number;
    insurance_value?: number;
  };
  fee?: {
    total_fee?: number;
    main_service?: number;
    insurance?: number;
    cod_fee?: number;
  };
  expected_delivery_time?: string | null;
  created_date?: string | null;
  updated_date?: string | null;
  finish_date?: string | null;
  note?: string | null;
  required_note?: string | null;
}

export interface Shipment {
  id: number | string;
  shop_order_id: number;
  provider?: "UTE_EXPRESS" | "GHN" | string;
  carrier?: string;
  shipper_id: number | null;
  tracking_number: string | null;
  status: string;
  order_status?: string;
  shipping_fee: number;
  estimated_delivery_date?: string | null;
  last_synced_at?: string | null;
  last_sync_error?: string | null;
  status_source?: string;
  status_source_label?: string;
  state_meta?: {
    code: string;
    label: string;
    description: string;
    isTerminal: boolean;
    allowedNext: string[];
    event_time?: string;
    source?: string;
    source_label?: string;
  };
  delivery_attempts?: number;
  failure_reason?: string | null;
  delivered_at?: string | null;
  delivery_proof?: any;
  delivery_failed_at?: string | null;
  return_requested_at?: string | null;
  returned_at?: string | null;
  vendor_return_confirmed_at?: string | null;
  cancelled_at?: string | null;
  cod_amount?: number;
  cod_status?: string;
  cod_info?: {
    is_cod: boolean;
    cod_amount: number;
    cod_collected_amount: number;
    cod_remitted_amount: number;
    cod_pending_amount: number;
    cod_discrepancy_amount: number;
    cod_reconciled_at?: string | null;
    cod_reconciliation_status: string;
    cod_reconciliation_label: string;
  };
  available_actions?: string[];
  ghn_detail?: GhnDetailSummary | null;
  histories: ShipmentHistory[];
  timeline?: Array<ShipmentHistory & { title?: string; description?: string; source?: string; source_label?: string; event_time?: string }>;
  shipper_info?: {
    id: number;
    full_name: string;
    phone: string;
    avatar_url: string;
  } | null;
  shipper?: {
    id: number;
    full_name: string;
    phone: string;
    avatar_url: string;
  } | null;
}

export interface UnifiedFeeResponse {
  provider: "UTE_EXPRESS" | "GHN";
  shipping_fee: number;
  expected_delivery_time: string | null;
  breakdown?: {
    service_fee?: number;
    weight_surcharge?: number;
    insurance_fee?: number;
    cod_fee?: number;
    zone?: string;
    is_fallback?: boolean;
  } | null;
  warning?: string | null;
}

export const shipmentService = {
  getShipmentByOrderId: async (orderId: number) => {
    try {
      const response = await axiosClient.get(`/shipments/order/${orderId}`);
      return (response.data.data ?? null) as Shipment | null;
    } catch (error: any) {
      if (error.response?.status === 404) return null;
      throw error;
    }
  },

  calculateUnifiedFee: async (payload: {
    provider: "UTE_EXPRESS" | "GHN";
    address?: { province?: string; district?: string; ward?: string };
    shopId?: number;
    items?: Array<{ weight?: number; quantity?: number; price?: number }>;
    weight?: number;
    codAmount?: number;
  }): Promise<UnifiedFeeResponse> => {
    try {
      const response = await axiosClient.post("/shipments/calculate-fee", payload);
      return response.data.data as UnifiedFeeResponse;
    } catch (error: any) {
      const fallbackData = error?.response?.data?.data;
      if (fallbackData) {
        return {
          ...fallbackData,
          warning: error?.response?.data?.message || "Không thể tính phí chính xác, đang dùng phí mặc định.",
        };
      }
      throw error;
    }
  },

  calculateGhnFee: async (payload: {
    orderId?: number;
    weight?: number;
    length?: number;
    width?: number;
    height?: number;
    codAmount?: number;
    insuranceValue?: number;
    serviceTypeId?: number;
  }) => {
    const response = await axiosClient.post("/shipments/ghn/calculate-fee", payload);
    return response.data.data;
  },

  previewGhnOrder: async (
    orderId: number,
    payload?: {
      weight?: number;
      length?: number;
      width?: number;
      height?: number;
      codAmount?: number;
      insuranceValue?: number;
      serviceTypeId?: number;
      note?: string;
    }
  ) => {
    const response = await axiosClient.post(`/shipments/ghn/preview/${orderId}`, payload || {});
    return response.data;
  },

  createGhnOrder: async (
    orderId: number,
    payload?: {
      weight?: number;
      length?: number;
      width?: number;
      height?: number;
      note?: string;
    }
  ) => {
    const response = await axiosClient.post(`/shipments/ghn/create/${orderId}`, payload || {});
    return response.data;
  },

  lookupGhnOrder: async (payload: {
    orderCode?: string;
    clientOrderCode?: string;
    orderId?: number;
  }) => {
    const response = await axiosClient.post("/shipments/ghn/lookup", payload);
    return response.data;
  },

  syncGhnOrder: async (orderId: number) => {
    const response = await axiosClient.post(`/shipments/ghn/sync/${orderId}`);
    return response.data;
  },

  printGhnOrder: async (orderId: number, paperSize: "A5" | "80x80" | "52x70" = "A5") => {
    const response = await axiosClient.post(`/shipments/ghn/print/${orderId}`, { paperSize });
    return response.data.data as { token: string; paperSize: string; printUrl: string };
  },

  cancelGhnOrder: async (orderId: number) => {
    const response = await axiosClient.post(`/shipments/ghn/cancel/${orderId}`);
    return response.data;
  },

  deliveryAgainGhnOrder: async (orderId: number) => {
    const response = await axiosClient.post(`/shipments/ghn/delivery-again/${orderId}`);
    return response.data;
  },

  returnGhnOrder: async (orderId: number) => {
    const response = await axiosClient.post(`/shipments/ghn/return/${orderId}`);
    return response.data;
  },

  confirmVendorReturn: async (orderId: number) => {
    const response = await axiosClient.post(`/shipments/ute/confirm-return/${orderId}`);
    return response.data;
  },

  reconcileCod: async (orderId: number, remittedAmount: number) => {
    const response = await axiosClient.post(`/shipments/cod/reconcile/${orderId}`, {
      remitted_amount: remittedAmount,
    });
    return response.data;
  },

  syncPendingShipments: async () => {
    const response = await axiosClient.post("/shipments/sync-pending");
    return response.data;
  },

  retryFailedWebhooks: async () => {
    const response = await axiosClient.post("/shipments/webhooks/retry");
    return response.data;
  },
};
