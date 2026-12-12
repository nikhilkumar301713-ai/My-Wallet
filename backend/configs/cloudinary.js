import { v2 as cloudinary } from "cloudinary";
import { httpError } from "../utils/ledger.js";

const cloudinaryConnect = () => {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
};

export const uploadToCloudinary = async (image) => {
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    throw httpError(503, "Profile image storage is not configured.");
  }
  return new Promise((resolve, reject) => {
    const fail = () => reject(httpError(502, "Profile image could not be saved."));
    const stream = cloudinary.uploader.upload_stream({ folder: "mywallet/profiles", resource_type: "image", timeout: 10000 },
      (error, result) => error || !result?.secure_url ? fail() : resolve(result.secure_url));
    stream.on("error", fail);
    stream.end(image);
  });
};

export default cloudinaryConnect;
