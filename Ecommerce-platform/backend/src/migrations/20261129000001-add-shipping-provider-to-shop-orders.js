export async function up(queryInterface, Sequelize) {
  const tableDesc = await queryInterface.describeTable("shop_orders");
  if (!tableDesc.shipping_provider) {
    await queryInterface.addColumn("shop_orders", "shipping_provider", {
      type: Sequelize.ENUM("UTE_EXPRESS", "GHN"),
      allowNull: false,
      defaultValue: "UTE_EXPRESS",
      after: "shop_order_code",
    });
  }
}

export async function down(queryInterface) {
  const tableDesc = await queryInterface.describeTable("shop_orders");
  if (tableDesc.shipping_provider) {
    await queryInterface.removeColumn("shop_orders", "shipping_provider");
  }
}
