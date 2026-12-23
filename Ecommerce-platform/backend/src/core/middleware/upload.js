import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import dotenv from "dotenv";

dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_NAME,
  api_key: process.env.CLOUDINARY_KEY,
  api_secret: process.env.CLOUDINARY_SECRET,
});

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: "ecommerce_platform/avatars",
    allowed_formats: ["jpg", "jpeg", "png", "webp", "mp4", "mov", "webm"],
    resource_type: "auto",
  },
});

const chatStorage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: "ecommerce_platform/chats",
    allowed_formats: ["jpg", "jpeg", "png", "webp", "pdf", "doc", "docx", "xls", "xlsx", "txt"],
    resource_type: "auto",
  },
});

const MAX_UPLOAD_SIZE_BYTES = 8_000_000; // Giới hạn 8MB (<= 8,000,000 bytes theo chuẩn Sonar S5693)

const upload = multer({
  storage: storage,
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
});
const uploadChatAttachment = multer({
  storage: chatStorage,
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
});

export { uploadChatAttachment };
export default upload;
