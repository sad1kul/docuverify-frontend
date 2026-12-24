# Local backend contract

The UI uses the FastAPI routes implemented by the backend `main` at `0afdddf` (read from route and schema source). The Vite proxy forwards `/api` to `http://127.0.0.1:8000`; the browser does not connect directly to a database or model provider.

## Documents

- `POST /api/v1/documents`: multipart form with repeated `files`. The response is `{ results: [{ filename, outcome, http_status, document_id, processing_job_id, status, error }] }`. A duplicate has `outcome: "duplicate"`, HTTP status 409, and the existing `document_id` when available.
- `GET /api/v1/documents?limit=20&offset=0`: `{ items, total, limit, offset }`.
- `GET /api/v1/documents/{id}`: document detail.
- `POST /api/v1/documents/{id}/retry`: retry a failed document; conflicts are shown from the API response.
- `GET /api/v1/documents/{id}/segments?limit=100&offset=0`: segment boundaries, status, confidence, reasons and source.
- `GET /api/v1/documents/{id}/extractions?limit=100&offset=0`: extraction records plus pending/completed/failed/skipped summary.

The document list refreshes every 2.5 seconds while a document is nonterminal or a document extraction summary still has pending records. Detail records refresh while their pending summary is nonzero.

## Extractions

- `GET /api/v1/extractions` accepts `supplier`, `invoice_number`, `date_from`, `date_to`, `currency`, `total_min`, `total_max`, `review_status`, `has_errors`, `document_id`, `q`, `limit` and `offset`.
- `GET /api/v1/extractions/{id}` returns fields and validation issues.
- `PATCH /api/v1/extractions/{id}` accepts only changed writable fields: `invoice_number`, `invoice_date`, `supplier_name`, `customer_name`, `subtotal`, `tax`, `total`, `currency`, and `line_items`. Scalar null clears that value. Amounts are sent as decimal strings, dates as `YYYY-MM-DD`, and currency as three uppercase letters. `line_items` replaces the complete list. The UI never sends status, source, review status, error code, model, prompt version, ids or timestamps. HTTP 422 errors remain visible beside the form.
- `POST /api/v1/documents/{id}/extraction/retry`: retry failed extraction records for a document. HTTP 409 conflicts are surfaced in the UI.

The API contract is based on the backend route and Pydantic schema definitions, not inferred from the older UI mock.

## Status and error handling

Document, processing-job and extraction statuses are independent. Extraction detail shows `status`, `error_code` and `review_status`, including failed records with empty `fields`. Duplicate issues link through `related_extraction_id`; a null peer is displayed without a link. Amounts are decimal strings; null values display as absent. `q` searches normalized supplier and invoice-number prefixes, not arbitrary text or semantic similarity.

Upload uses repeated multipart `files`. An accepted member makes the overall response 202; otherwise the backend selects 503, 413, 422 or 409 by that precedence. Whenever a per-file `results` array exists, the UI preserves it even on an error HTTP status. A duplicate outcome links to the existing document. Non-JSON failures become ApiError.

Both retry routes are document-scoped: `/documents/{id}/retry` for page/document processing and `/documents/{id}/extraction/retry` for failed field extractions. There is no `/extractions/{id}/retry`, `/corrections`, or `/reprocess` endpoint. Retry controls surface 409 conflicts and never retry automatically.

Document detail refetches segments and extraction lists when document status changes, continues polling during processing and pending extraction, and refreshes individual extraction details when a record changes. Corrections refresh search results and other cached extraction details because duplicate peers can change too.


## Backend revision used for this integration

Route and schema review used backend main `0afdddfbdf86acc4d711dfb17d6a433ba5edea50`, plus published local-dev `553738d17bb700a0be5099b7a878655cbfb5e2aa` and Groq fix `c76274c87f9112bd8c53de6d96553f56613a4798`. The latter branches change local setup, configuration and provider transport, but do not change API routes or response schemas. The combined local checkout and running processes were not accessible from the implementation environment. Local acceptance must verify the actual checkout and services before uploads or retries.
