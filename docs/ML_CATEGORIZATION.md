# Personalized expense categorization

## What was already in My Wallet

Payment categorization used six regular-expression rules. The rules yielded 0.80 when a merchant matched, while the default category received 0.25. A unique majority among up to 250 recent confirmed expenses with the same normalized merchant took precedence and returned the smaller of 0.98 and 0.82 plus 0.04 per matching vote. Those were heuristic scores. Manual entry required a chosen category. Category review updated the ledger, and payment history could indirectly influence subsequent votes.

Bill suggestions use repeated merchant charges, calendar intervals and a robust amount estimate. Forecasts use transaction statistics and upcoming bills. Existing AI Insights can use local summaries and optional, explicitly enabled Gemini features. Expense categorization now runs separately from Gemini and uses no external provider.

## Training data and reproducibility

The original synthetic dataset specification is in [catalog.json](../ml/catalog.json) and [train.py](../ml/train.py). It covers 13 categories and 130 merchant examples including familiar Indian brands and invented names. Amounts, payment methods, spelling variations, noisy descriptions and UPI-style strings are generated from a fixed seed. All rows are fictional. Brand names provide vocabulary and imply no affiliation. The original generated records and catalog annotations are dedicated under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). No external transaction dataset or private financial records contributed to training.

Use a separate Python environment on Windows from the repository root. Python is needed for training and evaluation. The web application can run the committed model with Node.js alone.

```powershell
py -m venv "$env:TEMP\my-wallet-ml"
$mlPython = "$env:TEMP\my-wallet-ml\Scripts\python.exe"
& $mlPython -m pip install -r ml/requirements.txt
& $mlPython ml/train.py --dataset "$env:TEMP\my-wallet-synthetic.csv"
node ml/report.mjs
```

The training script uses 2,340 records with audited parent-brand groupings. There are 1,476 training, 414 validation and 450 test records. Features are fitted on training only. Validation determines the selective prediction threshold and fallback policy. The test split uses held-out merchant families. It still shares the catalog's purpose vocabulary and generator design with training, so it measures transfer within the synthetic corpus. Short merchant-only, misspelled and misleading descriptions are included. There are no production accuracy claims. See the [benchmark and confusion matrix](ML_EVALUATION.md).

## Model and application architecture

```mermaid
flowchart LR
    A[Synthetic catalog] --> B[Python training and evaluation]
    B --> C[Versioned JSON weights and benchmark]
    D[Manual expense] --> E[Express categorization]
    F[Android capture or payment simulator] --> E
    C --> E
    E <--> G[Account-specific correction history]
    E --> H[Transaction category and review]
    H --> I[Dashboard, budgets and statements]
    H --> J[AI Insights]
```

NFKC normalization and lowercasing handle full-width characters and case. Tokenization removes digit strings, punctuation and common payment boilerplate. Word counts and short character sequences capture topics and some misspellings. The features also include coarse INR amount bands and payment method when text is present. TF-IDF increases the influence of terms that are rarer in training, then normalizes the vectors so long descriptions do not dominate. The sparse model coefficients and intercepts are exported to JSON. Node loads them at startup and checks the matching benchmark fingerprint. Python, a model server and API keys are unnecessary at runtime. Increment the artifact version for changes to training data, features or model behavior when retraining.

The deployed policy is logistic regression with a threshold selected on validation for supported suggestions. The unthresholded SVM had higher overall synthetic accuracy. The selective policy was chosen to make abstention measurable using validation scores. Fallback remains available if the artifact cannot load. Run the backend with `CATEGORY_MODEL=off` to exercise the outage path. The app uses saved preferences first, then the versioned model, then a low-confidence review category. When the model is unavailable, it checks historical votes and the original merchant hints. All fallback predictions are presented as needing review. Android still asks the user to confirm the category even for strong model signals.

## Personalization and verification

Saving an explicit category correction records the before/after category on the same account-owned transaction. The change and history append use one MongoDB update. The most recent correction for the exact normalized merchant takes precedence for future predictions. Case, full-width characters and punctuation that normalize to the same merchant do not create separate preferences. Spelling variants that normalize differently still use the global model. Edits to the test simulator do not train the account, and simulator rows stay out of financial totals. Corrections affect the saved category and flow through the ordinary budget and statement calculations. Removing a source transaction also removes its embedded corrections. Removing a category deactivates preferences that refer to it.

The MongoDB test measured **0 of 4** variations assigned to Office Expenses before correcting Zomato, **4 of 4** afterward, and **0 of 4** for a second account. A later Android review changed the first account's saved preference and an outage check verified that the preference still applied. This establishes expected behavior for exact normalized matches on one scenario. It does not measure personalization across merchants or users in production. Global weights remain independent of live account data.

## Interview questions and answers

**Why use machine learning when merchant rules already exist?** A rule only covers the expressions someone wrote. The model also learns associations from transaction wording, amount bands and payment method. This helps when an unfamiliar merchant appears with a recognizable description.

**How did you prevent leakage?** Split by merchant family, then fit the vocabulary, IDF weights and classifiers using training rows only. Use validation for review policy decisions and report test performance on held-out families. A shared synthetic generator still makes the benchmark easier than an independent dataset.

**How do the models differ?** Multinomial Naive Bayes estimates feature evidence per class under an independence assumption. A linear SVM learns decision boundaries that maximize the margin and produces margins by default. Logistic regression learns weighted evidence for the categories and reports a score distribution. The deployed review policy was evaluated with validation-selected abstention and a model-only and rules hybrid comparison.

**What happens when a prediction is wrong?** Edit the saved expense or change the category in a payment review. My Wallet updates the ledger and applies the latest explicit choice to later expenses from that normalized merchant for your account.

**How is the API connected?** `POST /api/categorization/predict` uses the authenticated user's preferences and the checked model JSON. Manual save and payment ingestion call the same Express service. The normalized Android event carries merchant, amount and method where available. The raw notification is not sent to the categorizer.

**How did you measure accuracy and confidence?** Compare predictions with the held-out labels. Macro F1 weights all categories equally, test coverage measures the portion over the review threshold, and covered accuracy evaluates only that portion. The confidence table compares synthetic scores with observed accuracy. The app displays explanations and review states instead of percentage confidence for individual payments.

**What was the hardest engineering problem?** Updating the selected category and correction together without disturbing idempotent payment capture. The pipeline retains the original payment event and ledger keys, and category correction only changes the existing ledger entry.

## Remaining limitations

- Real merchant names, code-mixed text, card descriptors, marketplace purchases and user-defined accounting conventions are more varied than the corpus. The tokenizer is English-oriented and ignores text in other scripts. Amount context is limited to INR.
- A shared merchant can represent several types of purchase. The current preference is the latest exact-merchant correction, with one category per normalized merchant. A later explicit correction can replace it.
- Offline Android events are categorized on backend synchronization. The debug build compiles the notification changes, and existing JVM tests cover the payment parser. Physical notification delivery and offline device behavior remain unverified.
