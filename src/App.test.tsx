import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiError, documentApi } from './api/client';
import type { DocumentRecord, Extraction, ExtractionDetail } from './api/types';

vi.mock('./api/client', () => ({
  documentApi: {
    listDocuments: vi.fn(), getDocument: vi.fn(), upload: vi.fn(), retryDocument: vi.fn(),
    segments: vi.fn(), extractionsForDocument: vi.fn(), extraction: vi.fn(), search: vi.fn(),
    patchExtraction: vi.fn(), retryExtraction: vi.fn(),
  },
  isTerminalDocument: (status: string) => ['extracted', 'partially_extracted', 'review_required', 'completed', 'failed'].includes(status),
  ApiError: class ApiError extends Error { constructor(public status: number, message: string) { super(message); } },
}));

const doc: DocumentRecord = { id: 'doc-1', original_filename: 'invoice.pdf', file_type: 'pdf', mime_type: 'application/pdf', size_bytes: 123, status: 'completed', page_count: 2, error: null, created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z' };
const detail: ExtractionDetail = { id: 'ext-1', segment_id: 'seg-1', record_index: 0, status: 'completed', error_code: null, source: 'llm', fields: { invoice_number: 'INV-7', supplier_name: 'Northstar Ltd', total: '12.50', currency: 'USD', line_items: [] }, original_fields: null, review_status: 'valid', invoice_number_norm: 'INV-7', supplier_name_norm: 'northstar ltd', invoice_date: '2026-12-18', currency: 'USD', total_amount: '12.50', created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z', issues: [{ id: 'issue-1', code: 'duplicate_invoice', severity: 'warning', field: 'invoice_number', related_extraction_id: 'ext-peer', detail: { message: 'Possible duplicate' }, created_at: '2026-12-20T12:00:00Z' }] };

const api = vi.mocked(documentApi);
function renderApp(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></QueryClientProvider>);
}
function list(items: DocumentRecord[] = []) { return { items, total: items.length, limit: 20, offset: 0 }; }
function extractionList(items: Extraction[] = [], summary = { pending: 0, completed: items.length, failed: 0, skipped: 0 }) { return { items, total: items.length, limit: 100, offset: 0, summary }; }

beforeEach(() => {
  api.listDocuments.mockResolvedValue(list());
  api.getDocument.mockResolvedValue(doc);
  api.segments.mockResolvedValue([{ id: 'seg-1', document_id: doc.id, segment_index: 0, page_start: 1, page_end: 2, status: 'confirmed', confidence: 'high', reasons: ['header_and_number_found'], invoice_number_hint: 'INV-7', source: 'automatic' }]);
  api.extractionsForDocument.mockResolvedValue(extractionList([detail]));
  api.extraction.mockResolvedValue(detail);
  api.search.mockResolvedValue(extractionList([detail]));
  api.upload.mockResolvedValue({ results: [] });
});
afterEach(cleanup);

describe('DocuVerify flows', () => {
  it('uploads several files and shows the accepted and duplicate outcomes with the existing document link', async () => {
    api.upload.mockResolvedValue({ results: [
      { filename: 'new.pdf', outcome: 'accepted', http_status: 202, document_id: 'new-id', processing_job_id: 'job-1', status: 'queued', error: null },
      { filename: 'same.pdf', outcome: 'duplicate', http_status: 409, document_id: 'existing-id', processing_job_id: null, status: null, error: 'duplicate' },
    ] });
    renderApp();
    const input = screen.getByLabelText('Upload invoice files');
    await userEvent.upload(input, [new File(['a'], 'new.pdf', { type: 'application/pdf' }), new File(['b'], 'same.pdf', { type: 'application/pdf' })]);
    expect(await screen.findByText('accepted · 202')).toBeInTheDocument();
    expect(screen.getByText('duplicate · 409')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open existing document/ })).toHaveAttribute('href', '/documents/existing-id');
  });

  it('polls processing documents and then pending extraction records until they finish', async () => {
    api.listDocuments
      .mockResolvedValueOnce(list([{ ...doc, status: 'queued' }]))
      .mockResolvedValue(list([{ ...doc, status: 'extracted' }]));
    api.extractionsForDocument
      .mockResolvedValueOnce(extractionList([], { pending: 1, completed: 0, failed: 0, skipped: 0 }))
      .mockResolvedValue(extractionList([], { pending: 0, completed: 1, failed: 0, skipped: 0 }));
    renderApp();
    expect(await screen.findByText('queued')).toBeInTheDocument();
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledTimes(3), { timeout: 7000, interval: 100 });
    expect(screen.getByText('extracted')).toBeInTheDocument();
    expect(api.extractionsForDocument).toHaveBeenCalledTimes(2);
  }, 10000);

  it('shows segment, extraction fields, validation issues and a related duplicate peer', async () => {
    renderApp('/documents/doc-1');
    expect(await screen.findByText('Invoice segments')).toBeInTheDocument();
    expect(await screen.findByText('header_and_number_found')).toBeInTheDocument();
    expect(await screen.findByText(/duplicate_invoice/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open related extraction/ })).toHaveAttribute('href', '/search?extraction_id=ext-peer');
    expect(screen.getByText('Possible duplicate')).toBeInTheDocument();
  });

  it('sends only changed manual correction fields and refreshes the detail and issue queries', async () => {
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, supplier_name: 'Changed Ltd' }, supplier_name_norm: 'changed ltd', issues: [] });
    renderApp('/documents/doc-1');
    await screen.findByText(/duplicate_invoice/);
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    const supplier = screen.getByRole('textbox', { name: 'supplier name' });
    await userEvent.clear(supplier);
    await userEvent.type(supplier, 'Changed Ltd');
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { supplier_name: 'Changed Ltd' }));
    expect(await screen.findByText('Changed Ltd')).toBeInTheDocument();
  });

  it('shows API 422 validation errors beside the manual correction form', async () => {
    api.patchExtraction.mockRejectedValue(new ApiError(422, 'invalid_patch'));
    renderApp('/documents/doc-1');
    await screen.findByText(/duplicate_invoice/);
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'supplier name' }), 'Corrected');
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Validation error (422): invalid_patch');
  });

  it('applies keyword and extraction filters through the real list filter names', async () => {
    renderApp('/search');
    await screen.findByText('1 results');
    await userEvent.type(screen.getByRole('textbox', { name: 'Keyword' }), 'INV-7');
    await userEvent.type(screen.getByRole('textbox', { name: 'Supplier' }), 'Northstar');
    await userEvent.selectOptions(screen.getByLabelText('Review status'), 'valid');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(api.search).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'INV-7', supplier: 'Northstar', review_status: 'valid', limit: 20, offset: 0 })));
  });
});
