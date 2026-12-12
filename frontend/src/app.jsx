import { lazy, useEffect } from "react";
import { Routes, Route } from "react-router-dom";
import { useSelector } from "react-redux";
import useAuth from "./customHooks/useAuth.js";
import AppLayout from "./components/AppLayout.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";

import Home from "./pages/Home.jsx";
import Login from "./pages/Login.jsx";
import SignUp from "./pages/SignUp.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import Transactions from "./pages/Transactions.jsx";
import Goals from "./pages/Goals.jsx";
import './finance.css';
import Settings from "./pages/Settings.jsx";
import Help from "./pages/Help.jsx";

const Budgets = lazy(() => import("./pages/Budgets.jsx"));
const AIInsights = lazy(() => import("./pages/AIInsights.jsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const Bills = lazy(() => import("./pages/Bills.jsx"));
const PaymentApps = lazy(() => import("./pages/PaymentApps.jsx"));
const Reports = lazy(() => import("./pages/Reports.jsx"));

const App = () => {
  useAuth();
  const { darkMode } = useSelector((state) => state.theme);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<SignUp />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/analytics" element={<Dashboard key="analytics" analytics />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/budgets" element={<Budgets />} />
        <Route path="/goals" element={<Goals />} />
        <Route path="/bills" element={<Bills />} />
        <Route path="/payment-apps" element={<PaymentApps />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/ai-insights" element={<AIInsights />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/profile" element={<Settings key="profile" profile />} />
        <Route path="/help" element={<Help />} />
      </Route>
    </Routes>
  );
};

export default App;
