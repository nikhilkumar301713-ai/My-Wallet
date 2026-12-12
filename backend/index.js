
import dotenv from "dotenv";
dotenv.config();

import dns from "dns";
dns.setServers(["8.8.8.8", "1.1.1.1"]);
import { pathToFileURL } from 'node:url';
import express from "express";
import entryDraftRoute from "./routes/entryDraftRoute.js";
import spendingIntelligenceRoute from "./routes/spendingIntelligenceRoute.js";
import mongoose from "mongoose";
import cors from "cors";
import cookieParser from "cookie-parser";
import connectDb from "./configs/db.js";
import cloudinaryConnect from "./configs/cloudinary.js";

import authRoute from "./routes/authRoute.js";
import userRoute from "./routes/userRoute.js";
import transactionRoute from "./routes/transactionRoute.js";
import budgetRoute from "./routes/budgetRoute.js";
import goalRoute from "./routes/goalRoute.js";
import reportRoute from "./routes/reportRoute.js";
import aiRoute from "./routes/aiRoute.js";
import categorizationRoute from "./routes/categorizationRoute.js";

import billRoute from "./routes/billRoute.js";
import paymentRoute from "./routes/paymentRoute.js";
import { startFinanceWorker } from "./services/financeWorker.js";

export const app = express();
const PORT = process.env.PORT || 8000;

app.use(
  cors({
    origin: process.env.FRONTEND_URL || (process.env.NODE_ENV === "production" ? "https://my-wallet-5uah.onrender.com" : "http://localhost:5173"),
    credentials: true,
  })
);
app.use(express.json());
app.use((req, res, next) => {
  const origin = req.get("Origin");
  const frontend = process.env.FRONTEND_URL || (process.env.NODE_ENV === "production" ?
    "https://my-wallet-5uah.onrender.com" : "http://localhost:5173");
  const ownOrigin = req.protocol + "://" + req.get("Host");
  if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method) && origin !== frontend && origin !== ownOrigin) {
    return res.status(403).json({ message: "Request origin is not allowed." });
  }
  return next();
});
app.use(cookieParser());

cloudinaryConnect();

app.get("/", (req, res) => {
  res.send("MyWallet API is running.");
});

app.use("/api/auth", authRoute);
app.use("/api/user", userRoute);
app.use("/api/transactions", transactionRoute);
app.use("/api/entry-drafts", entryDraftRoute);
app.use("/api/budgets", budgetRoute);
app.use("/api/goals", goalRoute);
app.use("/api/reports", reportRoute);
app.use("/api/ai", aiRoute);
app.use("/api/categorization", categorizationRoute);
app.use("/api/spending-intelligence", spendingIntelligenceRoute);

app.use("/api/bills", billRoute);
app.use("/api/payments", paymentRoute);

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.code === 11000 ? 409 : error.status || 500;
  if (status >= 500) console.error("Request failed", error.name);
  return res.status(status).json({ message: error.code === 11000 ? "A record with these details already exists." : status < 500 ? error.message : "Unable to complete this request." });
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await connectDb();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  if (process.env.FINANCE_WORKER !== "off") startFinanceWorker();
  app.listen(PORT, () => console.log("Server running on port " + PORT));
}
