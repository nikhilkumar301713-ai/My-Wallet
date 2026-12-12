# My Wallet production readiness

The release candidate starts from PR #8's merge commit `86e869eb8b68add3656213a45d5c0779f9360157`. The deployment package serves the React build and Express API from one origin. Staging uses isolated MongoDB data and synthetic accounts. Public deployment, DNS changes, paid services and physical Android testing require separate approval.

## Architecture

```mermaid
flowchart LR
  Web["React and Vite web app"] -->|HTTPS and session cookie| Edge["TLS reverse proxy"]
  Android["Kotlin Android companion and widget"] -->|HTTPS and device key| Edge
  Edge --> API["Node.js and Express"]
  API -->|Owner-scoped queries and indexes| Mongo[("MongoDB")]
  API --> ML["Local categorization, forecasts and anomaly detection"]
  API --> OCR["Sharp and bundled English Tesseract"]
  API --> Jobs["Monthly statements and reminders"]
  API -. "Opt-in, allowlisted suggestion selection" .-> Gemini["Gemini"]
  API -. "Optional mail and profile images" .-> Integrations["SMTP and Cloudinary"]
```

React displays API results, queries the chosen currency and handles explicit confirmation of receipt and text entries. Express owns authentication, account isolation, cash-flow rules, statement generation through PDFKit, ingestion and idempotency. MongoDB stores account records and establishes uniqueness for import IDs and materialized occurrences. Android uses NotificationListenerService for supported payment notifications and Room/WorkManager for durable local storage and retry. Original receipts and OCR text are processed on the API host without persisting uploaded images. The optional assistant provider receives allowlisted suggestion choices rather than private wallet records.

## Audit and regression coverage

