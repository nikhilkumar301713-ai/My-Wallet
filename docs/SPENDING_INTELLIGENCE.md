# Spending intelligence

Phase 5 adds original-currency spending forecasts, a month-end budget outlook, and private review of unusual expenses. My Wallet computes these features with its existing Node.js and MongoDB stack.

## Existing functionality

- `expenseForecast.js` averages 84 calendar days, requires four active weeks, and projects 30 days of variable spending. It then adds outstanding bill balances. The 84-day formula remains the evaluation benchmark and the existing Bills API keeps its shape.
- Bills already supported recurrence detection, confirmation, reminders, and reservation-aware settlement. Statements, Budgets, and Analytics already used a shared completed-ledger cutoff.
- Saved expense categories still come from the transaction and categorization workflows. Phase 5 uses those categories without changing the personalized model.
- Analytics previously showed historic spending. Budgets showed recorded progress and utility reserves. AI Insights already supported category review and opt-in external AI. Those workflows are still available.

## Architecture and accounting

The authenticated spending-intelligence route loads up to 168 days of eligible expenses and the account’s own bill, category, budget, and review records. It uses one instant to separate completed and scheduled expenses, and Asia/Kolkata dates for buckets and month boundaries. Simulated, pending, failed, reversed, and refunded transactions are ineligible. Currency series remain separate and monetary values use integer minor units.

Analytics displays recorded expenses, commitments, and predicted variable expenses as separate chart series. Month-end spending combines the recorded month-to-date amount with remaining commitments and estimated variable expenses. The seven- and 30-day totals include remaining commitments today. The variable estimates start tomorrow. Current-month overdue bills contribute to today’s commitments.

A bill reserve is net of both completed payments and explicitly linked scheduled payments. A linked scheduled entry appears as a commitment on its own transaction date. A single exact unlinked ledger match can cover an outstanding bill for the forecast when currency, merchant, amount, and proximity to the due date agree. If several bills could cover the same unlinked transaction, combined totals are withheld for that currency until it can be reconciled. Forecast-side inference never writes bill or transaction records. Other scheduled entries offset variable spending estimates for the same day and category. Recurring history uses explicit links or a known recurring definition with a matching currency, normalized merchant, and amount. Utility and subscription commitments map to the corresponding wallet categories where available.

One model is selected per eligible category. Wallet projections sum category forecasts and may estimate sparse categories as a pooled group. If the pooled history also falls short, the wallet projection identifies its partial coverage. Budget warnings use the saved budget currency. The approaching threshold is 85% of the limit. An actual breach, likely breach, and insufficient history have distinct statuses. The UI shows projection-based warnings without numerical risk probabilities.

Anomaly detection uses earlier expenses within an 84-day window and the same currency. Category and merchant amount checks use the median and median absolute deviation (MAD) with a threshold floor of 75% above the median. The frequency check compares the trailing seven days to eight earlier weekly buckets and signals the first crossing. Feedback is stored with a unique account-and-transaction key. Marking an expense expected or dismissing it suppresses that alert. These alerts identify unusual spending for review.

## Reproduce the evaluation

Run from the repository root.

```powershell
node backend/scripts/evaluateSpending.js
npm.cmd --prefix backend test
npm.cmd --prefix frontend run test:browser
```

Set `TEST_MONGO_URL` for integration tests. The browser suite uses a running disposable API and frontend and reads `WALLET_API_URL`, `WALLET_BROWSER_URL`, and Chrome’s `BROWSER_EXECUTABLE`. Set `WALLET_SCREENSHOTS` to capture screenshots. GitHub Actions runs these checks and archives the JSON and screenshots.

### Forecast results

The candidates are the 84-day calendar mean, 28-day calendar mean, exponentially weighted mean with a 14-day half-life, and a 56-day weekday mean blended with its pooled average. The selector minimizes seven-day absolute error on up to four non-overlapping folds. Every fold uses only the preceding days. Ties favor the benchmark. Forecasts require at least 28 days since the first observed variable expense and four active weeks. With fewer than two usable folds, the model uses the 28-day mean.

