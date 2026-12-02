/**
 * State Machine chuẩn hóa vòng đời vận chuyển UTE Express (lõi GHN Express Sandbox).
 * Chỉ ánh xạ từ các trạng thái thực tế của GHN Sandbox, không tự bịa mã GHN.
 */

export const UPDATE_SOURCES = {
  GHN_WEBHOOK: "GHN_WEBHOOK",
  GHN_SYNC: "GHN_SYNC",
  INTERNAL: "INTERNAL",
};

export const SOURCE_LABELS = {
  GHN_WEBHOOK: "Webhook tự động",
  GHN_SYNC: "Đồng bộ từ đơn vị vận chuyển",
  INTERNAL: "Thao tác nội bộ",
};

export const COD_RECONCILIATION_STATUS = {
  NOT_COD: "NOT_COD",
  PENDING: "PENDING",
  COLLECTED: "COLLECTED",
  REMITTANCE_PENDING: "REMITTANCE_PENDING",
  REMITTED: "REMITTED",
  RECONCILIATION_REQUIRED: "RECONCILIATION_REQUIRED",
};

export const COD_RECONCILIATION_LABELS = {
  NOT_COD: "Không thu hộ (Đã thanh toán trước)",
  PENDING: "Chờ thu COD",
  COLLECTED: "Đã thu COD",
  REMITTANCE_PENDING: "Chờ đối soát chuyển tiền COD",
  REMITTED: "Đã chuyển tiền COD",
  RECONCILIATION_REQUIRED: "Cần kiểm tra chênh lệch COD",
};

export const UTE_STATES = {
  WAITING_FOR_PACKING: "WAITING_FOR_PACKING",
  AWAITING_PICKUP: "AWAITING_PICKUP",
  PICKING_UP: "PICKING_UP",
  PICKUP_FAILED: "PICKUP_FAILED",
  PICKED_UP: "PICKED_UP",
  IN_TRANSIT: "IN_TRANSIT",
  DELIVERING: "DELIVERING",
  DELIVERY_FAILED: "DELIVERY_FAILED",
  REDELIVERY_REQUESTED: "REDELIVERY_REQUESTED",
  RETURNING: "RETURNING",
  RETURNED: "RETURNED",
  DELIVERED: "DELIVERED",
  CANCELLED: "CANCELLED",
  LOST: "LOST",
  DAMAGED: "DAMAGED",
  EXCEPTION: "EXCEPTION",
};

