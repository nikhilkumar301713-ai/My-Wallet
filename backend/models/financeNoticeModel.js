import mongoose from "mongoose";

const noticeSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  key: { type: String, required: true },
  kind: { type: String, enum: ["bill", "statement"], required: true },
  text: String,
  statementMonth: String,
  read: { type: Boolean, default: false },
}, { timestamps: true });
noticeSchema.index({ user: 1, key: 1 }, { unique: true });
noticeSchema.index({ user: 1, createdAt: -1 });

const statementSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  month: { type: String, required: true },
  range: mongoose.Schema.Types.Mixed,
  summary: mongoose.Schema.Types.Mixed,
  pdf: Buffer,
  csv: Buffer,
}, { timestamps: true });
statementSchema.index({ user: 1, month: 1 }, { unique: true });

export const FinanceNotice = mongoose.model("FinanceNotice", noticeSchema);
export const MonthlyStatement = mongoose.model("MonthlyStatement", statementSchema);
