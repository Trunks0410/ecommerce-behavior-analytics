import { Model } from "sequelize";

export default (sequelize, DataTypes) => {
  class Shipment extends Model {
    static associate(models) {
      Shipment.belongsTo(models.ShopOrder, { foreignKey: "shop_order_id", as: "shopOrder" });
      Shipment.belongsTo(models.User, { foreignKey: "shipper_id", as: "shipper" });
      Shipment.hasMany(models.ShipmentHistory, { foreignKey: "shipment_id", as: "histories" });
    }
  }

  Shipment.init(
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      shop_order_id: { type: DataTypes.BIGINT, allowNull: false },
      shipper_id: { type: DataTypes.BIGINT, allowNull: true },
      tracking_number: { type: DataTypes.STRING(100), allowNull: true, unique: true },
      status: {
        type: DataTypes.STRING(40),
        allowNull: false,
        defaultValue: "WAITING_FOR_PACKING",
      },
      carrier_code: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "GHN" },
      ghn_status: { type: DataTypes.STRING(50), allowNull: true },
      status_source: { type: DataTypes.STRING(30), allowNull: false, defaultValue: "INTERNAL" },
      last_event_at: { type: DataTypes.DATE, allowNull: true },
      last_synced_at: { type: DataTypes.DATE, allowNull: true },
      last_sync_error: { type: DataTypes.STRING(500), allowNull: true },
      shipping_fee: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0 },
      estimated_delivery_date: { type: DataTypes.DATE, allowNull: true },
      delivered_at: { type: DataTypes.DATE, allowNull: true },
      delivery_proof: { type: DataTypes.JSON, allowNull: true },
      delivery_failed_at: { type: DataTypes.DATE, allowNull: true },
      failure_reason: { type: DataTypes.STRING(500), allowNull: true },
      delivery_attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      return_requested_at: { type: DataTypes.DATE, allowNull: true },
      returned_at: { type: DataTypes.DATE, allowNull: true },
      vendor_return_confirmed_at: { type: DataTypes.DATE, allowNull: true },
      cancelled_at: { type: DataTypes.DATE, allowNull: true },
      cod_amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      cod_collected_amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      cod_remitted_amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      cod_pending_amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      cod_discrepancy_amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      cod_reconciled_at: { type: DataTypes.DATE, allowNull: true },
      cod_reconciliation_status: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "PENDING" },
    },
    {
      sequelize,
      modelName: "Shipment",
      tableName: "shipments",
      createdAt: "created_at",
      updatedAt: "updated_at",
    }
  );

  return Shipment;
};
