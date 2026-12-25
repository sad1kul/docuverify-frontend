# Backend contract used by the frontend

This frontend targets the backend contract at commit `7954f5fe745c091ac672e94790058366fd713fc2`. The browser uses the FastAPI routes through the Vite `/api` proxy and does not connect directly to a database or model provider.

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

Issues arrive in `issues[]`. The `value_not_found_in_text` code is emitted by backend grounding validation when an extracted value does not match the invoice text. The frontend translates it to “The extracted value could not be matched to the invoice text. Please review.” It does not display the code. Other issue codes are also translated to readable notes; arbitrary object details are not rendered as raw JSON.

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
- `GET /api/v1/documents/{id}/segments?limit=100&offset=0`: segment boundaries.
- `GET /api/v1/documents/{id}/extractions?limit=100&offset=0`: extraction records and pending/completed/failed/skipped summary.
- `GET /api/v1/extractions`: standard extraction filters, including `q` for normalized supplier and invoice number prefixes.
- `POST /api/v1/documents/{id}/extraction/retry`: retry failed extraction records for the document.

The UI polls while processing is pending. It keeps document, extraction, and review states distinct and surfaces retry conflicts as readable messages. UI tests use mocked API responses; the app has no separate runtime mock mode.
