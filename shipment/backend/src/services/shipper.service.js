import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Op } from "sequelize";
import { Agent, Shipment } from "../db/models.js";
import { ServiceError } from "../domain/errors.js";
import { listShipments, updateAgentAvailability } from "./shipment.service.js";
import { fetchPortalOrders } from "./mainPlatform.service.js";

const getAccessTokenSecret = () => {
  const secret = process.env.ACCESS_TOKEN_SECRET;
  if (!secret || secret.length < 32) {
    throw new ServiceError(500, "AUTH_CONFIGURATION_ERROR", "ACCESS_TOKEN_SECRET must contain at least 32 characters.");
  }
  return secret;
};

const toPublicAgent = (agent) => ({
  id: agent.id,
  email: agent.email,
  phone: agent.phone,
  role: agent.role,
  role_label: "Quản trị viên vận hành",
  full_name: agent.fullName,
  avatar_url: agent.avatarUrl,
  operating_areas: agent.serviceAreas || [],
  availability: agent.availability,
  rating: Number(agent.rating),
  completed_deliveries: agent.completedDeliveries,
});

export async function login(emailOrPhone, password) {
  if (typeof emailOrPhone !== "string" || typeof password !== "string" || !password) {
    throw new ServiceError(400, "VALIDATION_FAILED", "Vui lòng nhập email/số điện thoại và mật khẩu.");
  }
  const agent = await Agent.findOne({
    where: { [Op.or]: [{ email: emailOrPhone.trim().toLowerCase() }, { phone: emailOrPhone.trim() }] },
  });
  if (!agent || agent.accountStatus !== "ACTIVE" || !(await bcrypt.compare(password, agent.passwordHash))) {
    throw new ServiceError(401, "INVALID_CREDENTIALS", "Thông tin đăng nhập không chính xác hoặc tài khoản đã bị khóa.");
  }

  const accessToken = jwt.sign(
    { id: agent.id, role: agent.role },
    getAccessTokenSecret(),
    { expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "8h", issuer: "ute-express" },
  );
  return { user: toPublicAgent(agent), accessToken };
}

export async function getProfile(agentId) {
  const agent = await Agent.findByPk(agentId);
  if (!agent || agent.accountStatus !== "ACTIVE") throw new ServiceError(404, "AGENT_NOT_FOUND", "Không tìm thấy tài khoản.");
  return toPublicAgent(agent);
}

export async function updateProfile(agentId, input) {
  const agent = await Agent.findByPk(agentId);
  if (!agent || agent.accountStatus !== "ACTIVE") throw new ServiceError(404, "AGENT_NOT_FOUND", "Không tìm thấy tài khoản.");

  const updates = {};
  if (input.full_name !== undefined) {
    if (typeof input.full_name !== "string" || !input.full_name.trim() || input.full_name.trim().length > 160) {
      throw new ServiceError(400, "VALIDATION_FAILED", "Tên hiển thị không hợp lệ.");
    }
    updates.fullName = input.full_name.trim();
  }
  if (input.phone !== undefined) {
    if (typeof input.phone !== "string" || input.phone.length > 30) {
      throw new ServiceError(400, "VALIDATION_FAILED", "Số điện thoại không hợp lệ.");
    }
    updates.phone = input.phone.trim() || null;
  }
  if (input.avatar_url !== undefined) {
    if (input.avatar_url !== null && (typeof input.avatar_url !== "string" || input.avatar_url.length > 1000)) {
      throw new ServiceError(400, "VALIDATION_FAILED", "Ảnh đại diện không hợp lệ.");
    }
    updates.avatarUrl = input.avatar_url || null;
  }
  if (input.operating_areas !== undefined) {
    if (!Array.isArray(input.operating_areas) || input.operating_areas.some((area) => typeof area !== "string" || area.length > 120)) {
      throw new ServiceError(400, "VALIDATION_FAILED", "Khu vực hoạt động không hợp lệ.");
    }
    updates.serviceAreas = [...new Set(input.operating_areas.map((area) => area.trim()).filter(Boolean))];
  }
  if (input.availability !== undefined) {
    const updated = await updateAgentAvailability(agentId, input.availability);
    return toPublicAgent(updated);
  }
  await agent.update(updates);
  return toPublicAgent(agent);
}

export async function getShipperShipments(_agentId, { page, limit, status, search } = {}) {
  return fetchPortalOrders({ page, limit, status, search });
}

export async function getCollectedCOD(_agentId) {
  const data = await fetchPortalOrders({ limit: 200, status: "DELIVERED" });
  return (data?.orders || [])
    .filter((o) => o.parentOrder?.payment_method === "COD")
    .map((o) => ({
      id: o.id,
      trackingNumber: o.shipment?.tracking_number,
      orderReference: o.shop_order_code,
      codAmount: o.cod_amount_collected || o.final_amount,
      deliveredAt: o.updated_at,
    }));
}
