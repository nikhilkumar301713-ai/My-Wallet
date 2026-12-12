import { createHmac } from "node:crypto";

export const canVerifyPassword = (value) => typeof value === "string" && value.length > 0 && Buffer.byteLength(value) <= 72;
export const strongPassword = (value) => canVerifyPassword(value) && [...value].length >= 8;
export const passwordHelp = "Use at least 8 characters and at most 72 UTF-8 bytes.";
export const emailAddress = (value) => typeof value === "string" && value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim() : null;
export const accountName = (value) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100 ? value.trim() : null;

export function resetDigest(userId, code) {
  return createHmac("sha256", process.env.JWT_SECRET).update("wallet-reset:" + userId + ":" + code).digest("hex");
}

export function publicUser(user) {
  if (!user) return null;
  const data = typeof user.toObject === "function" ? user.toObject() : user;
  const { _id, name, email, profileImage, authProvider, timezone, currency, statementPreferences, darkMode, createdAt, updatedAt } = data;
  return { _id, name, email, profileImage, authProvider, timezone, currency, statementPreferences, darkMode, createdAt, updatedAt };
}

export const clearReset = { resetOtp: "", resetOtpDigest: "", resetOtpExpiry: "", resetOtpAttempts: "", resetRequestedAt: "" };
