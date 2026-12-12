import dotenv from "dotenv";
dotenv.config();

import { pathToFileURL } from 'node:url';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { runtimeConfig } from './configs/runtime.js';
import { securityHeaders, requireBrowserOrigin } from './middlewares/httpSecurity.js';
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

export function createApp(config = runtimeConfig(process.env, false)) {
  const app = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");
  if (config.proxyHops) app.set("trust proxy", config.proxyHops);
  app.use(securityHeaders);
  app.use(cors({ origin: config.origin, credentials: true }));
  app.use(cookieParser());
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use(requireBrowserOrigin(config.origin));
  app.use(express.json({ limit: "96kb" }));

  cloudinaryConnect();

  app.get("/health/live", (_req, res) => res.set("Cache-Control", "no-store").json({ status: "ok" }));
  app.get("/health/ready", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (mongoose.connection.readyState !== 1) return res.status(503).json({ status: "unavailable" });
      await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 1000 });
      return res.json({ status: "ready" });
    } catch { return res.status(503).json({ status: "unavailable" }); }
  });
  if (!config.staticDir) app.get("/", (_req, res) => res.send("MyWallet API is running."));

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

  app.use(["/api", "/health"], (_req, res) => res.status(404).json({ message: "Endpoint not found." }));
  if (config.staticDir) {
    app.use("/assets", express.static(join(config.staticDir, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(config.staticDir, { index: false, maxAge: 0 }));
    app.get("*", (req, res, next) => {
      if (!req.accepts("html") || req.path.split("/").pop().includes(".")) return next();
      return res.set("Cache-Control", "no-cache").sendFile(join(config.staticDir, "index.html"));
    });
  }
  app.use((_req, res) => res.status(404).json({ message: "Page not found." }));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === 11000) return res.status(409).json({ message: "A record already exists." });
    if (error.name === "MulterError" || error.type === "entity.too.large") {
      const tooLarge = error.type === "entity.too.large" || error.code === "LIMIT_FILE_SIZE";
      return res.status(tooLarge ? 413 : 400).json({ message: tooLarge ? "Upload or request exceeds the size limit." : "Invalid upload fields." });
    }
    if (error instanceof SyntaxError && error.type === "entity.parse.failed") {
      return res.status(400).json({ message: "Invalid JSON request." });
    }
    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({ message: "Invalid request details." });
    }
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status >= 500) console.error("Wallet request failed", { status });
    let message = status >= 500 ? "Unable to complete this request." : "Invalid request.";
    if (status === 404) message = "Resource not found.";
    if (status === 502 || status === 503) message = "Service temporarily unavailable.";
    if (error.publicMessage && (status < 500 || status === 502 || status === 503)) message = error.message;
    return res.status(status).json({ message });
  });
  return app;
}

const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
export const app = main ? undefined : createApp();

if (main) {
  let stage = "configuration";
  try {
    const config = runtimeConfig();
    if (config.staticDir && !(await stat(join(config.staticDir, "index.html")).catch(() => null))?.isFile()) {
      throw Error("Built frontend entry point is missing");
    }
    const serverApp = createApp(config);
    stage = "database";
    await connectDb();
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    stage = "listener";
    const server = await new Promise((resolve, reject) => {
      const listener = serverApp.listen(config.port, config.host, () => resolve(listener));
      listener.once("error", reject);
    });
    server.requestTimeout = 30_000;
    server.headersTimeout = 10_000;
    const stopWorker = config.finance ? startFinanceWorker() : null;
    console.info("Wallet listening", { port: config.port, worker: config.finance });
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      const deadline = setTimeout(() => process.exit(1), 12_000);
      deadline.unref();
      void Promise.all([new Promise((resolve) => server.close(resolve)), stopWorker?.()])
        .then(() => mongoose.disconnect()).then(() => clearTimeout(deadline))
        .catch(() => process.exit(1));
    };
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  } catch (error) {
    console.error("Wallet startup failed", { stage, ...(stage === "configuration" ? { reason: error.message } : {}) });
    await mongoose.disconnect().catch(() => {});
    process.exitCode = 1;
  }
}
