import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String }, // not required for OAuth users
    profileImage: { type: String, default: "" },
    authProvider: { type: String, enum: ["local", "google"], default: "local" },
    googleId: { type: String },
    timezone: { type: String, default: "Asia/Kolkata" },
    currency: { type: String, default: "USD" }, // preferred display currency
    statementPreferences: {
      enabled: { type: Boolean, default: true },
      notify: { type: Boolean, default: true },
    },
    darkMode: { type: Boolean, default: false },
    sessionVersion: { type: Number, default: 0 },
    resetOtp: { type: String }, // legacy value removed when a new challenge is issued
    resetOtpDigest: { type: String },
    resetOtpAttempts: { type: Number },
    resetRequestedAt: { type: Date },
    resetOtpExpiry: { type: Date },
  },
  { timestamps: true }
);

userSchema.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: "string" } } });

export default mongoose.model("User", userSchema);
