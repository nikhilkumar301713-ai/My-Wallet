<div align="center">

# 💰 MyWallet

### *Track. Budget. Grow.*

**A full-stack personal finance management platform with AI-powered insights**

![MERN](https://img.shields.io/badge/Stack-MERN-4EA94B?style=for-the-badge&logo=mongodb&logoColor=white)
![React](https://img.shields.io/badge/Frontend-React-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Node](https://img.shields.io/badge/Backend-Node.js-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Status](https://img.shields.io/badge/Status-Live-brightgreen?style=for-the-badge)

</div>

🔗 **Live Website:** [Add your Render deployment link here]
📦 **GitHub:** [Add your repository link here]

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

## 🧱 Tech Stack

**🎨 Frontend**
- ⚛️ React.js
- 📊 Recharts (data visualization)
- 🎨 Responsive, dark-mode-ready UI

**⚙️ Backend**
- 🟢 Node.js + Express.js
- 🍃 MongoDB (data storage)
- 🔑 JWT-based authentication
- 🤖 AI integration for financial insights

**☁️ Deployment**
- 🚀 Render (full-stack deployment)

---

## 📂 Project Structure

```
mywallet/
├── backend/
│   ├── configs/
│   │   └── db.js                # MongoDB connection
│   ├── controllers/
│   │   ├── authController.js    # Signup, login, JWT handling
│   │   ├── transactionController.js
│   │   ├── budgetController.js
│   │   ├── reportController.js
│   │   └── aiController.js      # AI-powered financial insights
│   ├── middlewares/
│   │   └── isAuth.js            # Route protection
│   ├── models/
│   │   ├── userModel.js
│   │   ├── transactionModel.js
│   │   └── budgetModel.js
│   ├── routes/
│   │   ├── authRoute.js
│   │   ├── transactionRoute.js
│   │   ├── budgetRoute.js
│   │   └── aiRoute.js
│   ├── index.js                 # App entry point
│   ├── package.json
│   └── .gitignore
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/              # Images, icons, media
│   │   ├── components/          # Reusable UI components (charts, cards, nav, etc.)
│   │   ├── pages/                # Dashboard, Login, SignUp, Reports, etc.
│   │   ├── redux/                # State management
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── .gitignore
│
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites
- Node.js and npm installed
- MongoDB instance (local or cloud, e.g. MongoDB Atlas)

### Installation

```bash
# Clone the repository
git clone <your-repo-url>
cd mywallet

# Install backend dependencies
cd backend
npm install

# Install frontend dependencies
cd ../frontend
npm install
```

### Environment Variables

Create a `.env` file in the `backend/` directory with values such as:

```
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret
```

### Running Locally

```bash
# Start backend
cd backend
npm start

# Start frontend
cd frontend
npm run dev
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
