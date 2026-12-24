# DocuVerify Frontend

A small responsive React and TypeScript UI for the local DocuVerify document processing API. It supports multi-file upload, document and extraction status polling, segment and validation review, manual field correction, retry and filtered extraction search. It has no authentication, semantic search or WebSocket connection.

## Local setup

Requirements: Node.js 20.19+ or 22.12+, npm 10+.

Use the backend's isolated local development launcher with `.env.dev`: first run `uv run --locked python scripts/run_dev.py api --check` and the equivalent `worker --check`. Confirm Postgres port 55432, Redis port 56379, queue `docuverify-dev`, and storage `var/dev-documents`. Start the API and worker using that launcher only after those checks pass. The Groq User-Agent fix must be present and the configured model must be `openai/gpt-oss-120b`. Never start the default production-connected backend for this smoke test. Then run the frontend:

```bash
cd docuverify-frontend
npm ci
# Create only when absent; preserve existing local settings.
test -f .env.local || cp .env.example .env.local
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` to `http://127.0.0.1:8000`. Change `API_PROXY_TARGET` in `.env.local` only when the local backend listens elsewhere. The optional `DOCUVERIFY_API_KEY` is added by the development proxy as a request header and is never exposed through a `VITE_` browser variable. Do not add credentials to `.env.example`.

## Commands

```bash
npm run lint       # ESLint
npm run typecheck  # TypeScript project check
npm test           # Vitest and React Testing Library with mocked API responses
npm run build      # production TypeScript check and Vite build
npm run preview    # serve the production build locally
```

The tests do not call the backend or external services. The live API paths and payload rules are documented in [docs/backend-contract.md](docs/backend-contract.md).

## User flows

- Upload PDF, image, CSV, XLS and XLSX files together; see each accepted, duplicate or rejected outcome and open an existing duplicate document when its id is returned.
- Follow document processing and pending extraction records from the document list.
- Review invoice segments, extraction fields, validation issue severity/codes/details and duplicate peer links.
- Manually patch only changed writable extraction fields. Clearing a scalar sends explicit `null`; line items are replaced as a whole list. API validation errors are shown beside the editor.
- Retry failed documents and failed extractions, including conflict responses.
- Search extraction records by keyword and the API's documented filters with pagination.

## Local acceptance

Use the existing seeded documents first: open their extraction details, inspect errors and review status separately from document status, follow both duplicate links, and search by supplier or invoice number prefix. A completed processing job does not mean extraction succeeded. `segment_needs_review` keeps a record under review after arithmetic issues are corrected. Uploads and retries can call Groq and write local processing data; run them only within your approved call budget. All automated frontend tests use mocked responses. There is no standalone mock server.

The browser always requests relative `/api/v1/...` URLs. Set only `API_PROXY_TARGET=http://127.0.0.1:8000` for the local API target; do not configure a browser-held provider key or a direct backend base URL. The development proxy is not a production deployment configuration.
