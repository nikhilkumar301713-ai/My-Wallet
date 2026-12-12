# Receipt and text entry

## Architecture

Transactions offers **Add manually**, **Scan receipt**, and **Describe expense**. The existing manual editor also reviews extracted drafts. It previews the existing personalized category prediction and sends reviewed category corrections through the existing transaction creation service. Confirmed transactions use the same fields, integer minor currency units, ledger cutoffs, budgets, and statements as manual transactions. Android Quick Add and its device API are independent of these web workflows.

Both extractors return editable fields, their sources, and warnings. Extraction never creates a transaction. Confirmation requires the authenticated owner, an account-bound draft proof with a two-hour lifetime, and an explicit confirmation flag. Each proof saves at most one transaction, including concurrent retries.

## Receipt recognition

Tesseract.js English recognition runs on the My Wallet backend. Its language data and WebAssembly are supplied by pinned npm dependencies. The data directory is set explicitly and caching is disabled. OCR sends no receipt data to an OCR provider or model service. [Tesseract.js local installation](https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md)

Uploads accept static JPEG, PNG, and WebP bytes. My Wallet checks signatures and decodes with Sharp before recognition. The child process rejects invalid images, excessive pixel counts, and animations. It applies orientation and re-encodes a bounded grayscale image. Limits include 5 MiB uploads, 12 megapixels, a minimum of 40 pixels per side, a 15-second processing timeout, and two OCR workers per server instance. There is also an authenticated upload rate limit and an upload deadline. Images and working text are held in memory and are discarded. No raw receipt, full OCR transcript, or receipt line-item list is stored. Only the confirmed transaction fields and an account-scoped receipt fingerprint persist.

The receipt parser prioritizes payable and final-total labels. Subtotals and tax lines do not qualify as a purchase total. Competing final amounts and low-confidence scans can leave the amount blank. The parser looks for an English merchant heading, receipt date, currency, tax, payment method, and a limited list of likely line items. Tax and line items are for review. Numeric receipt dates are interpreted day first when the receipt is not ISO formatted, and the draft displays that assumption.

## Description parsing

A deterministic parser recognizes common expense and income wording, amounts, currency symbols or codes, relative dates, payment methods, and a merchant or transaction description. It preserves the user’s text as editable notes. Configure an IANA timezone in Profile. The default for existing accounts is Asia/Kolkata. Relative dates use that timezone. If only a past day is provided, the input starts at local noon and requires review. A timestamp that is skipped or repeated by daylight saving cannot be saved until the user chooses an unambiguous time. Reporting still uses the existing financial calendar.

Absent currency can be prefilled using the account preference with a warning. Ambiguous currency symbols, missing dates, and multiple candidate amounts require correction. A merchant-like description such as “lunch” remains editable. The basic workflow has no language-model dependency.

## Duplicate behavior

The exact receipt-bytes hash is indexed within the account. Two independent scans of the same new image cannot both silently create transactions. Confirmation also checks eligible transactions with the same type, normalized merchant, currency, and amount within one day. A matching entry requires explicit acknowledgement before saving a separate purchase. A similar match does not delete or merge existing transactions. A rescan, crop, or changed amount can evade similarity checks. The fingerprint and draft identifier are excluded from transaction API output.

The integration suite verifies both forms of warning, isolation across two accounts, and the confirmation guard. Two concurrent confirmations of the same receipt from different drafts yielded one successful creation and one duplicate conflict. A replay of a single completed draft returned its original transaction. The same image scanned by the second account produced no duplicate warning. An explicit override successfully saved a separate purchase.

## Synthetic evaluation

Run from the repository root.

```powershell
node backend/scripts/evaluateEntry.js
```

The fixtures are generated locally from synthetic text layouts. They cover JPEG, PNG, WebP, Indian date and grouped-number formats, five receipt currencies and symbol variants, tax, faint or rotated text, conflict between final labels, and an intentionally occluded amount. The report includes per-fixture results, exact field scores, precision, recall, and latency. Full-draft correctness means all labeled fields for an example matched, including deliberate abstentions.

On the local Windows run, the OCR engine produced 9 exact drafts out of 10. The masked amount remained blank and the conflicting totals were correctly withheld.

| Receipt field | Exact fields | Precision | Recall |
| --- | ---: | ---: | ---: |
| Amount | 9/10 | 1.00 | 0.89 |
| Merchant | 10/10 | 1.00 | 1.00 |
| Date | 10/10 | 1.00 | 1.00 |
| Currency | 9/10 | 1.00 | 0.89 |
| Tax | 10/10 | 1.00 | 1.00 |

Receipt latency was approximately 1.25 seconds median and 1.46 seconds at the nearest-rank 95th percentile on that run. Image generation and HTTP transport are excluded. Text parsing produced 10 of 10 exact drafts on a separate set and took about 1.15 ms median. CI publishes its own platform-specific timing. Synthetic results do not estimate real-world accuracy.

## Limitations and interview discussion

**Why local OCR?** Receipt images can contain names, addresses, or identifiers. An isolated local worker avoids an external inference service and lets the server enforce conservative memory, image, and processing limits.

**Why use a review step and a signed draft proof?** Recognition is fallible. The user can correct every transaction field, and the proof binds confirmation to the correct account and source without storing images or temporary draft records.

**Why use two duplicate signals?** Exact bytes are strong evidence for a repeated upload. Date, amount, and merchant are useful when a receipt was resaved, yet legitimate purchases can share those fields. A warning and an explicit override accommodate both cases.

The current OCR model is English and accepts images, not PDFs or HEIC. Handwriting, highly degraded images, complex taxes, non-English scripts, and unusual layouts need manual review. The mobile camera input depends on the browser and operating system. CI exercises the mobile web layout with a synthetic upload. Physical phone testing stays paused.