export const UTE_STATE_DEFINITIONS = {
  WAITING_FOR_PACKING: {
    code: "WAITING_FOR_PACKING",
    label: "Chờ chuẩn bị hàng",
    description: "Nhà bán hàng đang xác nhận và đóng gói kiện hàng trước khi tạo vận đơn.",
    isTerminal: false,
    allowedNext: ["AWAITING_PICKUP", "CANCELLED"],
  },
  AWAITING_PICKUP: {
    code: "AWAITING_PICKUP",
    label: "Chờ lấy hàng",
    description: "Đã tạo vận đơn UTE Express thành công, đang chờ bưu tá đến lấy hàng.",
    isTerminal: false,
    allowedNext: ["PICKING_UP", "PICKUP_FAILED", "PICKED_UP", "IN_TRANSIT", "DELIVERING", "DELIVERED", "CANCELLED", "EXCEPTION"],
  },
  PICKING_UP: {
    code: "PICKING_UP",
    label: "Đang lấy hàng",
    description: "Bưu tá UTE Express đang trên đường đến cửa hàng lấy kiện hàng.",
    isTerminal: false,
    allowedNext: ["PICKED_UP", "PICKUP_FAILED", "IN_TRANSIT", "DELIVERING", "DELIVERED", "CANCELLED", "EXCEPTION"],
  },
  PICKUP_FAILED: {
    code: "PICKUP_FAILED",
    label: "Lấy hàng thất bại",
    description: "Bưu tá chưa thể lấy hàng từ cửa hàng, chờ hẹn lấy lại.",
    isTerminal: false,
    allowedNext: ["AWAITING_PICKUP", "PICKING_UP", "PICKED_UP", "CANCELLED", "EXCEPTION"],
  },
  PICKED_UP: {
    code: "PICKED_UP",
    label: "Đã lấy hàng",
    description: "UTE Express đã tiếp nhận kiện hàng từ nhà bán hàng.",
    isTerminal: false,
    allowedNext: ["IN_TRANSIT", "DELIVERING", "DELIVERED", "DELIVERY_FAILED", "RETURNING", "LOST", "DAMAGED", "EXCEPTION"],
  },
  IN_TRANSIT: {
    code: "IN_TRANSIT",
    label: "Đang trung chuyển",
    description: "Kiện hàng đang được lưu kho hoặc luân chuyển qua các bưu cục phân loại.",
    isTerminal: false,
    allowedNext: ["DELIVERING", "DELIVERED", "DELIVERY_FAILED", "REDELIVERY_REQUESTED", "RETURNING", "LOST", "DAMAGED", "EXCEPTION"],
  },
  DELIVERING: {
    code: "DELIVERING",
    label: "Đang giao hàng",
    description: "Bưu tá UTE Express đang giao kiện hàng đến địa chỉ người nhận.",
    isTerminal: false,
    allowedNext: ["DELIVERED", "DELIVERY_FAILED", "RETURNING", "LOST", "DAMAGED", "EXCEPTION"],
  },
  DELIVERY_FAILED: {
    code: "DELIVERY_FAILED",
    label: "Giao hàng thất bại",
    description: "Giao hàng không thành công; có thể yêu cầu giao lại hoặc chuyển hoàn theo điều kiện.",
    isTerminal: false,
    allowedNext: ["REDELIVERY_REQUESTED", "IN_TRANSIT", "DELIVERING", "DELIVERED", "RETURNING", "LOST", "DAMAGED", "EXCEPTION"],
  },
  REDELIVERY_REQUESTED: {
    code: "REDELIVERY_REQUESTED",
    label: "Đã yêu cầu giao lại",
    description: "Đã gửi yêu cầu giao lại kiện hàng, đang chờ đơn vị vận chuyển sắp xếp tuyến giao.",
    isTerminal: false,
    allowedNext: ["IN_TRANSIT", "DELIVERING", "DELIVERED", "DELIVERY_FAILED", "RETURNING", "EXCEPTION"],
  },
  RETURNING: {
    code: "RETURNING",
    label: "Đang chuyển hoàn",
    description: "Kiện hàng đang trên đường hoàn trả về cho nhà bán hàng.",
    isTerminal: false,
    allowedNext: ["RETURNED", "REDELIVERY_REQUESTED", "DELIVERED", "LOST", "DAMAGED", "EXCEPTION"],
  },
  RETURNED: {
    code: "RETURNED",
    label: "Đã hoàn hàng về người gửi",
    description: "Kiện hàng đã được hoàn trả về cửa hàng thành công.",
    isTerminal: true,
    allowedNext: [],
  },
  DELIVERED: {
    code: "DELIVERED",
    label: "Giao hàng thành công",
    description: "Kiện hàng đã được giao thành công đến người nhận.",
    isTerminal: true,
    allowedNext: [],
  },
  CANCELLED: {
    code: "CANCELLED",
    label: "Đã hủy vận đơn",
    description: "Vận đơn đã được hủy trên hệ thống vận chuyển.",
    isTerminal: true,
    allowedNext: [],
  },
  LOST: {
    code: "LOST",
    label: "Hàng thất lạc",
    description: "Kiện hàng bị thất lạc trong quá trình vận chuyển.",
    isTerminal: true,
    allowedNext: [],
  },
  DAMAGED: {
    code: "DAMAGED",
    label: "Hàng hư hỏng",
    description: "Kiện hàng gặp sự cố hư hỏng trong quá trình vận chuyển.",
    isTerminal: true,
    allowedNext: [],
  },
  EXCEPTION: {
    code: "EXCEPTION",
    label: "Trạng thái ngoại lệ cần xử lý",
    description: "Phát sinh sự cố bất thường trong quá trình vận chuyển, cần kiểm tra xử lý.",
    isTerminal: false,
    allowedNext: ["IN_TRANSIT", "DELIVERING", "DELIVERED", "DELIVERY_FAILED", "RETURNING", "RETURNED", "LOST", "DAMAGED", "CANCELLED"],
  },
};

/**
 * Ánh xạ trực tiếp trạng thái thực tế từ GHN Sandbox API sang trạng thái nghiệp vụ UTE Express.
 * Không tự tạo thêm mã GHN không có trong tài liệu GHN.
 */
