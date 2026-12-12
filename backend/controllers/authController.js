import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { randomBytes, randomInt } from "node:crypto";
import User from "../models/userModel.js";
import Category from "../models/categoryModel.js";
import { genToken, sessionCookieOptions } from "../configs/token.js";
import { sendMail, mailConfigured, otpMailTemplate } from "../configs/Mail.js";
import { accountName, canVerifyPassword, clearReset, emailAddress, passwordHelp, publicUser, resetDigest, strongPassword } from "../services/accountSecurity.js";
import { endpoint, httpError } from "../utils/ledger.js";

const DEFAULT_CATEGORIES = [
  { name: "Salary", type: "income", color: "#22c55e", icon: "briefcase" },
  { name: "Freelance", type: "income", color: "#06b6d4", icon: "laptop" },
  { name: "Investments", type: "income", color: "#8b5cf6", icon: "trending-up" },
  { name: "Food & Dining", type: "expense", color: "#f97316", icon: "utensils" },
  { name: "Transportation", type: "expense", color: "#eab308", icon: "car" },
  { name: "Shopping", type: "expense", color: "#ec4899", icon: "shopping-bag" },
  { name: "Bills & Utilities", type: "expense", color: "#ef4444", icon: "file-text" },
  { name: "Entertainment", type: "expense", color: "#6366f1", icon: "film" },
  { name: "Healthcare", type: "expense", color: "#14b8a6", icon: "heart" },
  { name: "Groceries", type: "expense", color: "#65a30d", icon: "tag" },
  { name: "Education", type: "expense", color: "#0284c7", icon: "tag" },
  { name: "Travel", type: "expense", color: "#0d9488", icon: "tag" },
  { name: "Rent", type: "expense", color: "#7c3aed", icon: "tag" },
  { name: "Subscriptions", type: "expense", color: "#db2777", icon: "tag" },
  { name: "Investments", type: "expense", color: "#4f46e5", icon: "trending-up" },
  { name: "Other", type: "expense", color: "#64748b", icon: "more-horizontal" },
];

const invalidLogin = "Invalid email or password.";
const dummyHash = bcrypt.hashSync(randomBytes(24).toString("hex"), 10);
const googleClient = new OAuth2Client();
let pendingMail = 0;

function authResponse(res, user, status = 200) {
  const token = genToken(user);
  res.set("Cache-Control", "no-store").cookie("token", token, sessionCookieOptions());
  return res.status(status).json({ user: publicUser(user), token });
}

const seedDefaults = (user) => Category.insertMany(DEFAULT_CATEGORIES.map((c) => ({ ...c, user, isDefault: true })));

export const signUp = endpoint(async (req, res) => {
  const body = req.body || {};
  const name = accountName(body.name);
  const email = emailAddress(body.email);
  if (!name || !email) throw httpError(400, "Provide a valid account name and email address.");
  if (!strongPassword(body.password)) throw httpError(400, passwordHelp);
  if (await User.exists({ email })) throw httpError(409, "Email already registered.");
  const user = await User.create({ name, email, password: await bcrypt.hash(body.password, 10), currency: "INR" });
  await seedDefaults(user._id);
  authResponse(res, user, 201);
});

export const login = endpoint(async (req, res) => {
  const { email: input, password } = req.body || {};
  const email = emailAddress(input);
  if (!email || !canVerifyPassword(password)) throw httpError(400, invalidLogin);
  const user = await User.findOne({ email });
  const matches = await bcrypt.compare(password, user?.password || dummyHash);
  if (!user?.password || !matches) throw httpError(400, invalidLogin);
  authResponse(res, user);
});

