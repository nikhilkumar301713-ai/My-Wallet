import mongoose from "mongoose";

const detectionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  eventId: { type: String, required: true },
  app: String,
  status: String,
  outcome: String,
  simulated: Boolean,
  observedAt: Date,
  transaction: { type: mongoose.Schema.Types.ObjectId, ref: "Transaction" },
}, { timestamps: true });
detectionSchema.index({ user: 1, eventId: 1 }, { unique: true });
detectionSchema.index({ user: 1, observedAt: -1 });

const deviceSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  digest: { type: String, required: true, unique: true, select: false },
  sessionVersion: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  pairedAt: Date,
  lastSeenAt: Date,
}, { timestamps: true });
deviceSchema.index({ user: 1, sessionVersion: 1, expiresAt: 1 });
deviceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Detection = mongoose.model("PaymentDetection", detectionSchema);
export const PaymentDevice = mongoose.model("PaymentDevice", deviceSchema);
