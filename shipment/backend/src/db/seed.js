import "dotenv/config";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sequelize from "./sequelize.js";
import { Agent } from "./models.js";
import { migrate } from "./migrate.js";

export async function seed() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo seed is disabled in production.");
  }
  await migrate();
  const demoSecret = process.env.DEMO_SHIPPER_PASSWORD || crypto.randomBytes(12).toString("base64url");
  const passwordHash = await bcrypt.hash(demoSecret, 12);
  const agents = [
    { email: "shipper01@ute-express.local", phone: "0900000001", fullName: "Nguyễn Văn An", serviceAreas: [] },
  ];

  // Chỉ giữ 1 tài khoản demo duy nhất cho UTE Express
  await Agent.destroy({
    where: {
      email: ["shipper02@ute-express.local", "shipper03@ute-express.local"],
    },
  }).catch(async () => {
    await Agent.update(
      { accountStatus: "INACTIVE", availability: "OFFLINE" },
      { where: { email: ["shipper02@ute-express.local", "shipper03@ute-express.local"] } }
    );
  });

  for (const agent of agents) {
    const [record, created] = await Agent.findOrCreate({
      where: { email: agent.email },
      defaults: {
        ...agent,
        passwordHash,
        role: "SHIPPER",
        accountStatus: "ACTIVE",
        availability: "AVAILABLE",
      },
    });
    if (!created) {
      await record.update({
        serviceAreas: agent.serviceAreas,
        accountStatus: "ACTIVE",
        availability: "AVAILABLE",
      });
    }
  }
  console.log(`Seeded ${agents.length} UTE Express demo shipper account.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  seed()
    .then(() => sequelize.close())
    .catch(async (error) => {
      console.error("UTE Express seed failed:", error);
      await sequelize.close();
      process.exitCode = 1;
    });
}
