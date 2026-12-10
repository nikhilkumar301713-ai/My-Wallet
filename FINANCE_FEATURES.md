# Reports, payment tracking and bills

## Run locally

Install Node.js 22 or later and start MongoDB. From the repository root, copy `backend/.env.example` to `backend/.env`. Set `MONGODB_URL` and assign a random value to `JWT_SECRET`. Run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` to generate a secret. The web defaults target the local API. Copy `frontend/.env.example` to `frontend/.env` to change them.

```text
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend start
```

In a second terminal run `npm --prefix frontend run dev`. Open the address Vite prints, register with email and password, and use the sidebar or mobile menu. Google sign-in is optional and requires the same OAuth client ID in the two environments. The baseline deployment link in the repository points at an existing site.

## Reports & statements

Select a day, week, month, quarter, year or inclusive custom range. Weeks start Monday, and the report uses India Standard Time. A transaction at midnight belongs to the day it enters. The summary separates currencies and calculates savings as recorded income minus recorded expenses. Budget comparisons use each full monthly category limit against actual spending within the selected dates.

Download the charted PDF or the CSV, print the browser statement, or share the PDF using the browser's native share sheet. Browsers with limited file sharing download the PDF instead. The PDF embeds a Latin and Devanagari typeface for transaction text. CSV preserves Unicode and is the right format for scripts outside the PDF font's coverage. Exports are labeled personal wallet records. A device notification can flag a payment, while only a bank can verify its statement. [Web Share specification](https://www.w3.org/TR/web-share/)

With the backend running, the finance worker checks every 15 minutes and generates the latest completed calendar month for eligible accounts. The report archive stores the original PDF and CSV together with a small summary when the files fit the archive limit. The UI allows separate controls for automatic generation and in-app statement-ready notifications. A combined export over 8 MB uses a fresh query of that period at download time. For scaled deployments use one designated worker instance by setting `FINANCE_WORKER=off` on other API instances. The worker runs while an instance is awake. It does not provide historical backfill across extended downtime, and the reminder inbox catches up for the last two days.

## Link Payment Apps

Install JDK 17 and Android SDK platform 35 with build-tools 35.0.0. Open `android/` in Android Studio or run the wrapper from that directory.

```text
./gradlew testDebugUnitTest assembleDebug assembleRelease lintDebug
```

Use `gradlew.bat` on Windows. The debug APK appears under `app/build/outputs/apk/debug`. Release output requires your signing key before distribution.

1. On the web, sign in and open **Link payment apps**. Create an Android device key.
2. Open **My Wallet** on Android. Enter the API server origin without `/api`, and paste the device key. Use HTTPS with a trusted certificate. In a local debug build with a phone attached, run `adb reverse tcp:8000 tcp:8000` and use `http://127.0.0.1:8000`. The standard Android emulator uses `http://10.0.2.2:8000`.
3. Select payment apps, grant notification access in Android Settings, and grant permission for My Wallet alerts on Android 13 or later. An app selection controls intake, and Android Settings controls the operating system permission.
4. Review detected expenses through the Android alert or the web detection history. Confirm the category, choose another, or ignore the alert. Previously confirmed merchant categories feed later suggestions.
5. Disconnect on the phone to clear local history and pending data. Revoke device keys from the web for remote disconnection. The existing Transactions screen can delete imported expenses individually.

The native listener supports adapters for the package IDs used by Google Pay India, PhonePe, Paytm and BHIM. It uses the notification timestamp as the observed time. Pending, failed, refunded and reversed detections appear in history when recognized. The ledger automatically books successful outgoing INR payments. Refunds and reversals do not adjust previously booked payments automatically.

Android notifications may omit merchants or references. Ambiguous amounts and unrelated notification formats are skipped. A scoped device key authorizes normalized event submissions, so the records provide tracking evidence rather than bank verification. Matching references deduplicate across apps and a hashed Android event identity deduplicates redelivery. Different notifications without a shared reference may require review as separate records. The encrypted offline queue retries when connected, and tokens expire after 180 days. Events older than 90 days require manual entry.

Physical Android verification is required before advertising compatibility with any installed payment app. Payment app versions, languages, OEM restrictions, Android notification redaction, force-stop behavior and sideloaded restricted settings can affect detection. The adapter fixtures and simulators are synthetic. The iOS and web surfaces can use manual entry and the web simulator. The Android listener depends on the Android OS notification access grant and is unavailable there. [Android notification listener](https://developer.android.com/reference/android/service/notification/NotificationListenerService) · [Android alert permission](https://developer.android.com/develop/ui/views/notifications/notification-permission) · [Apple User Notifications](https://developer.apple.com/documentation/usernotifications)

## Bills & reminders

Set a first due date, expected amount and currency, category, recurrence and optional merchant. Positive reminder offsets are days after the due date. Negative offsets are days before it. Zero is the due date. Monthly and quarterly dates retain the original day of month when possible. For example, a January 31 bill lands on February 28 or 29, then March 31.

Payments apply to individual due dates. An outstanding amount besides zero can be marked unpaid, partially paid or overdue. Manual payment adjustments update the bill record without creating a second ledger transaction. An exact merchant, currency and remaining-amount match within ten days links automatically when unique. Review possible partial or ambiguous matches in the detection history. An ignored category prompt never discards the expense.

Scan for recurring charges to propose the next due date and expected amount. Confirm a proposal before it creates a recurring schedule. The bill planner reports planned subscription costs in the current month and calendar year, includes outstanding bills in the 30-day expense forecast, and compares outstanding utilities against budget allowances. Monthly statements also include the relevant bill rows.

The web bell shows due reminders inside the app. A paired Android device syncs up to 30 days of schedules, stores reminder text encrypted and can deliver already synced local alerts while offline. Timing is approximate under Android background scheduling and power restrictions. Changed or paid bill schedules cancel pending Android work on the next sync. [Android WorkManager scheduling](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work)

## Verification commands

```powershell
$env:TEST_MONGO_URL = "mongodb://127.0.0.1:27017"
$env:JWT_SECRET = "test-signing-value-for-local-tests"
npm --prefix backend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

The integration test connects to a randomly named test database and drops only that database. Without `TEST_MONGO_URL`, the unit tests run and the integration test is skipped. To generate a test PDF, add `TEST_STATEMENT_PDF` with a writable path while running the integration suite.

For the physical phone check, pair a test wallet, enable one known adapter at a time, and verify that a successful payment appears exactly once with the original merchant, amount and timestamp. Repeat with notification permission revoked, app selection off, the companion in the background, airplane mode followed by reconnection, and category confirmation actions. Also test a cached bill reminder while offline, and edit or pay one bill before the next sync to validate cancellation.
