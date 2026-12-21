import db from "../../database/models/index.js";

const connectDB = async () => {
  await db.sequelize.authenticate();
  console.log("Connection has been established successfully.");
};

export { connectDB };
