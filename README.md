# My Wallet

My Wallet tracks income, expenses, bills, budgets, and savings across a React web app and a Kotlin Android companion. It supports local categorization, receipt and description entry, spending forecasts, and a grounded assistant. The [production readiness guide](docs/PRODUCTION_READINESS.md) covers the release package, verification, and private staging.

| Feature | What you can do |
| --- | --- |
| Personalized categorization | Get local model suggestions for manually entered expenses and detected payments. Review uncertain categories and teach your account a merchant preference by correcting a category. See [model documentation](docs/ML_CATEGORIZATION.md) and [synthetic benchmarks](docs/ML_EVALUATION.md). |
| Reports & statements | Choose a daily, weekly, monthly, quarterly, yearly, or custom range. Export PDF or CSV, print, and configure monthly statements with in-app notifications. |
| Link payment apps | Pair the Kotlin Android companion, select payment apps, and review detected outgoing INR payments. The app can queue detections offline and retry without duplicating a previously imported event. The web simulator is labeled and has separate totals. |
| Bills & reminders | Set one-time or recurring bills, use a due-date calendar, record partial payments, review suggested recurring charges and payment matches, and see upcoming costs in forecasts and budgets. |
| Quick Add and offline sync | Add expenses and income from the Android widget, and sync saved drafts when connectivity returns. [Android Quick Add](docs/ANDROID_QUICK_ADD.md) |
| OCR and text entry | Scan a receipt or describe an expense, then review and explicitly confirm the entry. [Receipt and text entry](docs/RECEIPT_AND_TEXT_ENTRY.md) |
| Forecasts and anomalies | Review upcoming costs, budget outlooks, and anomalies based on completed wallet records. [Spending intelligence](docs/SPENDING_INTELLIGENCE.md) |
| Grounded AI assistant | Ask questions that reference verified records within your account, with optional, consent-based provider selection. [Assistant architecture](docs/GROUNDED_AI_ASSISTANT.md) |

## Screenshots

![Wallet dashboard with synthetic accounts and transactions](docs/screenshots/phase-2/dashboard.webp)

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

## Run on Windows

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

1. Open **Transactions → Add transaction**. Enter an example expense of ₹350 for Zomato with the note `restaurant dinner meal delivery`. The editor previews a category suggestion and why it was chosen.
2. To teach your account a preference, select a different category and save. Try adding another synthetic expense for the same merchant. The editor shows **Your preference**.
3. Open **AI insights** to review uncertain expenses, recent suggestions, category corrections, merchant preferences, and the model's held-out synthetic results.
4. Use **Link payment apps → Simulator** to try payment reviews without affecting real totals or preferences.

The packaged model runs locally without Python or an external AI service. The benchmarks use synthetic Indian payment descriptions. Physical Android delivery and real-world categorization accuracy still require verification.

## Android Quick Add widget

Pair the companion, long-press a blank area of the Android home screen, open **Widgets**, and add **My Wallet**. Tap **Add expense**, enter an amount, and save. Resize the widget to show totals, income entry, and sync status. Amounts are hidden by default and can be shown from the companion's privacy setting.

[Widget setup, offline sync, and testing](docs/ANDROID_QUICK_ADD.md)

## Connect a physical Android phone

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

## Known limitations

- Android notification parsing is implemented for the Google Pay India, PhonePe, Paytm, and BHIM package IDs. Automated checks used synthetic inputs. Live formats, offline recovery, and alert timing still need a physical-device test.
- Payment tracking depends on the notification Android delivers and your permission settings. Notifications may lack a merchant or UPI reference. Refunds and reversals appear in history when recognized and do not automatically adjust a previous expense. Web and iOS users can use manual entry and the web simulator.
- Statements use personal wallet records. They carry no bank verification. PDF file sharing depends on browser support and falls back to a download. The server must be running for monthly jobs and web reminders. Android may delay an already scheduled local reminder under power restrictions.
- Source and test commands live in [Development and verification](DEVELOPMENT.md). See [Finance features](FINANCE_FEATURES.md), [Architecture](ARCHITECTURE.md), and the [Finance API](API.md) for details.
