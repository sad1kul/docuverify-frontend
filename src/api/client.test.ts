import { afterEach, describe, expect, it, vi } from 'vitest';
import { documentApi } from './client';

afterEach(() => vi.unstubAllGlobals());

describe('document API client', () => {
  it('keeps a 409 per-file duplicate response so the existing document link can be shown', async () => {
    const payload = { results: [{ filename: 'known.pdf', outcome: 'duplicate', http_status: 409, document_id: 'doc-existing', processing_job_id: null, status: null, error: 'duplicate' }] };
    const fetchMock = vi.fn().mockResolvedValue({ status: 409, ok: false, json: async () => payload });
    vi.stubGlobal('fetch', fetchMock);
    const result = await documentApi.upload([new File(['pdf'], 'known.pdf', { type: 'application/pdf' })]);
    expect(result.results[0]).toMatchObject({ outcome: 'duplicate', http_status: 409, document_id: 'doc-existing' });
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/documents', expect.objectContaining({ method: 'POST', body: expect.any(FormData) }));
  });
});
