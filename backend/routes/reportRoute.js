import express from "express";
import {
  getTrend,
  convertCurrency,
  getExportData,
} from "../controllers/reportController.js";
import isAuth from "../middlewares/isAuth.js";

import { addStatementRoutes } from './statementHandlers.js';

const reportRoute = express.Router();

reportRoute.get("/trend", isAuth, getTrend);
reportRoute.get("/currency-convert", isAuth, convertCurrency);
reportRoute.get("/export", isAuth, getExportData);

addStatementRoutes(reportRoute, isAuth);

export default reportRoute;
