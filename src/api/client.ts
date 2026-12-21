import { mockApi } from './mock-api';
import type { DocumentApi } from './types';

const mode = import.meta.env.VITE_API_MODE ?? 'mock';

const liveApi: DocumentApi = {
  async listDocuments(query = '') {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    const response = await fetch(`/api/v1/documents?${params.toString()}`);
    if (!response.ok) throw new Error(`Document request failed (${response.status})`);
    return response.json();
  },
  async getDocument(id) {
    const response = await fetch(`/api/v1/documents/${encodeURIComponent(id)}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Document request failed (${response.status})`);
    return response.json();
  },
  async saveCorrections(id, invoice) {
    const response = await fetch(`/api/v1/documents/${encodeURIComponent(id)}/corrections`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(invoice) });
    if (!response.ok) throw new Error(`Could not save corrections (${response.status})`);
    return response.json();
  },
  async reprocess(id) {
    const response = await fetch(`/api/v1/documents/${encodeURIComponent(id)}/reprocess`, { method: 'POST' });
    if (!response.ok) throw new Error(`Could not reprocess document (${response.status})`);
    return response.json();
  },
  async uploadDocuments(files) {
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    const response = await fetch('/api/v1/documents', { method: 'POST', body: form });
    if (!response.ok) throw new Error(`Upload failed (${response.status})`);
    return response.json();
  },
};

export const documentApi: DocumentApi = mode === 'live' ? liveApi : mockApi;
export const apiMode = mode;
