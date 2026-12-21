# Frontend / backend integration boundary

## What exists today

The backend checkout inspected for this UI exposes `GET /health`, `GET /health/db` and `GET /health/redis`. It does not yet expose document list, upload, extraction, correction, reprocessing or search routes. The frontend therefore defaults to synthetic fixtures and does not claim live document processing.

## Proposed UI operations

These are the operations the UI requires, not a claim that the backend already implements them. Before switching `VITE_API_MODE=live`, agree the exact route names, multipart field names, response schemas, pagination, error format and status mapping with the backend.

| Operation | Current frontend assumption | Purpose |
|---|---|---|
| List/search | `GET /api/v1/documents?q=...` | Return paginated document records and keyword matches |
| Upload | `POST /api/v1/documents` with repeated `files` form fields | Accept multiple supported files and return queued records |
| Document detail | `GET /api/v1/documents/{id}` | Return metadata, extracted invoice and validation issues |
| Correction | `PATCH /api/v1/documents/{id}/corrections` | Persist human-corrected invoice data |
| Retry | `POST /api/v1/documents/{id}/reprocess` | Enqueue a failed document again |

Live mode is intentionally opt-in. The present main backend does not satisfy this contract, so use mock mode until the backend API is implemented and verified.

## UI status vocabulary

The UI type includes `uploaded`, `queued`, `inspecting`, `inspected`, `extracting`, `validating`, `review_required`, `completed` and `failed`, matching the document status vocabulary in the backend design notes. API responses should use a stable enum or map explicitly in the adapter; do not silently coerce unknown values.

## Vite proxy and credentials

The browser calls the same-origin `/api` path. Vite forwards it to `API_PROXY_TARGET` (default `http://127.0.0.1:8000`). No CORS change is needed for this local path. `DOCUVERIFY_API_KEY`, if the API later requires it, is read by the Node-side Vite config and added only to proxied requests; it is not a browser variable. The Groq key remains exclusively in the backend.
