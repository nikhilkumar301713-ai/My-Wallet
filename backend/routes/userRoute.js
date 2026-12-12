import express from "express";
import {
  updateProfile,
  toggleDarkMode,
  changePassword,
  getCategories,
  createCategory,
  deleteCategory,
} from "../controllers/userController.js";
import isAuth from "../middlewares/isAuth.js";
import upload from "../middlewares/multer.js";
import { requestLimit } from "../middlewares/requestLimit.js";

const userRoute = express.Router();

const profileLimit = requestLimit({ capacity: 24, intervalMs: 60000 }, (req) => String(req.userId));
const passwordLimit = requestLimit({ capacity: 8, intervalMs: 60000 }, (req) => String(req.userId));
userRoute.put("/profile", isAuth, profileLimit, upload.single("profileImage"), updateProfile);
userRoute.put("/theme", isAuth, toggleDarkMode);
userRoute.put("/change-password", isAuth, passwordLimit, changePassword);

userRoute.get("/categories", isAuth, getCategories);
userRoute.post("/categories", isAuth, createCategory);
userRoute.delete("/categories/:id", isAuth, deleteCategory);

export default userRoute;
