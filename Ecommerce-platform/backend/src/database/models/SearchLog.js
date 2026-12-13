import { Model } from "sequelize";

export default (sequelize, DataTypes) => {
  class SearchLog extends Model {
    static associate(models) {
      SearchLog.belongsTo(models.User, { foreignKey: "user_id", as: "user" });
      SearchLog.belongsTo(models.Category, { foreignKey: "matched_category_id", as: "matchedCategory" });
    }
  }

  SearchLog.init(
    {
      id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
      user_id: { type: DataTypes.BIGINT, allowNull: true },
      query: { type: DataTypes.STRING(255), allowNull: false },
      normalized_query: { type: DataTypes.STRING(255), allowNull: false },
      matched_category_id: { type: DataTypes.BIGINT, allowNull: true },
      result_count: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      searched_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    },
    {
      sequelize,
      modelName: "SearchLog",
      tableName: "search_logs",
      timestamps: false,
    }
  );

  return SearchLog;
};
