import { verifyToken } from "../configs/token.js";
import User from "../models/userModel.js";

const unauthorized = (res) => res.status(401).json({ message: "Invalid or expired session. Please sign in." });

export default async function isAuth(req, res, next) {
  const authorization = req.get("Authorization");
  const token = authorization ? authorization.match(/^Bearer ([A-Za-z0-9._-]{1,2048})$/)?.[1] : req.cookies?.token;
  if (typeof token !== "string" || token.length > 2048) return unauthorized(res);
  let decoded;
  try { decoded = verifyToken(token); } catch { return unauthorized(res); }
  if (!decoded || typeof decoded.userId !== "string" || !/^[0-9a-f]{24}$/i.test(decoded.userId) ||
    !Number.isSafeInteger(decoded.version) || decoded.version < 0) return unauthorized(res);
  try {
    const user = await User.findById(decoded.userId).select("-password -resetOtp -resetOtpDigest -resetOtpExpiry -resetOtpAttempts -resetRequestedAt");
    if (!user || (user.sessionVersion ?? 0) !== decoded.version) return unauthorized(res);
    req.user = user;
    req.userId = user._id;
    res.set("Cache-Control", "no-store");
    next();
  } catch (error) { next(error); }
}
