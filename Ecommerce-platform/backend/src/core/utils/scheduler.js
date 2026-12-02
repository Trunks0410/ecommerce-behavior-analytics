import cron from "node-cron";
import orderService from "../services/orderService.js";
import coPurchaseService from "../../modules/product/coPurchase.service.js";
import gnnSyncService from "../../modules/product/gnnSync.service.js";
import {
  syncPendingGhnShipments,
  retryFailedWebhooks,
} from "../../modules/shipment/shipment.controller.js";

// Khởi chạy các cron jobs trong một worker độc lập
export const startCronJobs = () => {
  console.log("Starting background cron jobs...");

  // Auto-complete delivered orders & sync pending UTE Express (GHN) shipments every 5 minutes
  cron.schedule("*/5 * * * *", () => {
    console.log("Running auto-completion check for delivered orders...");
    orderService.autoCompleteDeliveredOrders();
    syncPendingGhnShipments().catch((err) => {
      console.error("Periodic shipment sync failed:", err.message);
    });
    retryFailedWebhooks().catch((err) => {
      console.error("Webhook retry job failed:", err.message);
    });
  });

  // Daily 02:00 AM Co-Purchase Matrix batch job -> sync to analyze-server
  cron.schedule("0 2 * * *", () => {
    console.log("Running nightly Co-Purchase matrix calculation & sync...");
    coPurchaseService.syncCoPurchaseMatrix().catch((err) => {
      console.error("Nightly Co-Purchase sync failed:", err.message);
    });
  });

  // Daily 02:30 AM GNN (LightGCN + Fraud Cluster Detection) sync -> hot-reload RAM
  cron.schedule("30 2 * * *", () => {
    console.log("Running nightly GNN graph sync & LightGCN propagation...");
    gnnSyncService.syncGnnGraph().catch((err) => {
      console.error("Nightly GNN sync failed:", err.message);
    });
  });
};
