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
  digest: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  pairedAt: Date,
  lastSeenAt: Date,
}, { timestamps: true });
deviceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Detection = mongoose.model("PaymentDetection", detectionSchema);
export const PaymentDevice = mongoose.model("PaymentDevice", deviceSchema);
