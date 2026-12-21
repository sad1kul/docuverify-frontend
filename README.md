# DocuVerify Frontend

React and TypeScript workspace for the AI-powered document intelligence assessment. The interface uses a review-first document workflow inside a calm enterprise navigation shell.

## Current status

- The application is runnable in **mock mode** with synthetic sample documents.
- The API client boundary and local Vite proxy are in place.
- The backend checkout currently exposes health endpoints only; document routes are not yet available. The live endpoint assumptions are documented in [`docs/backend-contract.md`](docs/backend-contract.md) and must be reconciled with the backend before enabling live mode.
- Sample figures and invoice content are illustrative, not evaluation results.

## Requirements

- Node.js 20.19+ or 22.12+
- npm 10+
- FastAPI at `http://127.0.0.1:8000` only when using the live API mode

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open `http://127.0.0.1:5173`. The default `VITE_API_MODE=mock` needs no backend or credentials.

To point the Vite proxy at a different local backend, set `API_PROXY_TARGET` in `.env.local`. If backend inspection confirms an application API key is required, set `DOCUVERIFY_API_KEY` there. Do not prefix this secret with `VITE_`; Vite variables with that prefix are exposed to browser code.

## Available commands

```bash
npm run dev        # local development server
npm run typecheck  # TypeScript project check
npm run build      # type-check and create production assets
npm run preview    # serve the production build locally
```

## UI flows

- Overview with sample document counts, recent uploads and review queue.
- Multi-file upload modal for PDF, image, XLSX, XLS and CSV files.
- Document list with keyword filter and processing status.
- Review screen with source-document preview, editable invoice fields, validation findings and retry action.
- Keyword search; semantic search is marked as a preview until its backend endpoint is agreed.

## Security notes

- The frontend never connects directly to Neon or the LLM provider.
- The Groq credential belongs in the FastAPI environment, never in frontend configuration.
- The `/api` Vite proxy is for local development. It does not replace production authentication.
- Do not upload real invoices while the application is in mock mode; files are not persisted by the mock adapter.
- The review pane's invoice sheet is a visual mock generated from synthetic extracted fields, not an original PDF rendering.

## Project layout

```text
src/
  api/        API types, mock adapter and live adapter
  App.tsx     Workspace shell and document flows
  main.tsx    React, router and TanStack Query setup
  styles.css  Responsive visual system
docs/
  backend-contract.md
```
