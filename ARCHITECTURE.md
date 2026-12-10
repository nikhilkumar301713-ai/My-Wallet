# My Wallet architecture

The web UI, Android companion and background worker share the existing Express API and MongoDB ledger. Adding two new clients for ledger writes would introduce reconciliation issues. Instead, payment ingestion and manual entry both create transactions under the same user-scoped schema. The range-based statement service reads those transactions along with budgets and bill occurrences.

```mermaid
flowchart LR
    A[Android notification listener] --> B[Allowlist and parser]
    B --> C[Encrypted offline queue]
    C --> D[Scoped payments API]
    D --> E[MongoDB transaction ledger]
    E --> F[Dashboard, budgets and analytics]
    E --> G[Statements and monthly archives]
    E --> H[Bill matching and spending forecast]
    H --> I[Occurrences and reminder schedule]
    I --> J[Android local reminders and web inbox]
    D --> K[Category review alert]
    L[React web application] --> D
    L --> E2[Authenticated web API]
    E2 --> E
    E2 --> H
    E2 --> G
```

## Data and consistency

A bill definition stores the recurrence and reminder offsets. An occurrence is keyed by `bill + due` and stores its original expected amount and manual payments. A transaction can point to one occurrence. Its amount contributes to the occurrence during reads. The separate auto-match slot allows only one automatic allocation to an occurrence under concurrent delivery. Changing or deleting a transaction updates the next report and budget query because both read the current ledger.

A unique user-plus-ingestion-key index makes insertion safe under retries. A separate unique event ID allows detection history to show the delivery outcome. Simulated events use a separate identity namespace and stay out of normal financial totals. Statement archives and notices use unique user/month and user/notice keys. The server waits for model initialization before serving traffic.

New financial calculations use integer minor units. The existing `amount` column stays available for compatibility with older readers and records. New budgets store their original currency. Historical budgets without a recorded currency use the account's display currency, which is the only stored unit context for those rows.

## Local modeling

Payment categorization first checks user-confirmed examples for the normalized merchant. It then applies a merchant dictionary and falls back to Other at low confidence. Recurrence detection tests weekly, monthly, quarterly and annual gaps, uses a median for the expected amount and grades timing and amount consistency. Report insights use the largest category, income-versus-expense relationships, budget thresholds and median-based outlier detection. Scores express model heuristics. They have no measured calibration on real users.

The scoped Android key is stored as a digest in MongoDB. On-device secrets and queued payment payloads use AES-GCM with Android Keystore key material. Device access is independent of browser login and can be revoked. The listener uploads normalized fields only. The external Gemini assistant requires consent within the current web session. Automatic categorization, forecasting and statement insights run locally on the application server without an external model.
