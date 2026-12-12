# My Wallet

**AI-powered personal finance tracker · MERN web application + native Android companion**

My Wallet brings expense tracking, budgeting, bill management and intelligent spending analysis into one workspace. It combines a responsive React dashboard, an Express API, a shared MongoDB ledger and a Kotlin Android companion for permission-based payment detection and offline expense entry.

### [Live Website](https://my-wallet-demo-bgnk.onrender.com/) · [GitHub Repository](https://github.com/nikhilkumar301713-ai/My-Wallet) · [All Screenshots](docs/screenshots/phase-2/README.md)

![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?logo=mongodb&logoColor=white)
![Kotlin](https://img.shields.io/badge/Android-Kotlin-7F52FF?logo=kotlin&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Render-2496ED?logo=docker&logoColor=white)
![ML](https://img.shields.io/badge/ML-TF--IDF%20%2B%20Logistic%20Regression-7559C8)

> **Portfolio demo:** Hosted on Render's free web service with MongoDB Atlas. The first visit after inactivity may take about a minute while the server starts. Create a test account and use fictional financial records. This is a personal finance demonstration, not a bank or payment processor.

![My Wallet dashboard showing cash flow, expenses and financial insights with synthetic data](docs/screenshots/phase-2/dashboard.webp)

## What you can do

| Feature | Highlights |
| --- | --- |
| Dashboard & analytics | Track income, expenses, cash flow, spending by category and trends across selectable periods and currencies. |
| Transactions | Add, edit, search, filter and categorize income and expenses; distinguish completed and scheduled entries. |
| Budgets & savings goals | Set category budgets, monitor progress, track goals and review projected overspending. |
| Smart bills & subscriptions | Manage recurring and one-time bills, reminders, partial payments, transaction matching and upcoming commitments. |
| Reports & statements | Generate daily, weekly, monthly, quarterly, yearly or custom statements; export PDF/CSV, print and archive monthly reports. |
| Link Payment Apps | Pair the Android companion and grant notification access to supported payment apps; review detected expenses and suggested categories. A labeled web simulator demonstrates the pipeline without real payments. |
| Android Quick Add | Add income or expenses from a native home-screen widget; save encrypted offline drafts and synchronize with duplicate protection. |
| Receipt & description entry | Extract transaction fields from receipt images or natural-language descriptions; review editable drafts before saving. |
| AI insights | Personalized categorization, spending forecasts, unusual-spending alerts and a ledger-grounded financial assistant. |

## AI and machine learning

The core intelligence features run on the backend without requiring a paid model API.

| Capability | Approach |
| --- | --- |
| Personalized categorization | TF-IDF text features and selective logistic regression; account-specific merchant preferences and low-confidence review. [Model design](docs/ML_CATEGORIZATION.md) |
| Spending forecasts | Compare candidate time-series estimators using historical validation; project month-end, 7-day and 30-day spending separately from scheduled commitments. [Forecast design](docs/SPENDING_INTELLIGENCE.md) |
| Anomaly detection | Category and merchant spending checks using median and median absolute deviation, plus unusual-frequency detection and user feedback. |
| Receipt OCR | Server-side Tesseract.js and Sharp; extract editable fields without storing the original receipt image. [OCR and text entry](docs/RECEIPT_AND_TEXT_ENTRY.md) |
| Grounded financial assistant | Read-only tool registry and account-scoped ledger queries; deterministic financial calculations with explicit dates and sources. Optional Gemini can select a predefined suggestion with consent. [Assistant design](docs/GROUNDED_AI_ASSISTANT.md) |

### Evaluation highlights

- **Expense classification:** 450 held-out synthetic test records. Selected logistic regression achieved 95.04% accuracy on the 80.67% of rows meeting its suggestion threshold. [Benchmark and confusion matrix](docs/ML_EVALUATION.md)
- **Spending forecast:** Synthetic backtest WAPE decreased from 10.57% to 8.87% (7-day) and 7.63% to 5.94% (30-day). [Evaluation](docs/SPENDING_INTELLIGENCE.md)
- **Grounded assistant:** 22 synthetic cases evaluated against expected tools, dates, currencies, totals and fallback outcomes. [Evaluation and limitations](docs/GROUNDED_AI_ASSISTANT.md)

These are synthetic evaluations, not measured real-world accuracy or guaranteed financial predictions.

## System architecture

```mermaid
flowchart LR
    Web["React web client"] -->|"HTTPS / session cookie"| API
    Android["Kotlin Android companion & widget"] -->|"HTTPS / scoped device key"| API
    Android --> Queue["Encrypted local drafts & notification queue"]
    Queue -->|"WorkManager retry"| API
    subgraph Render["Render · single Docker service"]
        API["Express API"]
        API --> Intelligence["Local ML, forecasting, OCR & assistant"]
        API --> Jobs["Reports & reminder worker"]
    end
    API --> DB[("MongoDB Atlas · account-scoped ledger")]
    Jobs --> DB
    Intelligence -. "Optional consent-based suggestion selection" .-> Gemini["Gemini"]
```

The Express API serves both the built React frontend and the application API from the same HTTPS origin. All supported entry methods use a common transaction ledger. Account-scoped queries, integer minor currency units, completion cutoffs and idempotent ingestion protect consistency across budgets, analytics, bills and reports.

[Detailed architecture](ARCHITECTURE.md) · [API reference](API.md) · [Finance features](FINANCE_FEATURES.md)

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, Vite, Redux Toolkit, Tailwind CSS, React Router, Recharts, Axios |
| Backend | Node.js, Express, Mongoose, JWT and cookie authentication |
| Database | MongoDB / MongoDB Atlas |
| Android | Kotlin, NotificationListenerService, Room, WorkManager, Android Keystore, App Widgets |
| AI / ML | Python and scikit-learn for offline training; exported JSON model and Node.js inference; Tesseract.js, Sharp; optional Gemini |
| Reports | PDFKit, CSV export |
| Deployment & testing | Docker, Render, GitHub Actions, Node test runner, Playwright, Android unit and emulator tests |

## Project structure

```text
My-Wallet/
├── frontend/                 # React web interface
│   ├── src/
│   │   ├── components/       # Shared UI components
│   │   └── pages/            # Dashboard, transactions and other views
│   ├── test/                 # Browser regression tests
│   └── package.json
├── backend/                  # Express REST API and finance engine
│   ├── configs/              # Database, authentication, runtime config
│   ├── controllers/          # Request handling
│   ├── middlewares/          # Authentication and HTTP security
│   ├── models/               # Mongoose schemas
│   ├── routes/               # API endpoints
│   ├── services/             # Bills, statements and finance logic
│   ├── scripts/              # Reproducible evaluations
│   ├── utils/                # Ledger helpers
│   ├── test/                 # Backend integration and unit tests
│   ├── .env.example          # Local configuration template
│   ├── .env.production.example
│   └── index.js              # API entry point
├── android/                  # Native Kotlin companion and widget
│   └── app/
├── ml/                       # Synthetic training data specification and scripts
├── docs/                     # Feature guides, evaluations and screenshots
├── tests/                    # Staging and performance checks
├── .github/workflows/        # Automated CI verification
├── Dockerfile                # Multi-stage web and API image
├── ARCHITECTURE.md
├── API.md
├── DEVELOPMENT.md
├── FINANCE_FEATURES.md
└── README.md
```

## Explore the live demo

1. Open the [live application](https://my-wallet-demo-bgnk.onrender.com/) and create a test account.
2. Add sample income and an expense (for example, ₹350 for a restaurant purchase).
3. Explore **Dashboard**, **Analytics**, **Budgets**, and **Bills & reminders**.
4. Try **Scan receipt** or **Describe expense** in Transactions; review the extracted draft before saving.
5. Open **AI insights** and ask a question such as “How much did I spend this month?”
6. Generate a PDF or CSV from **Reports & statements**.
7. Open **Link payment apps → Simulator** for a clearly labeled demonstration of automatic payment ingestion and category review.

The native Android features require a separately installed and paired Android companion.

## Screenshots

These are browser screenshots captured with synthetic data. The [Phase 2 screenshot index](docs/screenshots/phase-2/README.md) contains all 17 redesigned web pages. The payment screenshot below shows a labeled simulation.

<details open>
<summary>Personalized expense categorization</summary>

![AI Insights with synthetic benchmarks, category reviews and merchant preferences](docs/screenshots/ai-categorization.png)
</details>

<details>
<summary>Reports &amp; statements</summary>

![Statement range, totals, charts and bill summaries](docs/screenshots/reports.png)
</details>

<details>
<summary>Link payment apps</summary>

![Android pairing settings, app adapters and a simulated detection](docs/screenshots/payment-apps.png)
</details>

<details>
<summary>Bills &amp; reminders</summary>

![Bill calendar, partial payment and upcoming expense forecast](docs/screenshots/bills.png)
</details>

## Local development (Windows)

1. Install [Git for Windows](https://git-scm.com/download/win), [Node.js](https://nodejs.org/en/download) (22 or newer), and [MongoDB Community Server](https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-windows/). In the MongoDB MSI installer, leave **Install MongoDB as a Service** selected. Compass is optional. Open a new PowerShell window after installing.
2. Check the database service. It should show **Running**. If it shows **Stopped**, run `Start-Service MongoDB` in PowerShell opened as Administrator.

   ```powershell
   git --version
   node --version
   npm.cmd --version
   Get-Service MongoDB
   ```

3. Clone the repository. If you already cloned it, open its existing folder.

   ```powershell
   git clone https://github.com/nikhilkumar301713-ai/My-Wallet.git
   Set-Location My-Wallet
   ```

4. From the repository root, create the local backend configuration and install dependencies. The command generates a private signing secret without printing it. Run the first three lines only when creating a new `backend/.env`. For an existing configuration, keep its secret and check that `MONGODB_URL` points to your intended database.

   ```powershell
   $walletSecret = node -p "require('node:crypto').randomBytes(32).toString('hex')"
   (Get-Content backend/.env.example -Raw).Replace('JWT_SECRET=', "JWT_SECRET=$walletSecret") | Set-Content -Encoding ascii backend/.env
   Remove-Variable walletSecret
   npm.cmd --prefix backend ci
   npm.cmd --prefix frontend ci
   ```

   The example uses MongoDB at `127.0.0.1:27017`, the API on port `8000`, and the web app on port `5173`. The core features work without optional third-party API keys. Using `npm.cmd` avoids PowerShell's script execution policy for `npm.ps1`.
5. In that PowerShell window, start the backend and leave it running.

   ```powershell
   npm.cmd --prefix backend start
   ```

6. Open a second PowerShell window in the same repository folder. Check the backend and start the web app. Keep this window open too.

   ```powershell
   Invoke-RestMethod http://localhost:8000/health/ready
   npm.cmd --prefix frontend run dev -- --port 5173 --strictPort
   ```

7. Open [http://localhost:5173](http://localhost:5173), create a local account, and sign in. If the API responds but sign-in fails, check that you opened the web app at `localhost:5173` and that `FRONTEND_URL` in `backend/.env` matches it.

## Completed cash flow

Dashboard, Analytics and Reports use the same completed transaction records for a matching date range. In **Transactions**, choose **Completed** to reconcile that list with the other pages, or **Scheduled** to find future entries. A scheduled entry contributes to completed totals when its timestamp arrives. Date filters use India Standard Time.

Dashboard, Analytics, Transactions and Reports open in your preferred account currency. A currency you explicitly choose carries across these views and stays selected when you change date ranges, even if its totals are zero. Transactions also offers an **All currencies** list. On-demand statements, charts and PDF/CSV exports use the selected currency. Monthly archive exports retain the currencies in the saved statement.

A linked scheduled payment remains visible in Transactions and reserves room on its bill. It contributes to the bill's paid amount once its timestamp is reached. This also keeps outstanding balances and reminders accurate before settlement.

## Try personalized categorization

1. Open **Transactions → Add manually**. Enter an example expense of ₹350 for Zomato with the note `restaurant dinner meal delivery`. The editor previews a category suggestion and why it was chosen.
2. To teach your account a preference, select a different category and save. Try adding another synthetic expense for the same merchant. The editor shows **Your preference**.
3. Open **AI insights** to review uncertain expenses, recent suggestions, category corrections, merchant preferences, and the model's held-out synthetic results.
4. Use **Link payment apps → Simulator** to try payment reviews without affecting real totals or preferences.

The packaged model runs locally without Python or an external AI service. The benchmarks use synthetic Indian payment descriptions. Physical Android delivery and real-world categorization accuracy still require verification.

## Android Quick Add widget

Pair the companion, long-press a blank area of the Android home screen, open **Widgets**, and add **My Wallet**. Tap **Add expense**, enter an amount, and save. Resize the widget to show totals, income entry, and sync status. Amounts are hidden by default and can be shown from the companion's privacy setting.

[Widget setup, offline sync, and testing](docs/ANDROID_QUICK_ADD.md)

<details>
<summary><b>Physical Android setup and full device test checklist</b></summary>


The easiest setup uses a USB data cable and **ADB**, the Android Debug Bridge. The laptop runs the web app, backend, and database. The phone runs a separate app. USB reverse forwarding sends the phone's `127.0.0.1:8000` traffic to port `8000` on the laptop, where the Express API is listening. The companion adds its own `/api` path. Keep the backend running and the cable connected. Production builds expect HTTPS. [Android device setup](https://developer.android.com/studio/run/device) · [ADB documentation](https://developer.android.com/tools/adb)

1. Download [Android SDK Platform-Tools for Windows](https://developer.android.com/tools/releases/platform-tools), unzip it, and note the folder containing `adb.exe`. You can install and test an existing APK using Platform-Tools alone. To build the APK yourself, install Android Studio, JDK 17, Android SDK Platform 35, and SDK Build-Tools 35.0.0. Then run the command below from the repository root.

   ```powershell
   Push-Location android
   .\gradlew.bat :app:assembleDebug
   Pop-Location
   Get-Item .\android\app\build\outputs\apk\debug\app-debug.apk
   ```

2. On your unlocked phone, open **Settings → About phone** and tap **Build number** seven times. Some phones place it under **Software information**. Go back to **Settings**, search for **Developer options**, and switch on **USB debugging**. Connect the data cable and tap **Allow** on the phone when it asks to trust this laptop.
3. In PowerShell, substitute the actual folder containing `adb.exe` and the actual path to your existing debug APK. If you built the APK above, use the path shown by `Get-Item`.

   ```powershell
   $adb = 'C:\Android\platform-tools\adb.exe'
   $apk = 'C:\path\to\My-Wallet-debug.apk'
   & $adb devices -l
   ```

   Continue when the phone status is `device`. If it says `unauthorized`, unlock the phone and accept the prompt. If the list is empty, try another USB data cable or port, then check whether your phone maker provides a Windows ADB driver. If more than one device is connected, add `-s YOUR_SERIAL` after `$adb` in each command.
4. Install the APK and create the USB tunnel.

   ```powershell
   & $adb install -r $apk
   & $adb reverse tcp:8000 tcp:8000
   & $adb reverse --list
   ```

   Check for `Success` after installation and a port `8000` mapping. If the cable is reconnected or the phone restarts, check the mapping again.
5. On the laptop, sign in to My Wallet and open **Link payment apps → Create Android device key**. On the phone, open **My Wallet**, enter server URL `http://127.0.0.1:8000`, paste the private device key, and tap **Pair device**. Enter the URL without `/api`. Keep the key out of screenshots and chat.
6. Select the payment app you plan to test. Tap **Manage notification access** and enable My Wallet in Android's notification-access settings. Also allow **category and bill alerts** on Android 13 or newer. If Android blocks access for a sideloaded build, check the app-info menu for **Allow restricted settings** on your own trusted debug installation. [Notification permission](https://developer.android.com/develop/ui/views/notifications/notification-permission) · [Restricted settings](https://support.google.com/android/answer/12623953)

### Test the complete flow

1. **Real detection.** Start with a regular payment you already intend to make in a selected app. Check that the payment app posts an outgoing success notification. Refresh **Link payment apps → Detection history** on the laptop. Look for one real entry, the correct app and amount, and a corresponding expense on **Transactions**. Use the labeled simulator if you only need to practice the workflow.
2. **Category confirmation.** Open My Wallet's payment alert on the phone. Tap **Change category** and choose a category, or tap **Confirm** to keep the suggestion. Verify the category in the web wallet and confirm that the original expense still appears once.
3. **Offline sync.** Leave the phone's internet on so the payment app can complete your next intended payment. Remove only My Wallet's USB tunnel with `& $adb reverse --remove tcp:8000`. Check the phone's My Wallet detection history for **waiting for sync**, then restore the tunnel with `& $adb reverse tcp:8000 tcp:8000`. Use **Sync and refresh detection history** or give the background worker time to retry. Verify that the pending payment appears once in the web wallet.
4. **Bill reminders.** Create a one-time test bill on the web with a due date after today and `0` in **Reminder offsets (days)**. On the paired phone tap **Sync and refresh detection history** while the tunnel is connected. Once synced, disconnect the USB tunnel to test local delivery. The reminder is scheduled for **09:00 India Standard Time** on the due date. Check the phone notification and, after the server's next worker cycle, the web bell. This test bill is a local record and requires no payment.
5. **Finish.** Restore the USB tunnel if you will keep testing. Use **Disconnect and clear local data** on the phone and revoke the device key in the web app when you are done. On a shared laptop, turn off USB debugging on your phone after testing.

</details>

## Engineering and verification

- **Financial correctness:** All completed cash-flow views reconcile against the shared ledger; scheduled payments are accounted for only when eligible.
- **Reliability:** Duplicate-safe device synchronization, transaction confirmation and bill reservation handling.
- **Security:** Account-isolated records, scoped revocable device keys, encrypted Android queues, secure production cookies, bounded uploads and validated browser origins.
- **Testing:** The production-readiness checkpoint passed 31 backend tests, frontend lint/build and browser workflows, Android build/lint and emulator regressions. See the [CI workflow](.github/workflows/verify.yml), [GitHub Actions](https://github.com/nikhilkumar301713-ai/My-Wallet/actions), and [verification guide](DEVELOPMENT.md).

## Deployment

The public portfolio demo runs a single Docker web service on Render with MongoDB Atlas. The free service may sleep after inactivity; scheduled server jobs can therefore be delayed. For configuration, health checks, backups and resource requirements, see the [deployment and production-readiness guide](docs/PRODUCTION_READINESS.md). Store secrets in environment variables or the deployment secret manager, never in Git.

## Known limitations

- The Android notification listener supports adapters for Google Pay India, PhonePe, Paytm and BHIM. Detection depends on notification content and the user's explicit permission; this is not a direct bank or payment-provider API integration. Real payment formats and alert delivery on a physical phone remain unverified.
- Emulator tests verified Quick Add widget behavior, offline draft persistence across reboot, account isolation and duplicate-safe synchronization. Physical-device verification of these flows remains pending.
- Web and iOS users can use manual expense entry and the labeled web simulator, not native Android notification capture.
- OCR currently supports English receipts in JPEG, PNG and WebP; uncertain extraction requires manual review. Real-world ML and forecast accuracy are unmeasured. Live Gemini and optional service integrations remain unverified.
- Statements are personal wallet records, not verified bank statements. Server jobs require an active backend; Android power restrictions can delay local reminders.
- This is a résumé/portfolio demonstration, not a production banking service. Use fictional data during testing.

## Further documentation

| Document | Details |
| --- | --- |
| [Architecture](ARCHITECTURE.md) | Data flow, ledger consistency and component relationships |
| [API reference](API.md) | Backend endpoints and API details |
| [Finance features](FINANCE_FEATURES.md) | Reports, payment detection and recurring bills |
| [Development and verification](DEVELOPMENT.md) | Implementation history and test commands |
| [Android Quick Add](docs/ANDROID_QUICK_ADD.md) | Widget, offline queue and synchronization |
| [Model evaluation](docs/ML_EVALUATION.md) | Dataset, comparisons and confusion matrix |
| [Production readiness](docs/PRODUCTION_READINESS.md) | Security, deployment and operating limits |

---

**Author:** [Nikhil Kumar](https://github.com/nikhilkumar301713-ai)

[Live demonstration](https://my-wallet-demo-bgnk.onrender.com/) · [Source repository](https://github.com/nikhilkumar301713-ai/My-Wallet)
