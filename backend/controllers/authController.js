import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { randomInt } from "node:crypto";
import User from "../models/userModel.js";
import Category from "../models/categoryModel.js";
import { genToken } from "../configs/token.js";
import { sendMail, otpMailTemplate } from "../configs/Mail.js";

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

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

const isEmailString = (email) => typeof email === "string" && email.length <= 254 && Boolean(email.trim());

export const signUp = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !isEmailString(email) || !password) {
      return res.status(400).json({ message: "All fields are required." });
    }
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ message: "Email already registered." });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email, password: hashedPassword, currency: "INR" });

    await Category.insertMany(
      DEFAULT_CATEGORIES.map((c) => ({ ...c, user: user._id, isDefault: true }))
    );

    const token = genToken(user._id);
    res.cookie("token", token, cookieOptions);

    const { password: _pw, resetOtp: _otp, resetOtpExpiry: _expiry, ...userData } = user._doc;
    res.status(201).json({ user: userData, token });
  } catch (error) {
    res.status(500).json({ message: "Sign up failed.", error: error.message });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!isEmailString(email)) return res.status(400).json({ message: "Invalid email or password." });
    const user = await User.findOne({ email });
    if (!user || !user.password) {
      return res.status(400).json({ message: "Invalid email or password." });
    }
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid email or password." });
    }
    const token = genToken(user._id);
    res.cookie("token", token, cookieOptions);

    const { password: _pw, resetOtp: _otp, resetOtpExpiry: _expiry, ...userData } = user._doc;
    res.status(200).json({ user: userData, token });
  } catch (error) {
    res.status(500).json({ message: "Login failed.", error: error.message });
  }
};

const googleClient = new OAuth2Client();

export const googleAuth = async (req, res) => {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) return res.status(503).json({ message: "Google sign-in is not configured." });
  if (typeof req.body.credential !== "string") return res.status(400).json({ message: "Google credential required." });
  let profile;
  try {
    profile = (await googleClient.verifyIdToken({ idToken: req.body.credential, audience })).getPayload();
  } catch {
    return res.status(401).json({ message: "Invalid Google credential." });
  }
  if (!profile.email_verified || !profile.sub || !profile.email) {
    return res.status(401).json({ message: "Verified Google account required." });
  }
  try {
    let user = await User.findOne({ authProvider: "google", googleId: profile.sub });
    if (!user) {
      if (await User.exists({ email: profile.email })) {
        return res.status(409).json({ message: "Sign in using the method you originally registered with." });
      }
      user = await User.create({ name: profile.name || profile.email, email: profile.email,
        googleId: profile.sub, profileImage: profile.picture, authProvider: "google", currency: "INR" });
      await Category.insertMany(DEFAULT_CATEGORIES.map((c) => ({ ...c, user: user._id, isDefault: true })));
    }
    const token = genToken(user._id);
    res.cookie("token", token, cookieOptions);
    const { password: _pw, resetOtp: _otp, resetOtpExpiry: _expiry, ...userData } = user.toObject();
    return res.json({ user: userData, token });
  } catch {
    return res.status(500).json({ message: "Google sign-in failed." });
  }
};

export const logout = async (req, res) => {
  const { maxAge: _maxAge, ...options } = cookieOptions;
  res.clearCookie("token", options);
  res.status(200).json({ message: "Logged out successfully." });
};

export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!isEmailString(email)) return res.status(400).json({ message: "Provide a valid email address." });
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "No account found with this email." });
    }
    const otp = randomInt(100000, 1000000).toString();
    user.resetOtp = otp;
    user.resetOtpExpiry = Date.now() + 10 * 60 * 1000;
    await user.save();

    await sendMail({
      to: user.email,
      subject: "MyWallet - Password Reset OTP",
      html: otpMailTemplate(otp),
    });

    res.status(200).json({ message: "OTP sent to your email." });
  } catch (error) {
    res.status(500).json({ message: "Failed to send OTP.", error: error.message });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!isEmailString(email)) return res.status(400).json({ message: "Provide a valid email address." });
    const user = await User.findOne({ email });
    if (!user || user.resetOtp !== otp || user.resetOtpExpiry < Date.now()) {
      return res.status(400).json({ message: "Invalid or expired OTP." });
    }
    user.password = await bcrypt.hash(newPassword, 10);
    user.resetOtp = undefined;
    user.resetOtpExpiry = undefined;
    await user.save();
    res.status(200).json({ message: "Password reset successful. Please log in." });
  } catch (error) {
    res.status(500).json({ message: "Failed to reset password.", error: error.message });
  }
};

export const getCurrentUser = async (req, res) => {
  res.status(200).json({ user: req.user });
};
