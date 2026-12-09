<div align="center">

# 💰 MyWallet

### *Track. Budget. Grow.*

**A full-stack personal finance management platform with AI-powered insights**

![MERN](https://img.shields.io/badge/Stack-MERN-4EA94B?style=for-the-badge&logo=mongodb&logoColor=white)
![React](https://img.shields.io/badge/Frontend-React-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Node](https://img.shields.io/badge/Backend-Node.js-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Status](https://img.shields.io/badge/Status-Live-brightgreen?style=for-the-badge)

</div>

🔗 **Live Website:** https://my-wallet-5uah.onrender.com/
📦 **GitHub:** https://github.com/nikhilkumar301713-ai/My-Wallet

---

MyWallet is a full-stack **personal finance management** platform that helps users take control of their money. It combines secure authentication, cloud-based data storage, and interactive dashboards with **AI-powered financial insights**, giving users a clear, real-time picture of their income, expenses, budgets, and savings goals.

---

## ✨ Features

| | Feature | Description |
|---|---|---|
| 🔐 | **Authentication** | Secure sign up / login with JWT-based authentication and protected user profiles |
| ☁️ | **Cloud Storage** | User data and transactions securely stored and synced via MongoDB |
| 💵 | **Income & Expense Tracking** | Log and manage income and expenses with category-wise transaction tracking |
| 🎯 | **Budgeting & Savings Goals** | Set budgets and savings goals, and track progress over time |
| 📊 | **Interactive Dashboards** | Visualize spending and income trends using dynamic charts powered by **Recharts** |
| 🤖 | **AI-Powered Insights** | Get AI-generated analysis of spending patterns and personalized financial insights |
| 📄 | **Financial Reports** | Generate reports summarizing financial activity over selected periods |
| 🌍 | **Multi-Currency Support** | Manage finances across multiple currencies |
| 🔎 | **Search & Filters** | Quickly find transactions using search and category/date filters |
| 🌗 | **Dark Mode** | Toggle between light and dark themes for a comfortable viewing experience |

---

## Unusual expense detection

Open **AI Financial Insights → Unusual expenses → Check last 30 days**. Each recent
expense is compared with the previous 90 days of expenses in the same category
and currency for the signed-in user. The detector requires five earlier
transactions and shows the historical median and sample size with each flag.
It runs on the server without a Gemini call.

The threshold is the historical median plus the greater of 3.5 scaled median
absolute deviations or 50% of the median. This handles categories with different
spending levels and gives stable categories a minimum tolerance. Smaller spikes
can be missed, and sparse categories are skipped.

Run the synthetic benchmark from the repo root with
`node backend/benchmarks/spendingAnomalies.js`. On 10 hand-labeled examples the
detector flagged 4 of 5 anomalies with zero false alerts (F1 0.89). On the 8 INR
examples, F1 was 0.86 versus 0.25 for an illustrative fixed ₹1,000 cutoff.
These small, hand-authored scenarios establish expected behavior. Performance on
real transaction data remains unmeasured.

## 🧱 Tech Stack

**🎨 Frontend**
- ⚛️ React.js (Vite)
- 🎨 Tailwind CSS
- 🗃️ Redux Toolkit (state management)
- 📊 Recharts (data visualization)
- 🪝 Custom hooks for data fetching

**⚙️ Backend**
- 🟢 Node.js + Express.js
- 🍃 MongoDB (data storage)
- 🔑 JWT-based authentication
- ☁️ Cloudinary (file/image storage)
- ✉️ Nodemailer (email service)
- 🤖 Gemini AI integration for financial insights

**☁️ Deployment**
- 🚀 Render (full-stack deployment)

---

## 📂 Project Structure

```
mywallet/
├── backend/
│   ├── configs/          # Mail, Cloudinary, DB, Gemini AI, JWT token setup
│   ├── controllers/      # AI, auth, budget, goal, report, transaction, user logic
│   ├── middlewares/      # Auth protection, file upload handling
│   ├── models/           # Budget, category, goal, transaction, user schemas
│   ├── routes/           # AI, auth, budget, goal, report, transaction, user routes
│   ├── uploads/          # Uploaded file storage
│   ├── utils/            # Currency helpers
│   └── index.js          # App entry point
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/   # Layout, charts, cards, navbar, sidebar, modals, etc.
│   │   ├── customHooks/  # Auth, budgets, categories, goals, transactions
│   │   ├── pages/        # Dashboard, Reports, Budgets, Goals, AI Insights, Auth, Settings
│   │   ├── redux/        # Budget, goal, theme, transaction, user slices + store
│   │   ├── utils/        # Axios instance, currency formatting
│   │   ├── app.jsx
│   │   └── main.jsx
│   ├── tailwind.config.js
│   └── vite.config.js
│
└── README.md
```

---

## 📌 Highlights

- Built a full-stack **personal finance management** platform with **JWT authentication**, secure user profiles, and MongoDB-based cloud storage.
- Implemented income/expense tracking, budget management, savings goals, category-wise transaction management, and interactive dashboards using **Recharts**.
- Integrated **AI-powered financial insights** to analyze spending patterns, along with financial reports, multi-currency support, search/filters, and dark mode.
- Developed scalable RESTful APIs using **Node.js**, **Express.js**, and **MongoDB**, ensuring efficient data management and seamless frontend-backend integration.
- Designed a responsive user interface and deployed the full-stack application on **Render**.

---

<div align="center">

Made with ❤️ using the MERN stack

</div>
