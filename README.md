# DocuVerify Frontend

A small responsive React and TypeScript UI for the local DocuVerify document processing API. It supports multi-file upload, document and extraction status polling, segment and validation review, manual field correction, retry and filtered extraction search. It has no authentication, semantic search or WebSocket connection.

## Local setup

Requirements: Node.js 20.19+ or 22.12+, npm 10+.

Start the backend first. In the backend checkout, use its documented local development command (typically `uv run uvicorn app.main:app --host 127.0.0.1 --port 8000`) and confirm it is listening on `127.0.0.1:8000`. Then run the frontend:

```bash
cd docuverify-frontend
npm install
cp .env.example .env.local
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