export const GHN_TO_UTE_STATUS_MAP = {
  ready_to_pick: UTE_STATES.AWAITING_PICKUP,
  picking: UTE_STATES.PICKING_UP,
  money_collect_picking: UTE_STATES.PICKING_UP,
  picked: UTE_STATES.PICKED_UP,
  storing: UTE_STATES.IN_TRANSIT,
  transporting: UTE_STATES.IN_TRANSIT,
  sorting: UTE_STATES.IN_TRANSIT,
  delivering: UTE_STATES.DELIVERING,
  money_collect_delivering: UTE_STATES.DELIVERING,
  delivered: UTE_STATES.DELIVERED,
  delivery_fail: UTE_STATES.DELIVERY_FAILED,
  waiting_to_return: UTE_STATES.RETURNING,
  return: UTE_STATES.RETURNING,
  return_transporting: UTE_STATES.RETURNING,
  return_sorting: UTE_STATES.RETURNING,
  returning: UTE_STATES.RETURNING,
  returned: UTE_STATES.RETURNED,
  cancel: UTE_STATES.CANCELLED,
  lost: UTE_STATES.LOST,
  damage: UTE_STATES.DAMAGED,
  exception: UTE_STATES.EXCEPTION,
};

const LEGACY_STATUS_ALIAS = {
  PENDING_PICKUP: UTE_STATES.AWAITING_PICKUP,
  READY_FOR_PICKUP: UTE_STATES.AWAITING_PICKUP,
  OUT_FOR_DELIVERY: UTE_STATES.DELIVERING,
  FAILED: UTE_STATES.DELIVERY_FAILED,
  RETURN_PENDING: UTE_STATES.RETURNING,
};

export const normalizeUteState = (rawStatus) => {
  if (!rawStatus) return UTE_STATES.WAITING_FOR_PACKING;
  const upper = String(rawStatus).trim().toUpperCase();
  if (UTE_STATE_DEFINITIONS[upper]) return upper;
  if (LEGACY_STATUS_ALIAS[upper]) return LEGACY_STATUS_ALIAS[upper];
  const lower = String(rawStatus).trim().toLowerCase();
  if (GHN_TO_UTE_STATUS_MAP[lower]) return GHN_TO_UTE_STATUS_MAP[lower];
  return UTE_STATES.EXCEPTION;
};

export const mapGhnStatusToUteState = (ghnStatus) => {
  const key = String(ghnStatus || "").trim().toLowerCase();
  return GHN_TO_UTE_STATUS_MAP[key] || UTE_STATES.EXCEPTION;
};

export const getUteStateMeta = (status) => {
  const normalized = normalizeUteState(status);
  return UTE_STATE_DEFINITIONS[normalized] || UTE_STATE_DEFINITIONS.EXCEPTION;
};

export const mapUteStateToShopOrderStatus = (uteState) => {
  switch (normalizeUteState(uteState)) {
    case UTE_STATES.WAITING_FOR_PACKING:
      return "PREPARING";
    case UTE_STATES.DELIVERED:
      return "DELIVERED";
    case UTE_STATES.DELIVERY_FAILED:
      return "FAILED";
    case UTE_STATES.RETURNING:
      return "RETURN_PENDING";
    case UTE_STATES.RETURNED:
      return "RETURNED";
    case UTE_STATES.CANCELLED:
      return "CANCELLED";
    default:
      return "SHIPPING";
  }
};

/**
 * Kiểm tra điều kiện chuyển trạng thái hợp lệ & chống sự kiện cũ ghi đè trạng thái mới.
 */
export const evaluateStateTransition = ({
  currentState,
  nextState,
  eventTime = null,
  lastEventAt = null,
}) => {
  const curr = normalizeUteState(currentState);
  const next = normalizeUteState(nextState);
  const currDef = getUteStateMeta(curr);

  if (eventTime && lastEventAt) {
    const incomingMs = new Date(eventTime).getTime();
    const lastMs = new Date(lastEventAt).getTime();
    if (Number.isFinite(incomingMs) && Number.isFinite(lastMs) && incomingMs < lastMs) {
      return {
        allowed: false,
        reason: "STALE_EVENT",
        currentState: curr,
        nextState: next,
      };
    }
  }

  if (curr === next) {
    return { allowed: true, reason: "SAME_STATE", currentState: curr, nextState: next };
  }

  if (currDef.isTerminal) {
    return {
      allowed: false,
      reason: "TERMINAL_STATE_LOCKED",
      currentState: curr,
      nextState: next,
    };
  }

  if (!currDef.allowedNext.includes(next)) {
    return {
      allowed: false,
      reason: "INVALID_TRANSITION",
      currentState: curr,
      nextState: next,
    };
  }

  return { allowed: true, reason: "VALID_TRANSITION", currentState: curr, nextState: next };
};
