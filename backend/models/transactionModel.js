import mongoose from "mongoose";

const correctionSchema = new mongoose.Schema({
  from: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
  to: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
  merchantKey: String,
  merchant: String,
  at: { type: Date, required: true },
});

const transactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["income", "expense"], required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "USD" },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
    note: { type: String, default: "" },
    tags: { type: [String], default: [] },
    date: { type: Date, default: Date.now },
    merchant: String,
    paymentApp: String,
    source: { type: String, enum: ["manual", "notification", "simulation", "widget"] },
    amountMinor: Number,
    paymentStatus: String,
    reference: String,
    ingestionKey: String,
    entrySource: { type: String, enum: ["receipt", "description"] },
    entryDraftId: { type: String, select: false },
    receiptFingerprint: { type: String, select: false },
    receiptFingerprintClaim: { type: String, select: false },
    widgetFingerprint: { type: String, select: false },
    initialEventId: String,
    categoryReview: { type: String, enum: ["pending", "confirmed", "ignored"] },
    categoryConfidence: Number,
    categorization: {
      source: String,
      confidence: String,
      reason: String,
      version: String,
      globalLabel: String,
      suggestedCategory: { type: mongoose.Schema.Types.ObjectId, ref: "Category" },
      suggestedLabel: String,
      applied: Boolean,
    },
    categoryCorrections: { type: [correctionSchema], default: undefined },
    autoBillSlot: mongoose.Schema.Types.ObjectId,
    billOccurrence: { type: mongoose.Schema.Types.ObjectId, ref: "BillOccurrence" },
    paymentMethod: { type: String, default: "cash" },
  },
  { timestamps: true }
);

transactionSchema.index({ user: 1, date: -1 });
transactionSchema.index({ user: 1, category: 1 });
transactionSchema.index({ user: 1, "categoryCorrections.merchantKey": 1 }, {
  partialFilterExpression: { "categoryCorrections.merchantKey": { $exists: true } },
});

transactionSchema.index({ user: 1, ingestionKey: 1 }, {
  unique: true, partialFilterExpression: { ingestionKey: { $type: "string" } },
});
transactionSchema.index({ user: 1, entryDraftId: 1 }, {
  unique: true, partialFilterExpression: { entryDraftId: { $type: "string" } },
});
transactionSchema.index({ user: 1, receiptFingerprintClaim: 1 }, {
  unique: true, partialFilterExpression: { receiptFingerprintClaim: { $type: "string" } },
});
transactionSchema.index({ user: 1, receiptFingerprint: 1 }, {
  partialFilterExpression: { receiptFingerprint: { $type: "string" } },
});
transactionSchema.index({ user: 1, billOccurrence: 1 });
transactionSchema.index({ user: 1, autoBillSlot: 1 }, {
  unique: true, partialFilterExpression: { autoBillSlot: { $type: "objectId" } },
});

export default mongoose.model("Transaction", transactionSchema);
