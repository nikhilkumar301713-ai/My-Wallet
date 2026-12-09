import express from "express";
import { getAiInsights, askAi } from "../controllers/aiController.js";
import isAuth from "../middlewares/isAuth.js";
import { getSpendingAnomalies } from "../controllers/spendingAnomalyController.js";

const aiRoute = express.Router();

aiRoute.get("/spending-anomalies", isAuth, getSpendingAnomalies);
aiRoute.post("/insights", isAuth, getAiInsights);
aiRoute.post("/ask", isAuth, askAi);

export default aiRoute;
