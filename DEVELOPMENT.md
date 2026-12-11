# Development roadmap and verification

Base revision is `670bf66`. The application uses React, Vite, Redux, Express and MongoDB. It already had cookie/JWT authentication, a shared transaction ledger, category budgets, goals, a trend endpoint and Gemini features. It had no Android project, occurrence ledger, background reporting job or statement PDF. Expense performance also mixed currencies in some of the original budget calculations. The implementation retains the existing stack and adds a Kotlin Android companion.

## Phase 1 · Statements

Added India Standard Time reporting periods, original-currency accounting, non-bank statement labeling, PDF and CSV exports and monthly archives with a configurable in-app notice. Verified all six named and custom ranges, the midnight boundary, currency separation, CSV quoting and formula protection, archived download isolation and monthly notice idempotency. Rendered and visually inspected the two-page PDF, including its embedded Devanagari text and numbered pages.

Interview point: integer minor units make totals predictable and retaining the source currency means an export never needs a live exchange-rate lookup.

## Foundation · Payment tracking

Added permission-gated Kotlin NotificationListenerService capture, four package adapters, the encrypted persistent queue, retrying WorkManager synchronization, a scoped device credential and interactive category review. The web and debug Android simulators are labeled. Verified all four Android parser tests with synthetic inputs and exercised concurrent identical submissions, shared-reference duplicates, failed and pending status handling, device revocation, category review and exclusion of simulated records in MongoDB.

Interview point: a unique wallet ledger key protects money totals, and a separate event key records which notification was delivered. A shared UPI reference deduplicates across apps. Without it, independent events remain separate if their identity differs.

## Foundation · Bills and reminders

Added all six supported recurrence types, an occurrence-level calendar, manual and transaction-backed payments, confidence-scored recurrence suggestions, reminders and outstanding-bill forecasts. Tested calendar edge cases, the occurrence payment states, exact and ambiguous matching, due reminder deduplication, and the connection to budget and statement totals.

Interview point: the bill definition describes the schedule. Each occurrence has its own due date and state. Ledger transactions link to an occurrence so paying a bill never needs to create a second ledger expense.

## Phase 2 · Redesign verification checkpoint

The redesigned web routes are preserved. See the [17 desktop screenshots](docs/screenshots/phase-2/README.md) taken with synthetic data.

- A monthly statement or custom range could include future transactions. Completed ledger reads now share a server-time cutoff. Future entries remain visible as **Scheduled** in Transactions. The **Completed** filter reconciles ledger rows with Dashboard, Analytics and Reports. Non-successful and simulated records are excluded from completed totals.
- Dashboard, Analytics and Reports use original-currency statement totals. Reports initially uses the account currency when that currency has records, matching Dashboard. Chart tick labels, cards, tooltips and transaction amounts share the web formatter. Cash-flow CSV and PDF exports keep amounts in their original currency.
- The backend regression checks exact timestamp boundaries, future income and expense, pending expenses, INR and JPY totals, budget spend, and CSV output. The browser regression checks Dashboard, Analytics, Transactions and Reports against the same statement and verifies INR and EUR rendering. All ten backend tests, the frontend lint and production build, and the desktop and mobile Chrome smoke suite passed. Direct formatter checks passed for INR, USD, EUR, JPY and KWD. Physical Android testing remains paused. Live notifications, device-side offline recovery and reminder timing remain unverified.

## Phase 4 · Android Quick Add

The native widget and lightweight entry activity use the existing encrypted Android store and WorkManager upload worker. The device API shares transaction validation, categorization, idempotency indexes, and completed-cash-flow rules with the existing ledger. See [Android Quick Add](docs/ANDROID_QUICK_ADD.md) for setup, design, measurements, and verification limits. Pull-request checks cover API integration tests, frontend lint and build, Android JVM tests, lint, and APK builds.

## PR #4 dependency hardening

The [security review](docs/PR4_SECURITY_AUDIT.md) records each advisory, affected baseline version, applicability, and remediation. The scheduled-payment query uses shared payment eligibility without a date filter. It classifies linked payments at one cutoff, including an exact-boundary regression across India Standard Time midnight. The backend development command uses Node 22's built-in watch mode.

## Financial consistency hotfix

- Use the server's completed-ledger cutoff for linked bill payments. Scheduled links reserve part of an occurrence without changing its paid amount. Reports, bill forecasts and reminder jobs evaluate against the same cutoff. The regression suite checks past payments, the exact timestamp boundary, a payment four minutes in the future, time advancement, partial payments, automatic and manual linking, replay and account isolation.
- Share the chosen currency across the four financial views during navigation. A date range without transactions in that currency shows zero or an empty chart. Regression fixtures cover INR, USD, EUR, JPY and KWD, including native units, currency-specific statement downloads and changes to the selected period.

## Phase 3 · Personalized expense categorization

The current phase adds local TF-IDF inference for manual and detected expenses, recorded category corrections, private merchant preferences, and an AI Insights review panel. The [model guide](docs/ML_CATEGORIZATION.md) covers the previous implementation, setup, architecture, dataset, benchmark method, outage handling, and interview questions. The [evaluation report](docs/ML_EVALUATION.md) includes the algorithm comparison, confusion matrix, class distribution and measured latency.

From the repository root, verify the trained model and the existing finance workflows against MongoDB. The test creates and drops a uniquely named test database. Use a development MongoDB instance.

```powershell
$env:TEST_MONGO_URL = 'mongodb://127.0.0.1:27017'
npm.cmd --prefix backend test
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
```

Android verification uses `android\gradlew.bat :app:testDebugUnitTest :app:assembleDebug` from the repository root, with JDK 17 and the Android SDK configured. JVM and build checks cover compilation and parser behavior. No physical Android test was resumed for Phase 3.

## Earlier finance verification record

- Six Node test cases passed, including the integration suite against MongoDB 8.0.12.
- Four Kotlin parser test cases passed. Android lint, debug and unsigned release builds completed, and the debug APK signature passed verification.
- Frontend lint and production build passed. Headless Chrome exercised desktop and mobile navigation, bill edits and partial payment, payment simulation, category changes, device key issuance, statement PDF and CSV downloads, preferences and the income-versus-expense trend.
- ADB listed no physical devices. Notification delivery from installed payment apps, device-side offline recovery, actionable alerts and real device reminder timing still need a physical-device check. Tests used synthetic fixtures and establish no real-world accuracy rates.
- These changes were prepared on a local Git branch. See [setup and known limits](FINANCE_FEATURES.md) for the physical-device workflow and deployment constraints.

To reproduce the Chrome smoke test, run the backend and frontend against a disposable local database and set `BROWSER_EXECUTABLE` to a Chrome or Chromium executable. Run `npm --prefix frontend run test:browser`. Set `WALLET_BROWSER_URL` and `WALLET_API_URL` for nondefault addresses. The smoke script creates a test account and synthetic records in that database.
