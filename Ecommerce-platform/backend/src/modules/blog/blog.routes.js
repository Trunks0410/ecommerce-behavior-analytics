import express from "express";
import axios from "axios";
import { v2 as cloudinary } from "cloudinary";
import blogController from "./blog.controller.js";
import { verifyToken, isManager } from "../../core/middleware/auth.js";
import upload from "../../core/middleware/upload.js";

const extractDirectImageUrl = (rawUrl) => {
  let cleaned = String(rawUrl || "").trim();
  if (!cleaned) return "";
  if (cleaned.startsWith("//")) cleaned = `https:${cleaned}`;
  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname.includes("google.") && parsed.pathname.includes("/imgres")) {
      const imgurl = parsed.searchParams.get("imgurl");
      if (imgurl) return imgurl;
    }
    if (parsed.hostname.includes("google.") && parsed.pathname === "/url") {
      const q = parsed.searchParams.get("q") || parsed.searchParams.get("url");
      if (q) return q;
    }
  } catch {
    // ignore URL parse error, validate below
  }
  return cleaned;
};

const handleUploadFromUrl = async (req, res) => {
  try {
    const targetUrl = extractDirectImageUrl(req.body?.url);
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      return res.status(400).json({ message: "URL hình ảnh không hợp lệ (phải bắt đầu bằng http:// hoặc https://)" });
    }

    const response = await axios.get(targetUrl, {
      responseType: "arraybuffer",
      timeout: 12000,
      maxContentLength: 10 * 1024 * 1024,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "image/*,*/*;q=0.8",
      },
    });

    const contentType = String(response.headers["content-type"] || "").toLowerCase();
    if (!contentType.startsWith("image/")) {
      return res.status(400).json({ message: "Liên kết này không trả về tệp hình ảnh trực tiếp (vui lòng dùng link ảnh trực tiếp)" });
    }

    const uploadResult = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: "ecommerce_platform/blogs", resource_type: "image" },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
      stream.end(Buffer.from(response.data));
    });

    return res.status(200).json({
      message: "Tải ảnh từ URL thành công",
      url: uploadResult.secure_url,
    });
  } catch (error) {
    console.error("Error importing blog image from URL:", error?.message || error);
    return res.status(400).json({
      message: "Không thể tải ảnh từ URL này (link bị chặn hoặc không phải ảnh trực tiếp)",
    });
  }
};

const router = express.Router();

// ---- 1. Public & Community Blog Routes ----
router.get("/blogs", blogController.getBlogs);
router.get("/blogs/:slug", blogController.getBlogBySlug);
router.post("/blogs", verifyToken, blogController.createCommunityBlog);
router.post("/blogs/upload-url", verifyToken, handleUploadFromUrl);
router.post(
  "/blogs/upload",
  verifyToken,
  upload.single("image"),
  (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "Vui lòng chọn ảnh để tải lên" });
      }
      return res.status(200).json({
        message: "Tải ảnh lên thành công",
        url: req.file.path,
      });
    } catch (error) {
      console.error("Error uploading community blog image:", error);
      return res.status(500).json({ message: error.message });
    }
  }
);

// ---- 2. Manager Blog Routes ----
// Đăng ký middleware bảo vệ quyền Manager
router.get("/manager/blogs", verifyToken, isManager, blogController.getManagerBlogs);
router.post("/manager/blogs", verifyToken, isManager, blogController.createBlog);
router.put("/manager/blogs/:id", verifyToken, isManager, blogController.updateBlog);
router.delete("/manager/blogs/:id", verifyToken, isManager, blogController.deleteBlog);

// API upload hình ảnh blog của Manager lên Cloudinary
router.post("/manager/blogs/upload-url", verifyToken, isManager, handleUploadFromUrl);
router.post(
  "/manager/blogs/upload",
  verifyToken,
  isManager,
  upload.single("image"),
  (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "Vui lòng chọn ảnh để tải lên" });
      }
      return res.status(200).json({
        message: "Tải ảnh lên thành công",
        url: req.file.path, // Cloudinary URL
      });
    } catch (error) {
      console.error("Error uploading blog image:", error);
      return res.status(500).json({ message: error.message });
    }
  }
);

export default router;