The fixture generates 370 synthetic INR days in four categories with weekday effects, drift, a step change, and irregular purchases. Seven outer forecast origins hold out the next 7 or 30 days. The selected model only sees data preceding each outer origin. MAE and RMSE are in paise. WAPE divides total absolute error by total observed spending.

| Horizon | Candidate | MAE | RMSE | WAPE |
| --- | --- | ---: | ---: | ---: |
| 7 days | 84-day benchmark | 47,834.57 | 56,745.10 | 10.57% |
| 7 days | 28-day mean | 43,565.14 | 50,104.60 | 9.63% |
| 7 days | Exponentially weighted | 52,576.14 | 59,589.43 | 11.62% |
| 7 days | Weekday blend | 44,121.00 | 53,164.54 | 9.75% |
| 7 days | Selected per category | 40,119.43 | 47,231.94 | 8.87% |
| 30 days | 84-day benchmark | 149,364.71 | 186,674.85 | 7.63% |
| 30 days | 28-day mean | 123,725.57 | 148,075.33 | 6.32% |
| 30 days | Exponentially weighted | 162,344.14 | 181,430.10 | 8.29% |
| 30 days | Weekday blend | 121,663.71 | 158,712.15 | 6.21% |
| 30 days | Selected per category | 116,295.14 | 147,008.46 | 5.94% |

Thirty-day category WAPE changed from 14.24% to 10.52% for Groceries, 12.35% to 8.80% for Transit, 6.44% to 8.34% for Dining, and 17.08% to 18.66% for Shopping. The JSON includes category MAE and RMSE for every candidate. The cold-start test abstains on dense histories through 21 days and sparse histories through 35 days. At 28 days on a constant 100-paise daily series, the 28-day fallback has zero seven-day error and the 84-day benchmark underestimates by 467 paise.

### Anomaly results

| Method | True positives | False positives | Missed labels | Precision | Recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rolling category amount MAD | 2 | 0 | 2 | 1.00 | 0.50 |
| Rolling merchant amount MAD | 2 | 0 | 2 | 1.00 | 0.50 |
| Category, merchant and frequency | 3 | 0 | 1 | 1.00 | 0.75 |

The fixture has four injected labeled events. These results compare methods on those events. Real precision and recall require independently labeled real-world transactions. All evaluation records are synthetic.

## Difficult cases and limitations

A single wallet typically has few observations per category or merchant. The candidate models are inexpensive to fit on short histories, and each can be explained to the account owner. A handful of seven-day folds can still select a weaker method at 30 days. Cold start, irregular spending, ambiguous bill matches, cash expenses missing from the wallet, and retrospective category edits remain sources of uncertainty. Prior-month arrears are outside the forecast. Synthetic backtests do not simulate retrospective edits. Point estimates have no measured prediction-interval coverage. Budget warnings are deterministic thresholds because real-world calibration data is unavailable.

## Interview questions

**How do you prevent look-ahead?** A forecast receives only complete days before its origin. Nested historical model selection also stops at each fold’s start. Anomaly comparisons use strictly earlier transactions in the same currency.

**How do you prevent double-counting?** Completed linked payments reduce the bill balance and enter recorded expenses once. Future linked payments reduce the available bill reserve and enter commitments once. A unique exact unlinked match can reduce the reserve for the forecast only.

**Why use MAD and simple models?** Few personal observations are available per category and merchant. MAD is robust to an isolated large value and provides a threshold the user can inspect. Short-horizon averages and weekday effects can be evaluated without expensive infrastructure.

**How do you protect account data?** The verified account scopes every read and review write. Feedback uses a compound unique index. Phase 5 computes its models locally in My Wallet. The existing external AI workflow still requires opt-in.
