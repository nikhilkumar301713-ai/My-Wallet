# Development roadmap and verification

Base revision is `670bf66`. The application uses React, Vite, Redux, Express and MongoDB. It already had cookie/JWT authentication, a shared transaction ledger, category budgets, goals, a trend endpoint and Gemini features. It had no Android project, occurrence ledger, background reporting job or statement PDF. Expense performance also mixed currencies in some of the original budget calculations. The implementation retains the existing stack and adds a Kotlin Android companion.

## Phase 1 · Statements

Added India Standard Time reporting periods, original-currency accounting, non-bank statement labeling, PDF and CSV exports and monthly archives with a configurable in-app notice. Verified all six named and custom ranges, the midnight boundary, currency separation, CSV quoting and formula protection, archived download isolation and monthly notice idempotency. Rendered and visually inspected the two-page PDF, including its embedded Devanagari text and numbered pages.

Interview point: integer minor units make totals predictable and retaining the source currency means an export never needs a live exchange-rate lookup.

## Phase 2 · Payment tracking

Added permission-gated Kotlin NotificationListenerService capture, four package adapters, the encrypted persistent queue, retrying WorkManager synchronization, a scoped device credential and interactive category review. The web and debug Android simulators are labeled. Verified all four Android parser tests with synthetic inputs and exercised concurrent identical submissions, shared-reference duplicates, failed and pending status handling, device revocation, category review and exclusion of simulated records in MongoDB.

Interview point: a unique wallet ledger key protects money totals, and a separate event key records which notification was delivered. A shared UPI reference deduplicates across apps. Without it, independent events remain separate if their identity differs.

## Phase 3 · Bills and reminders

Added all six supported recurrence types, an occurrence-level calendar, manual and transaction-backed payments, confidence-scored recurrence suggestions, reminders and outstanding-bill forecasts. Tested calendar edge cases, the occurrence payment states, exact and ambiguous matching, due reminder deduplication, and the connection to budget and statement totals.

Interview point: the bill definition describes the schedule. Each occurrence has its own due date and state. Ledger transactions link to an occurrence so paying a bill never needs to create a second ledger expense.

## Verification record

- Six Node test cases passed, including the integration suite against MongoDB 8.0.12.
- Four Kotlin parser test cases passed. Android lint, debug and unsigned release builds completed, and the debug APK signature passed verification.
- Frontend lint and production build passed. Headless Chrome exercised desktop and mobile navigation, bill edits and partial payment, payment simulation, category changes, device key issuance, statement PDF and CSV downloads, preferences and the income-versus-expense trend.
- ADB listed no physical devices. Notification delivery from installed payment apps, device-side offline recovery, actionable alerts and real device reminder timing still need a physical-device check. Tests used synthetic fixtures and establish no real-world accuracy rates.
- These changes were prepared on a local Git branch. See [setup and known limits](FINANCE_FEATURES.md) for the physical-device workflow and deployment constraints.

To reproduce the Chrome smoke test, run the backend and frontend against a disposable local database and set `BROWSER_EXECUTABLE` to a Chrome or Chromium executable. Run `npm --prefix frontend run test:browser`. Set `WALLET_BROWSER_URL` and `WALLET_API_URL` for nondefault addresses. The smoke script creates a test account and synthetic records in that database.
