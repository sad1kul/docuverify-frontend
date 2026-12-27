# Backend contract used by the frontend

The browser uses the FastAPI routes through the Vite `/api` proxy and does not connect directly to a database or model provider. This branch adds the processing-state contract alongside the existing review-card and invoice-field contracts.

## Document lifecycle and progress

`document.status` retains its existing inventory: `uploaded`, `queued`, `inspecting`, `inspected`, `extracting`, `extracted`, `partially_extracted`, `validating`, `review_required`, `completed`, and `failed`. `processing_outcome` is independently null until terminal, then `extracted`, `no_invoice_detected`, `partially_extracted`, or `failed`. `active_stage` names the current pipeline phase. It is null while initial inspection waits in the queue; it reflects actual inspection, page-extraction, or segmentation work while those phases run; and it remains `extracting` while the follow-up field-extraction job is queued or running. Clear it when the document's field records reach a terminal state or when processing fails.

The UI polls while status is queued/active or `active_stage` is non-null. It stops when `processing_outcome` is non-null, or when a legacy terminal status (`extracted`, `partially_extracted`, `review_required`, `completed`, or `failed`) arrives with `active_stage: null`. Missing outcome and stage fields are treated as null for older responses. A processing document shows its current stage when supplied and does not show empty segment or extraction panels until processing ends.

When `processing_outcome` is `no_invoice_detected`, the detail view explains that no invoice structure was detected and that non-invoice documents such as task briefs, contracts, and resumes produce no extraction records. It offers the deliberate `Rescan document` action and does not offer ordinary retry. Worker, OCR, and segmentation failures retain the distinct error state and retry action. A segmentation exception sets both `status` and `processing_outcome` to `failed`, clears `active_stage`, and reports the retryable error `Segmentation failed; retry available`.

Retrying a failed document resumes at segmentation without re-OCRing completed pages. A successful retry replaces automatic segments, discards extractions tied to them, and reruns field extraction, which may incur provider cost; manual segments and user-edited extractions are preserved by the worker guard.

`POST /api/v1/documents/{id}/rescan` starts a full inspection/extraction pass only after a user action. A request during queued or active inspection, page extraction, or field extraction returns HTTP 409; the UI keeps the action disabled while its request is pending and surfaces a 409 as a readable conflict. The partial unique index permits at most one active field-extraction job per document. Field-record aggregation covers sibling extraction records handled by that one job, not multiple concurrent field-extraction jobs. Retry remains `POST /api/v1/documents/{id}/retry` and is reserved for failed or partial document processing.

## Extraction detail

`GET /api/v1/extractions/{id}` returns the extraction fields and `issues`. Standard invoice fields are in `fields`. A missing or null standard value is shown as “Not found in this invoice.” A record with `status: "failed"` is shown as an extraction failure with retry guidance; it is not represented as a collection of missing fields.

Dynamic fields are returned in `additional_fields`, keyed by normalized field name:

```json
{
  "additional_fields": {
    "purchase_order_number": {
      "label": "Purchase order number",
      "original_labels": ["PO No."],
      "values": [
        {"value": "PO-18", "page": 1, "evidence": "PO No. PO-18", "confidence": 0.91, "status": "found"}
      ]
    }
  }
}
```

Each `values` entry is rendered separately with its evidence and page when present. `uncertain` and `conflicting` values are marked “Please review.” An uncertain value may be null; that entry still appears with its evidence and review message. Every distinct conflicting value is displayed.

Issues arrive in `issues[]` with a stable `code`, `severity`, nullable `field`, `detail`, and optional related extraction ID. The frontend groups field issues by their field key, line-item issues by row and field, and issues without one field into invoice-level cards. It merges distinct codes for each field and removes duplicate field/code pairs. Error severity is labeled “Needs fixing”; warning severity is labeled “Please review”.

Line-item `field` values use `line_items[index].field`. Additional-field grounding issues keep their `additional_fields[index]` path and include the normalized stored key in `detail.additional_field_key`. Older records without that detail key are shown as invoice-level cards. Their fallback wording is “An additional field could not be matched to the invoice text.”

## Review issue wording contract

The committed issue-code fixture is `src/backendContractFixtures.ts`; `src/reviewIssues.test.ts` checks that every fixture code has a wording entry. The rendering source of truth is `issueWording` in `src/reviewIssues.ts`. Update the fixture, its wording, this table, and the test together when the backend code list changes. Unknown codes use a safe last-resort sentence and are logged to the browser console; the code itself is never rendered.

