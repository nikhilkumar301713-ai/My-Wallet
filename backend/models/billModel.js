import mongoose from "mongoose";

export const intervals = ["once", "weekly", "monthly", "quarterly", "annual", "custom"];
export const billCategories = ["Electricity", "Water", "Rent", "Internet", "Mobile recharge",
  "Credit card", "EMI", "Insurance", "Subscription", "Other"];
const billSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  name: { type: String, required: true },
  merchant: String,
  merchantKey: String,
  category: { type: String, enum: billCategories, required: true },
  currency: { type: String, required: true },
  expectedMinor: { type: Number, required: true },
  startDue: { type: String, required: true },
  recurrence: { type: String, enum: intervals, required: true },
  customDays: Number,
  reminderOffsets: [Number],
  predictionKey: String,
  identity: String,
  archivedAt: Date,
}, { timestamps: true });
billSchema.index({ user: 1, predictionKey: 1 }, { unique: true, sparse: false,
  partialFilterExpression: { predictionKey: { $type: "string" } } });

billSchema.index({ user: 1, identity: 1 }, { unique: true,
  partialFilterExpression: { identity: { $type: "string" } } });

const occurrenceSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  bill: { type: mongoose.Schema.Types.ObjectId, required: true },
  due: { type: String, required: true },
  manualPaidMinor: { type: Number, default: 0 },
  expectedMinor: { type: Number, required: true },
  currency: { type: String, required: true },
  voided: { type: Boolean, default: false },
}, { timestamps: true });
occurrenceSchema.index({ bill: 1, due: 1 }, { unique: true });
occurrenceSchema.index({ user: 1, due: 1 });

export const Bill = mongoose.model("Bill", billSchema);
export const Occurrence = mongoose.model("BillOccurrence", occurrenceSchema);
