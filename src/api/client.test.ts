import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, documentApi } from './client';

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

  it('turns a non-JSON upload error into an ApiError instead of leaking a parser failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ status: 503, ok: false, json: async () => { throw new SyntaxError('Unexpected token'); } });
    vi.stubGlobal('fetch', fetchMock);
    const failure = documentApi.upload([new File(['pdf'], 'broken.pdf', { type: 'application/pdf' })]);
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({ status: 503, message: 'Request failed (503)' });
  });
});

 it.each([413, 422, 503])('preserves individual upload outcomes on HTTP %s', async (status) => {
 const payload = { results: [{ filename: 'bad.pdf', outcome: 'rejected', http_status: status, document_id: null, error: 'rejected' }] };
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status, ok: false, json: async () => payload }));
 expect(await documentApi.upload([new File(['x'], 'bad.pdf')])).toEqual(payload);
 });