| Code | Severity | Field/context | Frontend wording |
|---|---|---|---|
| `missing_required_field` | error | Field key; current value is in `fields` | “No {field} was found.” |
| `invalid_currency` | error | `currency`; no issue detail | “The currency code is not recognized.” |
| `totals_mismatch` | error | Invoice-level; computed total, stated total, difference | Reports the supplied totals and difference. |
| `line_items_sum_mismatch` | error | Invoice-level; line sum, subtotal, difference, tolerance | Reports the supplied sum, subtotal, difference, and tolerance. |
| `duplicate_invoice` | error | Invoice-level; related record ID and group size | “This invoice matches another record.” Includes “Compare the linked invoice” when a related ID is available. |
| `duplicate_invoice_value_mismatch` | error | Invoice-level; booleans for differing total, currency, and date | Lists the differing components in readable words. |
| `missing_customer_name` | warning | `customer_name`; no issue detail | “No customer name was found.” |
| `line_amount_mismatch` | warning | `line_items[index].amount`; expected, actual, difference | Reports the supplied amount values and difference. |
| `negative_amount` | warning | Amount field; current value is in extraction fields | “This amount is negative.” |
| `ambiguous_date` | warning | `invoice_date`; no issue detail | “The invoice date could not be interpreted consistently. Please review the date on the invoice.” |
| `value_not_found_in_text` | warning | Field path; additional fields also carry `detail.additional_field_key` | “The extracted value could not be matched to the invoice text.” |
| `segment_partially_sent` | warning | Invoice-level; pages sent, total pages, truncated pages | Reports those supplied page counts. |
| `low_ocr_confidence` | warning | Invoice-level; average and threshold percentages | Reports the supplied percentages. |
| `segment_needs_review` | warning | Invoice-level; no reason detail | “This invoice needs a manual check before you rely on it.” This wording is necessarily broad because the backend supplies no reason. |

Extraction failures are separate from review issues. `backendExtractionFailureCodes` in `src/backendContractFixtures.ts` lists them, and `extractionFailureWording` in `src/reviewIssues.ts` is their wording source. The test requires the fixture and wording keys to match. They show no field cards. A retry hint appears only where the existing document-scoped retry action is available.

| Extraction failure code | Frontend wording |
|---|---|
| `llm_invalid_response` | “The invoice data could not be read reliably.” |
| `llm_rate_limited` | “The extraction service is currently rate-limited.” |
| `llm_unavailable` | “The extraction service is temporarily unavailable.” |
| `llm_timeout` | “The extraction took too long to finish.” |
| `segment_too_large` | “This invoice section was too large to process.” |
| `too_many_records` | “This document contains more invoice records than can be processed at once.” |

## Corrections

`PATCH /api/v1/extractions/{id}` sends only changed writable standard fields and, for dynamic fields, a list of changed keys:

```json
{
  "additional_fields": [
    {"key": "purchase_order_number", "value": "PO-19"},
    {"key": "payment_reference", "value": null}
  ]
}
```

A non-null value replaces the stored values for that key; null removes the key. Unlisted keys are untouched. A 422 response is shown beside the additional field control when its key can be identified. Standard scalar null clears that field. Amounts are sent as decimal strings, dates as `YYYY-MM-DD`, currency as three uppercase letters, and line items replace the complete list. Line items are displayed and edited as table rows, never as serialized JSON.

## Other routes and behavior

- `POST /api/v1/documents`: multipart form with repeated `files`; per-file outcomes are preserved when a `results` array is returned, including error HTTP statuses.
- `GET /api/v1/documents?limit=20&offset=0`: paged document list.
- `GET /api/v1/documents/{id}`: document detail.
- `POST /api/v1/documents/{id}/retry`: retry document processing.
- `POST /api/v1/documents/{id}/rescan`: deliberately rescan a terminal document; 409 means processing is already in progress.
- `GET /api/v1/documents/{id}/segments?limit=100&offset=0`: segment boundaries.
- `GET /api/v1/documents/{id}/extractions?limit=100&offset=0`: extraction records and pending/completed/failed/skipped summary.
- `GET /api/v1/extractions`: standard extraction filters, including `q` for normalized supplier and invoice number prefixes.
- `POST /api/v1/documents/{id}/extraction/retry`: retry failed extraction records for the document.

The UI keeps document, extraction, and review states distinct and surfaces retry/rescan conflicts as readable messages. UI tests use mocked API responses; the app has no separate runtime mock mode.
