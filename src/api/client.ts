import type { AiSuggestionsResponse, DocumentList, DocumentRecord, ExtractionDetail, ExtractionFilters, ExtractionList, ExtractionPatch, Segment, UploadResponse } from './types';

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); this.name = 'ApiError'; }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  let body: unknown;
  try { body = await response.json(); } catch { body = undefined; }
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : `Request failed (${response.status})`;
    throw new ApiError(response.status, message, body);
  }
  return body as T;
}

function query(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  return search.toString();
}

export const documentApi = {
  listDocuments(limit = 20, offset = 0) {
    return request<DocumentList>(`/api/v1/documents?${query({ limit, offset })}`);
  },
  getDocument(id: string) { return request<DocumentRecord>(`/api/v1/documents/${encodeURIComponent(id)}`); },
  upload(files: File[]) {
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    return fetch('/api/v1/documents', { method: 'POST', body: form }).then(async (response) => {
      let body: unknown;
      try { body = await response.json(); } catch { body = undefined; }
      if ([202, 409, 413, 422, 503].includes(response.status) && typeof body === 'object' && body !== null && 'results' in body && Array.isArray(body.results)) return body as UploadResponse;
      if (!response.ok) {
        const message = typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : `Request failed (${response.status})`;
        throw new ApiError(response.status, message, body);
      }
      return body as UploadResponse;
    });
  },
  retryDocument(id: string) { return request(`/api/v1/documents/${encodeURIComponent(id)}/retry`, { method: 'POST' }); },
  rescanDocument(id: string) { return request(`/api/v1/documents/${encodeURIComponent(id)}/rescan`, { method: 'POST' }); },
  segments(id: string) { return request<Segment[]>(`/api/v1/documents/${encodeURIComponent(id)}/segments?limit=100&offset=0`); },
  extractionsForDocument(id: string) { return request<ExtractionList>(`/api/v1/documents/${encodeURIComponent(id)}/extractions?limit=100&offset=0`); },
  extraction(id: string) { return request<ExtractionDetail>(`/api/v1/extractions/${encodeURIComponent(id)}`); },
  search(filters: ExtractionFilters) { return request<ExtractionList>(`/api/v1/extractions?${query({ ...filters })}`); },
  patchExtraction(id: string, patch: ExtractionPatch) {
    return request<ExtractionDetail>(`/api/v1/extractions/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
  },
  requestAiSuggestions(id: string) {
    return request<AiSuggestionsResponse>(`/api/v1/extractions/${encodeURIComponent(id)}/ai-suggestions`, { method: 'POST' });
  },
  retryExtraction(documentId: string) { return request(`/api/v1/documents/${encodeURIComponent(documentId)}/extraction/retry`, { method: 'POST' }); },
};

const terminalStatuses = ['extracted', 'partially_extracted', 'review_required', 'completed', 'failed'];
export const isTerminalDocument = (
  status: string,
  activeStage?: string | null,
  processingOutcome?: string | null,
) => Boolean(processingOutcome) || (!activeStage && terminalStatuses.includes(status));