| Severity | Finding | Correction and reproduction |
| --- | --- | --- |
| High | Reset codes were stored as plaintext and password changes left signed sessions valid. | Codes are now HMAC digests, time limited and single-use. Wrong attempts are bounded. Password mutations increment a version for web tokens and device credentials. The Mongo suite races two submissions of one code and checks the old session and device key. Legacy signed-in users must sign in again after rollout. |
| High | Avatar multipart uploads were unbounded and used Multer 1.x. | Multer 2.5.0, capped memory storage, byte/type/pixel checks, sanitized re-encoding and bounded processing. Tests send oversized and unsupported payloads. [Multer advisory](https://github.com/expressjs/multer/security/advisories/GHSA-5528-5vmv-3xc2) |
| High | Goal updates accepted internal fields and concurrent contributions could overwrite each other. | Owner-scoped, allowlisted fields and a compare-and-set update. The Mongo suite attempts foreign mutation and internal-field updates, then concurrently submits eight contributions. |
| High | Cookie-write checks could depend on the presented Host, and bearer tokens did not specify issuer or audience. | Exact configured Origin for browser writes, explicit issuer/audience/algorithm validation, Secure and HttpOnly cookies at HTTPS production, and private API caching rules. Mongo regression covers rejected foreign/missing origins and an accepted configured origin. |
| Medium | Distinct bill payments could compete for the same available amount. | One account's bill mutations are serialized within the supported single API process. The concurrent Mongo test checks one success, one conflict and an idempotent retry. |
| Medium | Amounts could be coerced or rounded, and budget recommendations could apply the profile currency to older budget records. | Ledger input validation respects the exact currency precision and rejects non-money inputs. Bill recommendations use the saved budget currency when available. |
| Medium | Raw errors and unchecked runtime configuration made failures harder to diagnose safely. | Production startup validates required configuration, probes MongoDB, waits for model indexes and emits bounded status logs. API errors return intentional messages and omit internal error details. |
| Medium | Statement insights rescanned the full ledger for each currency. | Expense samples are collected alongside totals. The benchmark checks complete output equality against the pre-change revision and measures both implementations. |

### Financial correctness checklist

- Completed cash flow uses one cutoff and excludes future, pending, failed, refunded, reversed and simulated entries. Scheduled payments reserve bill balance and transition when their timestamp is reached.
- Transactions, dashboard, analytics, budgets, forecasts, statements and grounded answers use source records with account scoping. USD, EUR, INR, JPY and KWD fixtures cover original-currency behavior and empty periods.
- Manual and extracted entries, Android Quick Add and detected payments use explicit save or ingestion semantics. Replay and account isolation are covered by Mongo-backed fixtures. Receipt confirmation warns about a recent duplicate. PDF/CSV exports remain personal wallet records.
- Personalized categorization, recurring bill reservation, anomalies, and grounded wallet answers have synthetic fixtures. Live Gemini and provider billing controls require separate verification with an approved key and synthetic data.

## Deploy the release candidate

Use Node 22. The reference image runs as a non-root user on Debian, with the Sharp native library and Tesseract dependency installed through the locked backend packages. Begin pilot sizing at **1 GiB and 2 vCPUs**, then observe memory under uploads, large exports and month-end jobs. This is a pilot configuration. Report generation and OCR can consume significant CPU and memory with larger inputs.

1. Provision private MongoDB with TLS, durable storage, a scoped application user and encrypted backups. Test a connection from the intended service network. Use a replica set or a managed service for production database availability and recoverability. Keep a **single API/worker process**, including during deployment cutover. Avoid rolling overlap while enabling the finance worker or changing bill data.
2. Create configuration in the host secret manager or copy [the production template](../backend/.env.production.example) to a private file outside build context. Generate a unique signing key using a cryptographic generator, for example `openssl rand -hex 32`, and place it directly into secret storage. Keep all database, SMTP, Gemini and Cloudinary credentials out of build arguments. The OAuth client ID, if enabled, is public build configuration and must have the precise HTTPS origin registered.
3. Build the image and run the service behind a TLS proxy on a private container network or the host loopback. Trust one forwarded hop only when the single trusted proxy overwrites incoming forwarding headers and the app port is unreachable to clients. Configure request/body timeouts and authenticated routing at the edge. Preserve the original Host and set the forwarded HTTPS scheme. Set `FRONTEND_URL` to the one public HTTPS origin without a trailing slash. The image compiles the frontend against `/api`.
4. Wait for readiness and perform the staging checklist below using synthetic data. Before switching traffic, review Mongo index creation against a copy of existing data, including the optional unique Google account ID index. If duplicate external identities exist, resolve them before cutover. Snapshot the database, keep the previous image, and verify rollback without assuming existing sessions survive.
5. Route only healthy instances at `/health/ready` and monitor `/health/live`, repeated 5xx responses, CPU/memory, disk usage and missed worker cycles. Keep authorization headers, cookies, receipt bytes, request/response bodies and sensitive query strings out of access logs and telemetry. Expire staging evidence on a short retention period.

```sh
docker build -t my-wallet:candidate .
docker run --rm --name my-wallet --env-file /secure/wallet.env \
  --read-only --tmpfs /tmp:size=64m --cap-drop ALL --security-opt no-new-privileges \
  --memory 1g --cpus 2 -p 127.0.0.1:8000:8000 my-wallet:candidate
curl --fail --silent http://127.0.0.1:8000/health/ready
```

The proxy can reach port 8000 via loopback in this example. The container must separately be able to reach its configured MongoDB endpoint. The built image only needs writable temporary storage. Its readiness probe returns 503 while MongoDB is unreachable. For hosting, consider a small always-on container and managed MongoDB with backups. Render's free web service can sleep when idle, which delays its in-process reminder and statement jobs. Verify the hosting terms, resource limits and charges before obtaining approval. [Render free-tier behavior](https://render.com/docs/free) · [Render Docker deployment](https://render.com/docs/docker)

### Backup and recovery

Schedule encrypted snapshots or point-in-time backups through the database provider. Verify retention, access control and backup age, and rehearse restoration from a backup to an isolated database at least before each release. Use a fresh restore database, credentials from secret storage and no destructive flags. If using MongoDB Database Tools, run logical backups with business writes paused unless the database topology and backup tooling provide a consistent snapshot. A host backup may use `mongodump --archive=/secure/wallet.gz --gzip` with an authenticated tools configuration. Restore into a separately provisioned isolated instance via `mongorestore --archive=/secure/wallet.gz --gzip --nsFrom='wallet.*' --nsTo='wallet_restore.*'`. Confirm record counts, indexes, payment idempotency and completed totals before considering any traffic changes. [MongoDB backup tools](https://www.mongodb.com/docs/database-tools/)

## Verification and reproduction

From the repository root, install locked dependencies with `npm ci --prefix backend` and `npm ci --prefix frontend`. Use a local disposable MongoDB URI in `TEST_MONGO_URL` and a test-only `JWT_SECRET` when running `npm test --prefix backend`. The test suite creates and removes a uniquely named database. Run `npm run lint --prefix frontend`, `npm run build --prefix frontend`, `npm audit --prefix backend`, `npm audit --prefix frontend`, and repeat both audits with `--omit=dev`. Scan the candidate diff with Gitleaks. CI gives the `GITHUB_TOKEN` read-only contents access, disables persisted checkout credentials and uses no deployment secret.

The CI `production-package` job builds the same Dockerfile and uses isolated MongoDB, loopback HTTPS and synthetic accounts. Its artifacts contain browser screenshots, test output, HTTP measurements, release headers and sanitized startup logs. For local reproduction, use the production build and private proxy commands from [the workflow](../.github/workflows/verify.yml). To rerun measurements against private staging, set `WALLET_BROWSER_URL`, `WALLET_API_URL`, `BROWSER_EXECUTABLE` and trust the fixture TLS certificate with `NODE_EXTRA_CA_CERTS`. Then run `node tests/production-performance.cjs` and `node tests/statement-performance.mjs 86e869eb8b68add3656213a45d5c0779f9360157`. The HTTP tool seeds 60 rows across five currencies, warms each endpoint, and uses five isolated Chromium contexts for dashboard render timing. The statement benchmark is in-memory and runs 35 measured iterations over 20,000 rows and 40 currencies, alternating the old and revised code.

Private staging checks include synthetic registration/login, CRUD, OCR and text confirmation, categorization, bills and budgets, monthly report archive and downloads, forecasts, durable anomaly feedback, mobile layout and grounded answers. Account isolation, password reset consumption, race conditions and device revocation are independently checked against MongoDB. SMTP delivery, Google OAuth, Cloudinary and live Gemini need their real optional credentials. No CI command requires those credentials.

### Recorded local staging results

Windows, Node 22.23.1, loopback HTTPS, local MongoDB and Chrome. The MongoDB integration and unit suite passed **31/31** with zero skips. Frontend lint, Vite production compilation and the full desktop/mobile browser regression passed. Production startup returned HTTP 200 at readiness with HSTS and CSP, and login issued a Secure, HttpOnly, SameSite=Lax cookie. Both full and production-only backend/frontend npm audits reported **zero** findings. The package version was also checked against the Multer advisory.

| Operation | Count / concurrency | p50 | p95 | Successful / second |
| --- | --- | --- | --- | --- |
| Transactions HTTP | 32 / 4 | 27.2 ms | 35.5 ms | 136.05 |
| Budgets HTTP | 32 / 4 | 20.4 ms | 29.7 ms | 176.28 |
| Yearly statement HTTP | 32 / 4 | 34.0 ms | 58.5 ms | 97.26 |
| Local assistant HTTP | 12 / 2 | 18.5 ms | 29.3 ms | 98.02 |
| Real OCR HTTP | 5 / 1 | 1071.8 ms | 1121.2 ms | 0.93 |
| Dashboard render | 5 isolated contexts | 419.7 ms | 436.3 ms | — |

All 113 measured HTTP requests succeeded. In-memory statement processing returned identical output and moved from 21.65 ms p50 / 26.93 ms p95 to 11.49 ms p50 / 13.55 ms p95. These are private staging measurements with a small account and a warm API, with no external provider traffic.

## Samsung Galaxy A14 follow-up

Physical testing is paused. The required emulator check does not prove behavior with Samsung One UI or real payment-app notifications. When testing resumes:

1. On the A14, use **Settings → About phone → Software information → Build number** and tap seven times. Then enable **USB debugging** under **Settings → Developer options**. Connect a USB data cable, unlock the phone and accept the computer's debugging fingerprint. Verify the device in `adb devices` before installing the approved test APK.
2. For a debug build and local testing, run `adb reverse tcp:8000 tcp:8000`; use `http://127.0.0.1:8000` in the companion. For release testing, use the approved HTTPS origin with a publicly trusted certificate, with no `/api` suffix. Sign in on the web using a dedicated test account, generate a key in **Link payment apps**, and pair the companion without sharing the key in screenshots or logs.
3. Open notification access from the companion, grant permission to My Wallet, and select the supported payment apps. Enable ordinary app notifications for category and bill prompts. On recent Android versions a sideloaded app may require **App info → More options → Allow restricted settings** before authorizing notification access.
4. Begin with a labeled synthetic test. Check category confirmation and duplicate replay, break the connection and check the offline queue after restarting, restore connectivity and verify one account-scoped entry. Revoke the key and verify that sync stops. Any ordinary payment is a separate user-controlled step approved by the account holder.

See [Android Quick Add](ANDROID_QUICK_ADD.md) and [the Android device guide](https://developer.android.com/studio/run/device).

## Remaining release gates

- No production hostname or public deployment exists for this candidate. Publishing requires approval for a host, budget, secure credentials and any DNS changes. A public rollout should follow verification of TLS, DB restore, edge throttles and operational alerting in the selected environment.
- Account-level locks and in-process limits apply only within one API process. Horizontal scaling requires distributed reservation controls, shared throttling and a singleton finance worker. Limit direct access to the application and serialize rollouts.
- Original currency is preserved. Bank verification, generalized payment-app APIs and cross-currency conversion are outside these statements. Broad historical statements can still read many rows. Benchmark realistic account sizes before capacity commitments.
- Device permission and production backend reachability on a real A14 remain unverified. Optional provider integrations remain unverified until configured and exercised with authorization.
