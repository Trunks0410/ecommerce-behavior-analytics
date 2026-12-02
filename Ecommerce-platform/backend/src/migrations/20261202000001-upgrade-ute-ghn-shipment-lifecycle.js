export async function up(queryInterface, Sequelize) {
  const shipmentTable = await queryInterface.describeTable("shipments");

  // Chuyển status sang VARCHAR(40) để hỗ trợ đầy đủ 16 trạng thái State Machine + tương thích dữ liệu cũ
  await queryInterface.changeColumn("shipments", "status", {
    type: Sequelize.STRING(40),
    allowNull: false,
    defaultValue: "WAITING_FOR_PACKING",
  });

  const addShipmentCol = async (name, spec) => {
    if (!shipmentTable[name]) {
      await queryInterface.addColumn("shipments", name, spec);
    }
  };

  await addShipmentCol("carrier_code", {
    type: Sequelize.STRING(30),
    allowNull: false,
    defaultValue: "GHN",
  });
  await addShipmentCol("ghn_status", {
    type: Sequelize.STRING(50),
    allowNull: true,
  });
  await addShipmentCol("status_source", {
    type: Sequelize.STRING(30),
    allowNull: false,
    defaultValue: "INTERNAL",
  });
  await addShipmentCol("last_event_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("last_synced_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("last_sync_error", {
    type: Sequelize.STRING(500),
    allowNull: true,
  });
  await addShipmentCol("delivered_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("delivery_proof", {
    type: Sequelize.JSON,
    allowNull: true,
  });
  await addShipmentCol("delivery_failed_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("failure_reason", {
    type: Sequelize.STRING(500),
    allowNull: true,
  });
  await addShipmentCol("delivery_attempts", {
    type: Sequelize.INTEGER,
    allowNull: false,
    defaultValue: 0,
  });
  await addShipmentCol("return_requested_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("returned_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("vendor_return_confirmed_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("cancelled_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });

  // COD & đối soát độc lập
  await addShipmentCol("cod_amount", {
    type: Sequelize.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 0,
  });
  await addShipmentCol("cod_collected_amount", {
    type: Sequelize.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 0,
  });
  await addShipmentCol("cod_remitted_amount", {
    type: Sequelize.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 0,
  });
  await addShipmentCol("cod_pending_amount", {
    type: Sequelize.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 0,
  });
  await addShipmentCol("cod_discrepancy_amount", {
    type: Sequelize.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 0,
  });
  await addShipmentCol("cod_reconciled_at", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addShipmentCol("cod_reconciliation_status", {
    type: Sequelize.STRING(40),
    allowNull: false,
    defaultValue: "PENDING",
  });

  // Cập nhật shipment_histories
  const historyTable = await queryInterface.describeTable("shipment_histories");
  const addHistoryCol = async (name, spec) => {
    if (!historyTable[name]) {
      await queryInterface.addColumn("shipment_histories", name, spec);
    }
  };
  await addHistoryCol("ghn_status", {
    type: Sequelize.STRING(50),
    allowNull: true,
  });
  await addHistoryCol("source", {
    type: Sequelize.STRING(30),
    allowNull: false,
    defaultValue: "INTERNAL",
  });
  await addHistoryCol("description", {
    type: Sequelize.STRING(500),
    allowNull: true,
  });
  await addHistoryCol("event_time", {
    type: Sequelize.DATE,
    allowNull: true,
  });
  await addHistoryCol("idempotency_key", {
    type: Sequelize.STRING(191),
    allowNull: true,
    unique: true,
  });

  // Tạo bảng shipment_webhook_logs để lưu webhook, idempotency và cơ chế retry
  const tables = await queryInterface.showAllTables();
  const normalizedTables = tables.map((t) => (typeof t === "string" ? t : Object.values(t)[0]));
  if (!normalizedTables.includes("shipment_webhook_logs")) {
    await queryInterface.createTable("shipment_webhook_logs", {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      idempotency_key: { type: Sequelize.STRING(191), allowNull: false, unique: true },
      order_code: { type: Sequelize.STRING(100), allowNull: true },
      client_order_code: { type: Sequelize.STRING(100), allowNull: true },
      event_type: { type: Sequelize.STRING(50), allowNull: true },
      ghn_status: { type: Sequelize.STRING(50), allowNull: true },
      event_time: { type: Sequelize.DATE, allowNull: true },
      payload: { type: Sequelize.JSON, allowNull: true },
      status: { type: Sequelize.STRING(30), allowNull: false, defaultValue: "PENDING" },
      retry_count: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      next_retry_at: { type: Sequelize.DATE, allowNull: true },
      error_message: { type: Sequelize.STRING(1000), allowNull: true },
      processed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
    });
  }
}

export async function down(queryInterface) {
  const tables = await queryInterface.showAllTables();
  const normalizedTables = tables.map((t) => (typeof t === "string" ? t : Object.values(t)[0]));
  if (normalizedTables.includes("shipment_webhook_logs")) {
    await queryInterface.dropTable("shipment_webhook_logs");
  }
}
