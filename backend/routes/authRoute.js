import express from "express";
import {
  signUp,
  login,
  googleAuth,
  logout,
  forgotPassword,
  resetPassword,
  getCurrentUser,
} from "../controllers/authController.js";
import isAuth from "../middlewares/isAuth.js";
import { requestLimit } from "../middlewares/requestLimit.js";

const authRoute = express.Router();

const credentialLimit = requestLimit({ capacity: 30, intervalMs: 60_000 });
const recoveryLimit = requestLimit({ capacity: 15, intervalMs: 60_000 });
authRoute.post("/signup", credentialLimit, signUp);
authRoute.post("/login", credentialLimit, login);
authRoute.post("/google", credentialLimit, googleAuth);
authRoute.post("/logout", logout);
authRoute.post("/forgot-password", recoveryLimit, forgotPassword);
authRoute.post("/reset-password", recoveryLimit, resetPassword);
authRoute.get("/me", isAuth, getCurrentUser);

export default authRoute;
