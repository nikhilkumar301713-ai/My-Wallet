# Grounded financial assistant

The assistant answers questions about the signed-in wallet using the same completed ledger, statement aggregation, budgets, bill balances and spending intelligence as the rest of My Wallet. The previous Gemini path transmitted transaction rows and displayed free-form model text. The current path generates financial statements and numerical claims inside the backend. The existing 30-day spending summary, category reviews, forecasts and unusual spending review are still available.

## Architecture

```mermaid
flowchart TD
    UI[AI Insights conversation] --> AUTH[Authenticated ask endpoint]
    AUTH --> PLAN[Deterministic question planner]
    PLAN --> VALID[Read-only tool registry and schema validation]
    PLAN --> FOLLOW[Clarification or read-only refusal]
    VALID --> DATA[Scoped wallet readers and existing calculations]
    DATA --> FACTS[Typed facts, period, coverage and sources]
    FACTS --> RENDER[Deterministic financial wording and formatting]
    FACTS --> GATE[Optional consent and context minimization]
    GATE --> GEMINI[Gemini selects an allowlisted suggestion code]
    GEMINI --> RENDER
    RENDER --> UI
    FOLLOW --> UI
```

1. `POST /api/ai/ask` validates the question, optional currency and explicit consent. Authentication supplies the account. The request cannot contain a user ID.
2. The planner turns bounded question patterns into a tool key and typed arguments. If a material date or currency ambiguity remains, it returns a clarification. Each message is handled independently.
3. The registry rejects unknown tools, unexpected keys, invalid ranges, foreign categories and excessive ranks. Its only data access is through explicitly assigned account-scoped readers. It cannot write to the ledger.
4. The result includes integer minor-unit facts, a date window, an as-of instant, coverage and internal source identifiers. The backend formats amounts and comparison percentages deterministically.
5. With consent, Gemini can choose one predefined contextual suggestion. The provider cannot select or execute tools, produce financial figures, change sources, or add free-form text to the chat.

## Tool registry

All tools receive a validated inclusive `range` and an optional original `currency`. The authenticated user is held separately from arguments.

| Tool | Extra arguments | Verified source |
| --- | --- | --- |
| `get_spending_summary` | Account category ID, exact normalized merchant | Completed statement transaction reader and statement aggregation |
| `compare_periods` | Prior range, optional category ID | Two completed-ledger slices and category contributions |
| `get_category_breakdown` | Rank count from 1 to 10 | Completed expenses grouped by category and currency |
| `get_merchant_breakdown` | Rank count from 1 to 10, optional category ID | Completed expenses grouped by normalized merchant and currency |
| `get_budget_status` | Category ID, forecast requested flag | Monthly budget, statement actuals and optional Phase 5 projection |
| `get_upcoming_bills` | None | Bill schedule and linked payments, within a 31-day window |
| `get_spending_forecast` | Month-end, next seven days or next 30 days, optional category ID | Phase 5 spending intelligence |
| `get_unusual_expenses` | None | Phase 5 review queue, scoped to the last 30 days |
| `get_transaction_details` | Transaction ObjectId | One eligible transaction in the current account |

Historical spending uses the completed-ledger cutoff. Failed, refunded, reversed, simulated and future expenses are excluded. A future transaction detail is explicitly scheduled. A bill's outstanding balance includes its scheduled portion, so that portion is shown within the balance. The forecast reports scheduled entries, outstanding bills and estimates separately. An unusual-purchase flag is an invitation to review. An unfunded currency never inherits an amount from another currency.

Relative questions use the wallet reporting calendar in Asia/Kolkata. “This month with last month” compares equal elapsed days, and named or ISO windows can be compared explicitly. If a month name has no year, the planner uses the most recent matching month for recorded expenses. Currency codes disambiguate symbols such as a bare dollar or yen sign. Without a currency filter, results show each original currency separately.

## Privacy, injection defense and fallback

Gemini is off by default. The control lasts for the current page session. The only provider payload is a tool topic, booleans for whether records or multiple currencies are present, and the suggestion codes it can select. It contains no question, raw notes, merchants, receipt images, credentials, transaction amounts, dates or account identifiers. Notes are omitted from the assistant’s completed transaction read. Merchant and category labels are rendered as plain text, with control characters removed from answer labels. They never become instructions or enter the provider request.

A strict single-key JSON response is required. Any invalid payload, timeout, missing credentials or provider error leaves the wallet answer available. Only one provider attempt is made per answer, with a deadline of about four seconds. The question cap is 500 characters. There are at most 24 requests per account per minute, eight active wallet calls per server process, and three provider calls at a time. Eligible ledger reads are bounded to 5,000 transactions and fail with a narrower-range message if the limit is exceeded. Rate and concurrency controls apply per process.

Missing records, ambiguous dates, incomplete forecasts and failed reads have distinct responses. The page keeps only the latest ten turns in memory and clears them on navigation or reload. It does not send conversation history to the provider.

## Evaluation

Run from the repository root.

```powershell
node backend/scripts/evaluateAssistant.js
```

The fixtures contain synthetic multi-currency wallet slices with completed and scheduled entries, known budget limits, and independently specified expected tool, period, currency and minor-unit amounts. They include the requested questions, clarification cases, future dates, an inaccessible record ID and an injected amount in a transaction note.

| Deterministic check | Local result |
| --- | ---: |
| Expected tool or no tool | 22/22 |
| Expected date or clarification | 22/22 |
| Expected original currencies | 22/22 |
| Expected numeric facts | 22/22 |
| Expected answer, clarification, refusal or no-data state | 22/22 |
| Injected unsupported financial values surfaced | 0/22 |
| In-memory response latency | approximately 3.1 ms median and 9.2 ms p95 |

The latency measurement excludes MongoDB, HTTP and Gemini. The unsupported-claim probe checks the seeded adversarial values; it cannot establish a real-world hallucination rate. MongoDB integration separately verifies isolation with two authenticated accounts, exclusion of future and failed amounts, exact minor units for JPY and KWD, and a linked bill reserve.

The separate provider simulation validates a permitted suggestion, rejects fabricated values, and preserves wallet facts when the provider fails. Unit tests also check timeout and abort behavior. No live Gemini credential was available for this run. The adapter results therefore measure the contract in a controlled simulation. They do not measure live provider availability or latency.

GitHub Actions publishes the execution results and desktop and mobile browser screenshots in the evidence ZIP. The reproduced report can be regenerated with the command above.

## Limitations and interview notes

**What makes a claim grounded?** The backend chooses the tool from supported question patterns, reads the signed-in wallet, calculates with the existing services and formats the answer directly from those facts. The source shows the date range used. Gemini's optional contribution is limited to a general suggestion.

**How are credentials and prompt injections handled?** The model sees a small allowlisted metadata object. The isolated language-model step cannot choose a user or query the database. Its validated selection is translated to a predefined text snippet.

**How do you avoid double-counting?** The completed ledger applies one as-of timestamp. Bill scheduling subtracts completed payments and exposes scheduled amounts within outstanding balances. The forecast uses the existing Phase 5 result with its commitment reconciliation and ambiguity checks.

The planner recognizes a bounded English question set. It can request clarification for unfamiliar phrasing, category names or conflicting ranges. There is no currency conversion, multi-turn follow-up inference, investment advice or assistant write access. Forecasts remain point estimates and apply only to recorded wallet history. Physical phone testing remains paused.
