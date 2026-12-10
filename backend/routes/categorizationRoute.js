import express from "express";
import isAuth from "../middlewares/isAuth.js";
import { categorize, categorizationActivity, categorizationModelInfo } from "../services/categorization.js";
import { endpoint } from "../utils/ledger.js";

const router = express.Router();
router.use(isAuth);
router.post("/predict", endpoint(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ suggestion: await categorize(req.userId, req.body, { persistCategory: false }) });
}));
router.get("/", endpoint(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ ...await categorizationActivity(req.userId), model: categorizationModelInfo() });
}));
export default router;
