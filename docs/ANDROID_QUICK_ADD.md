# Android Quick Add and offline entry

## Set up the widget

1. Build the Android debug APK with JDK 17, Android SDK Platform 35 and Build Tools 35.0.0. From the repository root run `android\gradlew.bat -p android :app:assembleDebug` on Windows. The APK is under `android/app/build/outputs/apk/debug/`.
2. Start the web app, backend and MongoDB. In the web app open **Link payment apps** and create a device key. Open My Wallet on Android and paste the key and your backend origin. An Android emulator can reach a backend listening on the host via `http://10.0.2.2:8000` in a debug build. Use the actual port if it differs. The release app requires HTTPS. Keep the device key private.
3. Press and hold an empty spot on the home screen. Open **Widgets → My Wallet**, add the widget, then drag the size handles to expand it. Samsung One UI may put **Widgets** in the bottom editing toolbar. Home-screen grid and launcher versions can change the sizes that fit.
4. Tap **Add expense** or **Add income**. Enter an amount in the shown account currency, optionally choose a category, and tap **Save**. Merchant, notes, payment method, and date/time are under **Optional details**. Synced custom categories are available in the category picker. Manage categories in the web wallet.
5. From the companion, open **View Quick Add sync status** to inspect the queue or retry failures. The widget hides amounts by default. Change **Hide financial amounts on the home screen** in the companion and tap the expanded widget's status to refresh.

Quick Add requires pairing once. Android notification access and alert permission remain optional for manual entry. Those permissions are used by the existing payment detection and reminder features.

## Architecture

```mermaid
flowchart LR
    A[Android home-screen widget] --> B[Quick Add activity]
    B --> C[Encrypted device draft]
    C --> D[Existing WorkManager upload worker]
    D --> E[Device-scoped Express API]
    E --> F[Account ledger and MongoDB unique key]
    F --> G[Reports, budgets and bills]
    E --> H[Private widget snapshot]
    H --> A
```

The widget uses Android's AppWidgetProvider and RemoteViews. Launcher size determines the compact or expanded layout. The lightweight activity writes a UUID, account identifier, minor-unit amount, currency, type, categories, merchant, notes, timestamps and sync state to the existing Android Keystore-backed encrypted SharedPreferences. The UI acknowledges a save only after the storage commit. Offline entry uses the last cached categories and currency, or allows an uncategorized entry. Online suggestions go through the existing local backend model and account preferences. A correction is recorded only when the submitted suggestion identifier matches the model suggestion for the saved fields.

The shared WorkManager worker requires a network, keeps the UUID stable across retries, and backs off when the connection or server fails. A draft left in Synchronizing is eligible when work resumes. HTTP validation and identifier-conflict responses preserve the draft in Failed. A revoked credential moves pending drafts to Authentication required and clears the snapshot. Re-pair the **same account and backend origin** to recover those drafts. Disconnecting clears credentials and cached wallet values while retaining encrypted account-bound drafts. Clearing Android app data removes local drafts.

MongoDB enforces a unique account and ingestion key. Replaying the same payload returns the original transaction ID. A conflicting payload with the same UUID returns HTTP 409. Entries are labeled **Android Quick Add** and treated as manual wallet records. They use the same original-currency reports, budgets and eligible bill matching as the rest of the ledger. Future-dated entries appear as Scheduled. A synchronized entry's local history retains the status and creation time while the ledger holds its financial details. Deleting a synchronized entry from the web removes the ledger row that stores its replay key.

Device endpoints live under `/api/payments/device/widget`. The GET returns completed totals and cached category data only for the paired account. POST `/suggest` uses the existing categorizer. POST `/transactions` accepts account-bound manual entries. The backend limits requests per device and preserves the existing key issuance and revocation workflow.

## Refresh and privacy

The widget displays actual completed expenses and remaining budget in the account currency. It labels stale or missing totals. Successful upload or detection updates the cache. A category review, explicit refresh, and periodic reconciliation can also request an update. The worker avoids ordinary snapshot requests within 15 minutes of the previous refresh. Periodic refresh is scheduled every six hours and actual delivery depends on Android power, network, and background scheduling. Budget changes made in the web app appear after the next refresh. Samsung battery restrictions and a force-stopped app can delay work. Open the companion again if Android has suspended it.

The amount visibility toggle is device-local. Drafts are separated by account and server origin, encrypted at rest, and hidden from other pairings. Device credentials stay in the existing encrypted store. The test suite and recordings use synthetic data.

## Verification and performance

Windows development verification used JDK 17, SDK 35, Node 22 and local MongoDB 8. The API integration suite exercised a ten-request concurrent burst for one Quick Add UUID with one creation and nine replays. The recorded run took **129 ms** for the burst. This measures local HTTP and database behavior. The suite also checked valid and invalid amounts, JPY, income, future expenses, report totals, bill matching, account isolation, credential revocation and personalized category corrections.

The minimal widget path is **open from the launcher → enter an amount → save**. Web manual entry starts inside the signed-in wallet before opening its entry form. That is a comparison of the designed flows. Human entry time, Android encrypted-save latency, end-to-end mobile sync latency and restart recovery rates were not measured in this environment.

JVM tests cover currency precision, retry states, widget size, privacy and date staleness. The Android instrumentation APK contains an isolated fixture for provider registration, encrypted storage reopening, interrupted state, revocation, privacy and account switching. It requires a disposable emulator with the debug app and test APK installed. Run `adb shell am instrument -w com.mywallet.tracker.test/com.mywallet.tracker.QuickAddDeviceChecks` there. Do not run the fixture against an account with real records.

No emulator was available locally. Launcher rendering, emulator screenshots, real device reboot recovery, and actual Android offline-to-online delivery remain unverified. Physical-device testing remains paused.
