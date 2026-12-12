import bcrypt from "bcryptjs";
import sharp from "sharp";
import User from "../models/userModel.js";
import Category from "../models/categoryModel.js";
import { uploadToCloudinary } from "../configs/cloudinary.js";
import { validEntryZone } from "../services/entryParsing.js";
import { receiptFormat } from "../services/receiptOcr.js";
import { accountName, canVerifyPassword, clearReset, passwordHelp, publicUser, strongPassword } from "../services/accountSecurity.js";
import { requireId } from "../services/bills.js";
import { CURRENCIES, endpoint, httpError } from "../utils/ledger.js";
import { sessionCookieOptions } from "../configs/token.js";

let avatarWorkers = 0;
async function prepareAvatar(buffer) {
  if (!receiptFormat(buffer)) throw httpError(415, "Choose a JPEG, PNG, or WebP profile image.");
  const options = { limitInputPixels: 4_000_000, failOn: "warning" };
  try {
    const input = sharp(buffer, options);
    if (((await input.metadata()).pages || 1) > 1) throw Error("Animated image");
    return await input.autoOrient().resize(512, 512, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw httpError(422, "The profile image could not be decoded safely.");
  }
}

export const updateProfile = endpoint(async (req, res) => {
  const { name, currency, timezone } = req.body || {};
  const updates = {};
  if (name !== undefined) {
    if (!accountName(name)) throw httpError(400, "Provide a name up to 100 characters.");
    updates.name = accountName(name);
  }
  if (currency !== undefined) {
    if (!CURRENCIES.includes(currency)) throw httpError(400, "Invalid account currency.");
    updates.currency = currency;
  }
  if (timezone !== undefined) {
    if (!validEntryZone(timezone)) throw httpError(400, "Choose a valid time zone.");
    updates.timezone = timezone;
  }
  if (req.file) {
    if (avatarWorkers >= 2) throw httpError(503, "Image processing is busy. Try again shortly.");
    avatarWorkers++;
    try { updates.profileImage = await uploadToCloudinary(await prepareAvatar(req.file.buffer)); }
    finally { avatarWorkers--; }
  }
  const user = await User.findByIdAndUpdate(req.userId, { $set: updates }, { returnDocument: "after" });
  res.json({ user: publicUser(user) });
});

export const toggleDarkMode = endpoint(async (req, res) => {
  const darkMode = req.body?.darkMode;
  if (typeof darkMode !== "boolean") throw httpError(400, "Choose a valid theme.");
  const user = await User.findByIdAndUpdate(req.userId, { $set: { darkMode } }, { returnDocument: "after" });
  res.json({ user: publicUser(user) });
});

export const changePassword = endpoint(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!canVerifyPassword(currentPassword)) throw httpError(400, "Provide your current password.");
  if (!strongPassword(newPassword)) throw httpError(400, passwordHelp);
  const user = await User.findById(req.userId).select("password");
  if (!user?.password) throw httpError(400, "This account uses Google sign-in.");
  if (!await bcrypt.compare(currentPassword, user.password)) throw httpError(400, "Current password is incorrect.");
  const password = await bcrypt.hash(newPassword, 10);
  const result = await User.updateOne({ _id: req.userId, password: user.password },
    { $set: { password }, $inc: { sessionVersion: 1 }, $unset: clearReset });
  if (!result.modifiedCount) throw httpError(409, "The password changed. Sign in again.");
  const { maxAge: _maxAge, ...options } = sessionCookieOptions();
  res.clearCookie("token", options).json({ message: "Password changed. Please sign in again." });
});

export const getCategories = endpoint(async (req, res) => {
  const { type } = req.query;
  if (type !== undefined && !["income", "expense"].includes(type)) throw httpError(400, "Choose a valid category type.");
  res.json({ categories: await Category.find({ user: req.userId, ...(type && { type }) }).sort({ name: 1 }) });
});

export const createCategory = endpoint(async (req, res) => {
  const { name, type, icon, color } = req.body || {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 80 || !["income", "expense"].includes(type) ||
    (icon !== undefined && (typeof icon !== "string" || icon.length > 40)) ||
    (color !== undefined && (typeof color !== "string" || !/^#[a-f0-9]{6}$/i.test(color)))) {
    throw httpError(400, "Enter valid category details.");
  }
  res.status(201).json({ category: await Category.create({ user: req.userId, name: name.trim(), type, icon, color }) });
});

export const deleteCategory = endpoint(async (req, res) => {
  const category = await Category.findOne({ _id: requireId(req.params.id), user: req.userId });
  if (!category) throw httpError(404, "Category not found.");
  if (category.isDefault) throw httpError(400, "Cannot delete a default category.");
  await category.deleteOne();
  res.json({ message: "Category deleted." });
});
