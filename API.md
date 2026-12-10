# Finance API

All routes below are relative to `/api`. Web endpoints use the existing session cookie or application JWT. Android device routes require a separately issued scoped bearer key. Calls for records owned by another account return no record.

## Statements and notifications

| Method and route | Result |
|---|---|
| GET /reports/statement | Report JSON with summary, budgets, bill rows and recorded transaction history |
| GET /reports/statement/pdf | A4 PDF with charted breakdowns, tables and page numbers |
| GET /reports/statement/csv | UTF-8 CSV statement with complete transaction rows |
| GET /reports/monthly | Monthly archives and generation preferences |
| PUT /reports/monthly/preferences | Save boolean `enabled` and `notify` settings |
| GET /reports/monthly/:month/:format | Archived `YYYY-MM` statement in PDF or CSV |
| GET /reports/notifications | Latest bill and statement notices |
| PUT /reports/notifications/read | Mark the current user's notices read |

The statement uses `period=daily|weekly|monthly|quarterly|yearly|custom`. Supply `anchor=YYYY-MM-DD` for named periods or `start` and `end` for custom. Both custom dates are inclusive in India Standard Time. Pass `currency=INR` or another supported code to scope the JSON, PDF or CSV statement to that currency. The JSON contains `availableCurrencies` for the selected period and uses integer minor units. Omitting the filter returns separate totals for all currencies. `GET /reports/trend` accepts the same currency filter for completed activity in that currency.

## Payment capture

| Method and route | Result |
|---|---|
| GET /payments | App-level detection stats, paginated history, device keys and demo totals |
| POST /payments/devices | Create a scoped key and return the key once |
| DELETE /payments/devices/:id | Revoke a scoped key |
| PUT /payments/review/:id | Confirm, change or ignore a category suggestion |
| POST /payments/simulate | Create a labeled demo event through ingestion |
| GET /payments/device/session | Verify device pairing |
| DELETE /payments/device/session | Disconnect the current device key |
| POST /payments/device/events | Submit normalized device event |
| POST /payments/device/simulate | Submit a labeled Android parser fixture |
| GET /payments/device/review/:id | Expense categories with the suggested choice first |
| PUT /payments/device/review/:id | Confirm, change or ignore a category suggestion |
| GET /payments/device/reminders | Due-reminder schedule to cache locally |

Events carry `eventId`, `packageName`, `observedAt` (UTC milliseconds), `status`, optional `merchant` and `reference`, and a positive integer `amountMinor` for successful events. The currency is INR and the direction is outgoing. Reuse the normalized event ID on retries. A review uses `{ "action": "confirmed", "category": "<optional expense category ID>" }` or `{ "action": "ignored" }`.

## Bills and forecasts

| Method and route | Result |
|---|---|
| GET /bills | Definitions, occurrence calendar, subscription totals, forecast and reserve recommendations |
| POST /bills | Create a bill or confirm a `predictionKey` |
| PUT /bills/:id | Update a bill definition and future unpaid occurrences |
| GET /bills/predictions | Compute recurring payment suggestions from the ledger |
| PUT /bills/occurrences/:id/paid | Set the manual contribution with `manualPaidMinor` |
| GET /bills/matches/:id | Inspect possible bill matches for a transaction |
| PUT /bills/matches/:id | Confirm the selected `occurrence` |

Bill occurrences include `paidMinor` for manual contributions and completed linked payments, `scheduledMinor` for eligible linked payments with a future timestamp, and `remainingMinor` for the balance still unpaid. Reserved scheduled amounts reduce what can be linked or recorded manually. They move into `paidMinor` when their timestamp is reached.

A bill has `name`, `merchant`, `category`, `currency`, `expectedMinor`, `startDue`, `recurrence`, `customDays` for custom schedules and `reminderOffsets`. List queries use optional inclusive `from` and `through` dates. The expense forecast uses up to 12 weeks of ledger history. The baseline is the historical average of variable expenses after excluding allocated bills and recognized recurring merchants. The 30-day total adds the outstanding scheduled bills. When variable history covers fewer than four spending weeks, the forecast returns scheduled costs and omits a variable estimate.
