# Local backend contract

The UI uses the FastAPI routes implemented by the backend `feature/structured-extraction` branch. The Vite proxy forwards `/api` to `http://127.0.0.1:8000`; the browser does not connect directly to a database or model provider.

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
