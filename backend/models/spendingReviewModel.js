import mongoose from "mongoose";

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  transaction: { type: mongoose.Schema.Types.ObjectId, required: true },
  status: { type: String, enum: ["expected", "dismissed"], required: true },
}, { timestamps: true });

schema.index({ user: 1, transaction: 1 }, { unique: true });

export default mongoose.model("SpendingReview", schema);
