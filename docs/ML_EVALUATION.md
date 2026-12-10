# Expense model benchmark

All results are from generated synthetic payments. The validation and test partitions hold out merchant families. The test set was used for reporting after the review threshold and routing policy were chosen on validation.

**Selected policy:** Selective logistic regression (my-wallet-tfidf-lr-v1)

The existing rules are measured at cold start, before account history exists. The exact-merchant baseline uses aliases from training and defaults to Other when there is no match. Every held-out test merchant family is unknown to training, including rows where the merchant name is unavailable.

| Approach | Validation accuracy | Validation macro F1 | Test accuracy | Test macro precision | Test macro recall | Test macro F1 |
| --- | --- | --- | --- | --- | --- | --- |
| Existing rules (cold start) | 15.94% | 10.37% | 11.33% | 8.33% | 10.90% | 5.70% |
| Exact merchant lookup | 8.70% | 1.23% | 8.00% | 0.62% | 7.69% | 1.14% |
| MultinomialNB | 83.33% | 82.87% | 82.67% | 83.38% | 82.27% | 82.53% |
| LinearSVC | 84.06% | 84.08% | 85.33% | 85.41% | 84.62% | 84.71% |
| LogisticRegression | 81.16% | 80.98% | 84.89% | 84.67% | 84.19% | 84.04% |
| Selective logistic regression | 77.05% | 79.93% | 79.78% | 90.63% | 79.27% | 82.56% |
| Hybrid: selective LR + legacy rules | 77.05% | 79.93% | 80.00% | 90.66% | 79.49% | 82.70% |

## Dataset distribution

| Category | Train | Validation | Test |
| --- | --- | --- | --- |
| Bills & Utilities | 108 | 36 | 36 |
| Education | 108 | 36 | 36 |
| Entertainment | 108 | 36 | 36 |
| Food & Dining | 108 | 36 | 36 |
| Groceries | 126 | 18 | 36 |
| Healthcare | 108 | 36 | 36 |
| Investments | 126 | 18 | 36 |
| Other | 108 | 36 | 36 |
| Rent | 108 | 36 | 36 |
| Shopping | 126 | 18 | 36 |
| Subscriptions | 126 | 36 | 18 |
| Transportation | 108 | 36 | 36 |
| Travel | 108 | 36 | 36 |

## Per-category test performance

| Category | Precision | Recall | F1 | Support |
| --- | --- | --- | --- | --- |
| Bills & Utilities | 97.06% | 91.67% | 94.29% | 36 |
| Education | 96.43% | 75.00% | 84.38% | 36 |
| Entertainment | 96.15% | 69.44% | 80.65% | 36 |
| Food & Dining | 92.59% | 69.44% | 79.37% | 36 |
| Groceries | 90.91% | 83.33% | 86.96% | 36 |
| Healthcare | 100.00% | 94.44% | 97.14% | 36 |
| Investments | 100.00% | 66.67% | 80.00% | 36 |
| Other | 31.53% | 97.22% | 47.62% | 36 |
| Rent | 100.00% | 75.00% | 85.71% | 36 |
| Shopping | 90.63% | 80.56% | 85.29% | 36 |
| Subscriptions | 92.31% | 66.67% | 77.42% | 18 |
| Transportation | 90.63% | 80.56% | 85.29% | 36 |
| Travel | 100.00% | 80.56% | 89.23% | 36 |

## Test confusion matrix

Rows show the true category and columns show the predicted category. Column indices follow the row order.

| True category | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Bills & Utilities | 33 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 0 | 0 | 0 | 0 | 0 |
| 2. Education | 0 | 27 | 0 | 0 | 0 | 0 | 0 | 7 | 0 | 0 | 0 | 2 | 0 |
| 3. Entertainment | 0 | 0 | 25 | 0 | 0 | 0 | 0 | 10 | 0 | 0 | 1 | 0 | 0 |
| 4. Food & Dining | 0 | 0 | 0 | 25 | 0 | 0 | 0 | 11 | 0 | 0 | 0 | 0 | 0 |
| 5. Groceries | 0 | 0 | 0 | 0 | 30 | 0 | 0 | 6 | 0 | 0 | 0 | 0 | 0 |
| 6. Healthcare | 0 | 0 | 0 | 0 | 0 | 34 | 0 | 1 | 0 | 0 | 0 | 1 | 0 |
| 7. Investments | 0 | 0 | 0 | 0 | 0 | 0 | 24 | 10 | 0 | 2 | 0 | 0 | 0 |
| 8. Other | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 35 | 0 | 0 | 0 | 0 | 0 |
| 9. Rent | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 9 | 27 | 0 | 0 | 0 | 0 |
| 10. Shopping | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 6 | 0 | 29 | 0 | 0 | 0 |
| 11. Subscriptions | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 4 | 0 | 1 | 12 | 0 | 0 |
| 12. Transportation | 0 | 0 | 0 | 2 | 2 | 0 | 0 | 3 | 0 | 0 | 0 | 29 | 0 |
| 13. Travel | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 6 | 0 | 0 | 0 | 0 | 29 |

## Review threshold and score reliability

The validation-selected threshold was 0.275. On the test split, 80.67% met the review threshold, with 95.04% accuracy on those rows. The top-label Brier score was 0.253723 (lower is better). The app shows review states because the scores have only been checked on synthetic data.

| Mean model score | Observed correct |
| --- | --- |
| 15.05% | 15.15% |
| 30.60% | 76.33% |
| 50.56% | 100.00% |
| 67.55% | 100.00% |
| 84.32% | 100.00% |

## Prediction latency

Node v22.23.1 in-process scoring on Windows took 0.0433 ms median and 0.1465 ms p95 across 2,500 warm predictions over six held-out examples. This includes text features and scoring. Python median for scikit-learn scoring on one already vectorized example was 0.4197 ms. Database and HTTP time are outside these measurements.

Reproduce using python ml/train.py followed by node ml/report.mjs. See [implementation and limitations](ML_CATEGORIZATION.md).
