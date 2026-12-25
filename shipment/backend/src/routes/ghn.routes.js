import express from "express";
import { verifyServiceKey } from "../middleware/auth.js";
import {
  getGhnProvinces,
  getGhnDistricts,
  getGhnWards,
  resolveGhnAddress,
  calculateGhnFeeDetail,
  calculateGhnFee,
  getGhnAvailableServices,
  getGhnLeadtime,
  previewGhnShipment,
  createGhnShipment,
  getGhnOrderDetail,
  getGhnOrderDetailByClientCode,
  printGhnOrderUrl,
  cancelGhnOrders,
  deliveryAgainGhnOrders,
  returnGhnOrders,
} from "../services/ghn.service.js";

const router = express.Router();

// Toàn bộ endpoint GHN proxy đều yêu cầu khóa dịch vụ nội bộ từ Ecommerce backend
router.use(verifyServiceKey);

const handle = (fn) => async (req, res) => {
  try {
    const data = await fn(req);
    return res.status(200).json({ message: "Success", data });
  } catch (error) {
    const status = error.statusCode || error.response?.status || 502;
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      message: error.message || "GHN service error",
    });
  }
};

router.get("/provinces", handle(() => getGhnProvinces()));
router.post("/districts", handle((req) => getGhnDistricts(req.body?.provinceId)));
router.post("/wards", handle((req) => getGhnWards(req.body?.districtId)));
router.post("/resolve-address", handle((req) => resolveGhnAddress(req.body || {})));
router.post("/fee-detail", handle((req) => calculateGhnFeeDetail(req.body || {})));
router.post("/fee", handle((req) => calculateGhnFee(req.body || {})));
router.post("/available-services", handle((req) => getGhnAvailableServices(req.body || {})));
router.post("/leadtime", handle((req) => getGhnLeadtime(req.body || {})));
router.post("/preview", handle((req) => previewGhnShipment(req.body || {})));
router.post("/orders", handle((req) => createGhnShipment(req.body || {})));
router.post("/orders/detail", handle((req) => getGhnOrderDetail(req.body?.orderCode)));
router.post("/orders/detail-by-client-code", handle((req) => getGhnOrderDetailByClientCode(req.body?.clientOrderCode)));
router.post("/orders/print-url", handle((req) => printGhnOrderUrl(req.body?.orderCodes, req.body?.paperSize)));
router.post("/orders/cancel", handle((req) => cancelGhnOrders(req.body?.orderCodes)));
router.post("/orders/delivery-again", handle((req) => deliveryAgainGhnOrders(req.body?.orderCodes)));
router.post("/orders/return", handle((req) => returnGhnOrders(req.body?.orderCodes)));

export default router;
