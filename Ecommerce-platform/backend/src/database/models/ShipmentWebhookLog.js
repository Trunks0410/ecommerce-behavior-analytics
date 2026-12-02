import { Model } from "sequelize";

export default (sequelize, DataTypes) => {
  class ShipmentWebhookLog extends Model {}

  ShipmentWebhookLog.init(
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      idempotency_key: { type: DataTypes.STRING(191), allowNull: false, unique: true },
      order_code: { type: DataTypes.STRING(100), allowNull: true },
      client_order_code: { type: DataTypes.STRING(100), allowNull: true },
      event_type: { type: DataTypes.STRING(50), allowNull: true },
      ghn_status: { type: DataTypes.STRING(50), allowNull: true },
      event_time: { type: DataTypes.DATE, allowNull: true },
      payload: { type: DataTypes.JSON, allowNull: true },
      status: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "PENDING" },
      retry_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      next_retry_at: { type: DataTypes.DATE, allowNull: true },
      error_message: { type: DataTypes.STRING(1000), allowNull: true },
      processed_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: "ShipmentWebhookLog",
      tableName: "shipment_webhook_logs",
      createdAt: "created_at",
      updatedAt: false,
    }
  );

  return ShipmentWebhookLog;
};