export const googleAuth = endpoint(async (req, res) => {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw httpError(503, "Google sign-in is not configured.");
  const { credential } = req.body || {};
  if (typeof credential !== "string" || credential.length < 1 || credential.length > 8192) {
    throw httpError(400, "Google credential required.");
  }
  let profile;
  try { profile = (await googleClient.verifyIdToken({ idToken: credential, audience })).getPayload(); }
  catch { throw httpError(401, "Invalid Google credential."); }
  const email = emailAddress(profile?.email);
  if (!profile?.email_verified || typeof profile.sub !== "string" || !profile.sub || !email) {
    throw httpError(401, "Verified Google account required.");
  }
  let user = await User.findOne({ authProvider: "google", googleId: profile.sub });
  if (!user) {
    if (await User.exists({ email })) throw httpError(409, "Sign in using the method you originally registered with.");
    user = await User.create({ name: accountName(profile.name) || email, email, googleId: profile.sub,
      profileImage: profile.picture, authProvider: "google", currency: "INR" });
    await seedDefaults(user._id);
  }
  authResponse(res, user);
});

export const logout = (_req, res) => {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions();
  res.set("Cache-Control", "no-store").clearCookie("token", options);
  res.json({ message: "Logged out successfully." });
};

export const forgotPassword = endpoint(async (req, res) => {
  const email = emailAddress(req.body?.email);
  if (!email) throw httpError(400, "Provide a valid email address.");
  if (!mailConfigured()) throw httpError(503, "Password recovery is not configured.");
  const user = await User.findOne({ email, password: { $type: "string" } }).select("email");
  if (user && pendingMail < 4) {
    const now = Date.now();
    const otp = randomInt(100000, 1000000).toString();
    const digest = resetDigest(user._id, otp);
    pendingMail++;
    try {
      const issued = await User.updateOne({ _id: user._id, $or: [
        { resetRequestedAt: { $exists: false } }, { resetRequestedAt: { $lte: new Date(now - 60000) } },
      ] }, { $set: { resetOtpDigest: digest, resetOtpExpiry: new Date(now + 600000),
        resetOtpAttempts: 0, resetRequestedAt: new Date(now) }, $unset: { resetOtp: "" } });
      if (issued.modifiedCount) {
        void sendMail({ to: user.email, subject: "My Wallet password reset code", html: otpMailTemplate(otp) })
          .catch(async () => {
            console.error("Password recovery delivery failed");
            try { await User.updateOne({ _id: user._id, resetOtpDigest: digest }, { $unset: clearReset }); }
            catch { console.error("Password recovery cleanup failed"); }
          }).finally(() => { pendingMail--; });
      } else pendingMail--;
    } catch (error) { pendingMail--; throw error; }
  }
  res.set("Cache-Control", "no-store").json({ message: "If this account can reset its password, a code will be sent." });
});

export const resetPassword = endpoint(async (req, res) => {
  const { email: input, otp, newPassword } = req.body || {};
  const email = emailAddress(input);
  if (!email || typeof otp !== "string" || !/^\d{6}$/.test(otp)) throw httpError(400, "Invalid or expired code.");
  if (!strongPassword(newPassword)) throw httpError(400, passwordHelp);
  const user = await User.findOne({ email, password: { $type: "string" } }).select("_id");
  if (!user) throw httpError(400, "Invalid or expired code.");
  const scope = { _id: user._id, resetOtpExpiry: { $gt: new Date() }, resetOtpAttempts: { $lt: 5 } };
  const match = { ...scope, resetOtpDigest: resetDigest(user._id, otp) };
  if (!await User.exists(match)) {
    await User.updateOne(scope, { $inc: { resetOtpAttempts: 1 } });
    throw httpError(400, "Invalid or expired code.");
  }
  const password = await bcrypt.hash(newPassword, 10);
  const saved = await User.updateOne({ ...match, resetOtpExpiry: { $gt: new Date() } },
    { $set: { password }, $unset: clearReset, $inc: { sessionVersion: 1 } });
  if (!saved.modifiedCount) throw httpError(400, "Invalid or expired code.");
  res.set("Cache-Control", "no-store").json({ message: "Password reset successful. Please log in." });
});

export const getCurrentUser = (req, res) => res.json({ user: publicUser(req.user) });
