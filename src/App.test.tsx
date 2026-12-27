import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiError, documentApi } from './api/client';
import type { DocumentRecord, Extraction, ExtractionDetail } from './api/types';

vi.mock('./api/client', () => ({
  documentApi: {
    listDocuments: vi.fn(), getDocument: vi.fn(), upload: vi.fn(), retryDocument: vi.fn(), rescanDocument: vi.fn(),
    segments: vi.fn(), extractionsForDocument: vi.fn(), extraction: vi.fn(), search: vi.fn(),
    patchExtraction: vi.fn(), requestAiSuggestions: vi.fn(), retryExtraction: vi.fn(),
  },
  isTerminalDocument: (status: string, activeStage?: string | null, processingOutcome?: string | null) => Boolean(processingOutcome) || (!activeStage && ['extracted', 'partially_extracted', 'review_required', 'completed', 'failed'].includes(status)),
  ApiError: class ApiError extends Error { constructor(public status: number, message: string, public body?: unknown) { super(message); } },
}));

const doc: DocumentRecord = { id: 'doc-1', original_filename: 'invoice.pdf', file_type: 'pdf', mime_type: 'application/pdf', size_bytes: 123, status: 'completed', page_count: 2, error: null, created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z' };
const detail: ExtractionDetail = { id: 'ext-1', segment_id: 'seg-1', record_index: 0, status: 'completed', error_code: null, source: 'llm', fields: { invoice_number: 'INV-7', supplier_name: 'Northstar Ltd', subtotal: '10.00', total: '12.50', currency: 'USD', line_items: [] }, additional_fields: {}, original_fields: null, review_status: 'valid', invoice_number_norm: 'INV-7', supplier_name_norm: 'northstar ltd', invoice_date: '2026-12-18', currency: 'USD', total_amount: '12.50', created_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:00:00Z', issues: [{ id: 'issue-1', code: 'duplicate_invoice', severity: 'error', field: 'invoice_number', related_extraction_id: 'ext-peer', detail: { group_size: 2 }, created_at: '2026-12-20T12:00:00Z' }], suggestions: [] };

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
  it('shows distinct warning and computed suggestions and lets the user ignore one', async () => {
    api.extraction.mockResolvedValue({ ...detail, suggestions: [
      { rule_id: 'date.due_before_invoice', field_key: 'due_date', current_value: '2026-12-01', proposed_value: null, reason: 'Due date is earlier.', kind: 'warning' },
      { rule_id: 'arithmetic.total', field_key: 'total', current_value: '12.50', proposed_value: null, reason: 'Computed total is 12.00.', kind: 'computed_comparison' },
    ] });
    renderApp('/documents/doc-1');
    expect(await screen.findByText('Warning: due date')).toBeInTheDocument();
    expect(screen.getByText('Computed: total')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    await userEvent.click(within(screen.getByText('Warning: due date').closest('article')!).getByRole('button', { name: 'Ignore' }));
    expect(screen.queryByText('Warning: due date')).not.toBeInTheDocument();
  });

  it('refreshes stale suggestion values and does not PATCH', async () => {
    const stale = { ...detail, suggestions: [{ rule_id: 'arithmetic.total', field_key: 'total', current_value: '12.50', proposed_value: '12.00', reason: 'Subtotal plus tax.', kind: 'suggestion' as const }] };
    api.extraction.mockResolvedValue(stale);
    renderApp('/documents/doc-1');
    await screen.findByText('Suggestion: total');
    api.extraction.mockResolvedValueOnce({ ...stale, fields: { ...stale.fields, total: '13.00' }, total_amount: '13.00', suggestions: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('status')).toHaveTextContent('This value changed. Suggestions were refreshed');
    expect(api.patchExtraction).not.toHaveBeenCalled();
  });

  it('applies one suggested field through PATCH after a fresh value check', async () => {
    const suggestion = { rule_id: 'arithmetic.total', field_key: 'total', current_value: '12.50', proposed_value: '12.00', reason: 'Subtotal plus tax.', kind: 'suggestion' as const };
    const current = { ...detail, suggestions: [suggestion] };
    api.extraction.mockResolvedValue(current);
    api.patchExtraction.mockResolvedValue({ ...current, fields: { ...current.fields, total: '12.00' }, total_amount: '12.00', suggestions: [] });
    renderApp('/documents/doc-1');
    await screen.findByText('Suggestion: total');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { total: '12.00' }));
  });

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
    expect(screen.getByText('Extracted')).toBeInTheDocument();
    expect(api.extractionsForDocument).toHaveBeenCalledTimes(2);
  }, 10000);

  it('shows real progress and hides empty result panels while processing', async () => {
    api.getDocument.mockResolvedValue({ ...doc, status: 'extracting', active_stage: 'segmenting' });
    api.segments.mockRejectedValue(new Error('segments unavailable'));
    api.extractionsForDocument.mockRejectedValue(new Error('records unavailable'));
    renderApp('/documents/doc-1');
    expect(await screen.findByText('Current stage: segmenting')).toBeInTheDocument();
    expect(screen.queryByText('Invoice segments')).not.toBeInTheDocument();
    expect(screen.queryByText('Extraction records')).not.toBeInTheDocument();
    expect(screen.queryByText('No segments.')).not.toBeInTheDocument();
    expect(screen.queryByText('No extraction records.')).not.toBeInTheDocument();
  });

  it('shows the no-invoice notice and deliberately requests a rescan', async () => {
    api.getDocument.mockResolvedValue({ ...doc, status: 'extracted', processing_outcome: 'no_invoice_detected' });
    api.rescanDocument.mockResolvedValue({});
    renderApp('/documents/doc-1');
    expect(await screen.findByText('No invoice structure detected in this document.')).toBeInTheDocument();
    expect(screen.getByText(/task briefs, contracts, and resumes do not produce extraction records/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry document' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Rescan document' }));
    await waitFor(() => expect(api.rescanDocument).toHaveBeenCalledWith('doc-1'));
  });

  it('surfaces a rescan 409 conflict and disables the action while the request is pending', async () => {
    api.getDocument.mockResolvedValue({ ...doc, status: 'extracted', processing_outcome: 'no_invoice_detected' });
    let rejectRequest: (cause: unknown) => void = () => undefined;
    api.rescanDocument.mockReturnValue(new Promise((_resolve, reject) => { rejectRequest = reject; }));
    renderApp('/documents/doc-1');
    const rescan = await screen.findByRole('button', { name: 'Rescan document' });
    await userEvent.click(rescan);
    expect(rescan).toBeDisabled();
    await act(async () => rejectRequest(new ApiError(409, 'Processing is already in progress')));
    expect(await screen.findByText(/Processing is already in progress/)).toBeInTheDocument();
    expect(api.rescanDocument).toHaveBeenCalledWith('doc-1');
  });

  it('shows segment, extraction fields, validation issues and a related duplicate peer', async () => {
    renderApp('/documents/doc-1');
    expect(await screen.findByText('Invoice segments')).toBeInTheDocument();
    expect(await screen.findByText('header and number found')).toBeInTheDocument();
    expect(await screen.findByText('This invoice matches another record. Compare the linked invoice.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Compare the linked invoice' })).toHaveAttribute('href', '/search?extraction_id=ext-peer');
    expect(screen.getByText('Needs fixing')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit manually' }));
    expect(screen.getByRole('textbox', { name: 'invoice number' })).toHaveFocus();
    expect(screen.queryByText('{"group_size":2}')).not.toBeInTheDocument();
  });

  it('polls the document and segments while the document is nonterminal', async () => {
    api.getDocument.mockResolvedValueOnce({ ...doc, status: 'queued' }).mockResolvedValueOnce({ ...doc, status: 'queued' }).mockResolvedValue({ ...doc, status: 'completed' });
    api.extractionsForDocument.mockResolvedValueOnce(extractionList([], { pending: 1, completed: 0, failed: 0, skipped: 0 })).mockResolvedValue(extractionList([], { pending: 0, completed: 1, failed: 0, skipped: 0 }));
    renderApp('/documents/doc-1');
    expect(await screen.findByText('queued')).toBeInTheDocument();
    await waitFor(() => expect(api.getDocument).toHaveBeenCalledTimes(3), { timeout: 9000, interval: 100 });
    await waitFor(() => expect(api.segments.mock.calls.length).toBeGreaterThanOrEqual(2), { timeout: 3000, interval: 100 });
    await waitFor(() => expect(api.extractionsForDocument.mock.calls.length).toBeGreaterThanOrEqual(2), { timeout: 6000, interval: 100 });
    expect(screen.getByText('Complete')).toBeInTheDocument();
  }, 12000);

  it('sends only changed manual correction fields and refreshes the detail and issue queries', async () => {
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, supplier_name: 'Changed Ltd' }, supplier_name_norm: 'changed ltd', issues: [] });
    renderApp('/documents/doc-1');
    await screen.findByText('This invoice matches another record. Compare the linked invoice.');
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    const supplier = screen.getByRole('textbox', { name: 'supplier name' });
    await userEvent.clear(supplier);
    await userEvent.type(supplier, 'Changed Ltd');
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { supplier_name: 'Changed Ltd' }));
    expect(await screen.findByText('Changed Ltd')).toBeInTheDocument();
  });

  it('sends explicit null when a scalar is cleared', async () => {
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, supplier_name: null }, supplier_name_norm: null, issues: [] });
    renderApp('/documents/doc-1');
    await screen.findByText('This invoice matches another record. Compare the linked invoice.');
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    const field = screen.getByRole('textbox', { name: 'supplier name' });
    await userEvent.click(within(field.parentElement!).getByRole('button', { name: 'Clear' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { supplier_name: null }));
  });

  it('sends null when an amount input is emptied', async () => {
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, total: null }, total_amount: null, issues: [] });
    renderApp('/documents/doc-1');
    await screen.findByText('This invoice matches another record. Compare the linked invoice.');
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'total' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { total: null }));
  });

  it('sends an edited amount as a decimal string', async () => {
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, subtotal: '11.25' }, issues: [] });
    renderApp('/documents/doc-1');
    await screen.findByText('This invoice matches another record. Compare the linked invoice.');
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    await userEvent.clear(screen.getByRole('textbox', { name: 'subtotal' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'subtotal' }), '11.25');
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { subtotal: '11.25' }));
  });

  it('shows partial extraction retry and surfaces a 409 conflict', async () => {
    api.getDocument.mockResolvedValue({ ...doc, status: 'partially_extracted' });
    api.retryDocument.mockRejectedValue(new ApiError(409, 'retry_not_available'));
    renderApp('/documents/doc-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry document' }));
    expect(await screen.findByRole('status')).toHaveTextContent('retry_not_available');
    expect(api.retryDocument).toHaveBeenCalledWith('doc-1');
  });

  it('shows retry control for a failed extraction record and calls the extraction retry endpoint', async () => {
    api.extractionsForDocument.mockResolvedValue(extractionList([{ ...detail, status: 'failed' }], { pending: 0, completed: 0, failed: 1, skipped: 0 }));
    api.extraction.mockResolvedValue({ ...detail, status: 'failed' });
    api.retryExtraction.mockResolvedValue({});
    renderApp('/documents/doc-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry failed extraction' }));
    await waitFor(() => expect(api.retryExtraction).toHaveBeenCalledWith('doc-1'));
  });

  it('sends a complete replacement list when line items are edited with table controls', async () => {
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, line_items: [{ description: 'Paper', quantity: '2', unit_price: '4.00', amount: '8.00' }] }, issues: [] });
    renderApp('/documents/doc-1');
    await screen.findByText('This invoice matches another record. Compare the linked invoice.');
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'line item 1 description' }), 'Paper');
    await userEvent.type(screen.getByRole('textbox', { name: 'line item 1 quantity' }), '2');
    await userEvent.type(screen.getByRole('textbox', { name: 'line item 1 unit price' }), '4.00');
    await userEvent.type(screen.getByRole('textbox', { name: 'line item 1 amount' }), '8.00');
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { line_items: [{ description: 'Paper', quantity: '2', unit_price: '4.00', amount: '8.00' }] }));
  });

  it('shows API 422 validation errors beside the manual correction form', async () => {
    api.patchExtraction.mockRejectedValue(new ApiError(422, 'invalid_patch'));
    renderApp('/documents/doc-1');
    await screen.findByText('This invoice matches another record. Compare the linked invoice.');
    await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'supplier name' }), 'Corrected');
    await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('One or more values were not accepted. Check the fields and try again.');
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

it('shows failed extraction status and error even when the document completed', async () => {
 const failed = { ...detail, status: 'failed', error_code: 'llm_unavailable', review_status: 'needs_review', fields: {}, issues: [] };
 api.extractionsForDocument.mockResolvedValue(extractionList([failed], { pending: 0, completed: 0, failed: 1, skipped: 0 }));
 api.extraction.mockResolvedValue(failed);
 renderApp('/documents/doc-1');
 expect(await screen.findByRole('alert')).toHaveTextContent('The extraction service is temporarily unavailable.');
 expect(screen.queryByText('Not found in this invoice.')).not.toBeInTheDocument();
 expect(screen.queryByText('llm_unavailable')).not.toBeInTheDocument();
 expect(screen.queryByRole('region', { name: 'Invoice review cards' })).not.toBeInTheDocument();
});

it('shows skipped extraction failures without a retry hint or field review cards', async () => {
 const skipped = { ...detail, status: 'skipped', error_code: 'too_many_records', fields: {}, issues: [] };
 api.extractionsForDocument.mockResolvedValue(extractionList([skipped], { pending: 0, completed: 0, failed: 0, skipped: 1 }));
 api.extraction.mockResolvedValue(skipped);
 renderApp('/documents/doc-1');
 expect(await screen.findByRole('alert')).toHaveTextContent('This document contains more invoice records than can be processed at once.');
 expect(screen.queryByText('Use “Retry failed extraction” to try again.')).not.toBeInTheDocument();
 expect(screen.queryByRole('region', { name: 'Invoice review cards' })).not.toBeInTheDocument();
});

it('shows no retry hint for a failed extraction when no retry action is available', async () => {
 const failed = { ...detail, status: 'failed', error_code: 'llm_timeout', fields: {}, issues: [] };
 api.extraction.mockResolvedValue(failed);
 renderApp('/search?extraction_id=ext-1');
 expect(await screen.findByRole('alert')).toHaveTextContent('The extraction took too long to finish.');
 expect(screen.queryByText('Use “Retry failed extraction” to try again.')).not.toBeInTheDocument();
 expect(screen.queryByRole('button', { name: 'Retry failed extraction' })).not.toBeInTheDocument();
});

it('shows uncertain null values and every distinct conflicting value with review guidance', async () => {
  const withAdditional = { ...detail, additional_fields: {
    purchase_order_number: { label: 'Purchase order number', original_labels: ['PO No.'], values: [{ value: null, page: 1, evidence: 'PO number is smudged', confidence: 0.3, status: 'uncertain' as const }] },
    payment_reference: { label: 'Payment reference', original_labels: ['Reference'], values: [
      { value: 'REF-A', page: 1, evidence: 'Reference REF-A', confidence: 0.8, status: 'conflicting' as const },
      { value: 'REF-B', page: 2, evidence: 'Reference REF-B', confidence: 0.7, status: 'conflicting' as const },
    ] },
  } };
  api.extractionsForDocument.mockResolvedValue(extractionList([withAdditional]));
  api.extraction.mockResolvedValue(withAdditional);
  renderApp('/documents/doc-1');
  expect(await screen.findByText('Invoice text: PO number is smudged')).toBeInTheDocument();
  expect(screen.getByText('REF-A')).toBeInTheDocument();
  expect(screen.getByText('REF-B')).toBeInTheDocument();
  expect(screen.getAllByText('Please review.')).toHaveLength(3);
});

it('renders value-not-found warnings in plain language and never exposes the code', async () => {
  const warned = { ...detail,
    additional_fields: { purchase_order_number: { label: 'Purchase order number', original_labels: ['PO No.'], values: [{ value: null, page: 1, evidence: 'PO No. unclear', confidence: 0.2, status: 'uncertain' as const }] } },
    issues: [{ ...detail.issues[0], code: 'value_not_found_in_text', field: 'additional_fields[0]', detail: { additional_field_key: 'purchase_order_number' } }],
  };
  api.extractionsForDocument.mockResolvedValue(extractionList([warned]));
  api.extraction.mockResolvedValue(warned);
  renderApp('/documents/doc-1');
  expect(await screen.findByText('The extracted value could not be matched to the invoice text.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Purchase order number is missing' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Edit manually' }));
  expect(screen.getByRole('textbox', { name: 'additional purchase_order_number' })).toHaveFocus();
  expect(screen.queryByText('value_not_found_in_text')).not.toBeInTheDocument();
});

it('renders markup-like invoice values as plain text in review cards', async () => {
  const markup = '<img src=x onerror=alert(1)>';
  const withIssue = { ...detail, fields: { ...detail.fields, invoice_date: markup }, issues: [
    { ...detail.issues[0], code: 'ambiguous_date', field: 'invoice_date', related_extraction_id: null },
  ] };
  api.extractionsForDocument.mockResolvedValue(extractionList([withIssue]));
  api.extraction.mockResolvedValue(withIssue);
  renderApp('/documents/doc-1');
  expect(await screen.findByRole('heading', { name: 'Invoice date needs review' })).toBeInTheDocument();
  expect(screen.getAllByText(markup)).toHaveLength(2);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});

it('sends only changed additional keys as list patches and sends null to remove a key', async () => {
  const withAdditional = { ...detail, additional_fields: {
    purchase_order_number: { label: 'Purchase order number', original_labels: ['PO No.'], values: [{ value: 'PO-18', page: 1, evidence: 'PO No. PO-18', confidence: 0.9, status: 'found' as const }] },
    payment_reference: { label: 'Payment reference', original_labels: ['Reference'], values: [{ value: 'REF-4', page: 1, evidence: 'Reference REF-4', confidence: 0.9, status: 'found' as const }] },
  } };
  api.extractionsForDocument.mockResolvedValue(extractionList([withAdditional]));
  api.extraction.mockResolvedValue(withAdditional);
  api.patchExtraction.mockResolvedValue({ ...withAdditional, additional_fields: { ...withAdditional.additional_fields, purchase_order_number: { ...withAdditional.additional_fields.purchase_order_number, values: [{ value: 'PO-19', page: null, evidence: null, confidence: null, status: 'found' }] } } });
  renderApp('/documents/doc-1');
  await screen.findByText('PO-18');
  await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
  await userEvent.clear(screen.getByRole('textbox', { name: 'additional purchase_order_number' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'additional purchase_order_number' }), 'PO-19');
  await userEvent.clear(screen.getByRole('textbox', { name: 'additional payment_reference' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'additional payment_reference' }), 'REF-5');
  await userEvent.click(screen.getAllByRole('button', { name: 'Remove field' })[0]);
  await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
  await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { additional_fields: [
    { key: 'payment_reference', value: 'REF-5' },
    { key: 'purchase_order_number', value: null },
  ] }));
});

it('places a 422 additional-field validation message beside the matching control', async () => {
  const withAdditional = { ...detail, additional_fields: { purchase_order_number: { label: 'Purchase order number', original_labels: ['PO No.'], values: [{ value: 'PO-18', page: 1, evidence: null, confidence: 0.9, status: 'found' as const }] } } };
  api.extractionsForDocument.mockResolvedValue(extractionList([withAdditional]));
  api.extraction.mockResolvedValue(withAdditional);
  api.patchExtraction.mockRejectedValue(new ApiError(422, 'invalid_patch', { detail: 'additional_fields[0].value is invalid' }));
  renderApp('/documents/doc-1');
  await screen.findByText('PO-18');
  await userEvent.click(screen.getByRole('button', { name: 'Edit fields' }));
  await userEvent.clear(screen.getByRole('textbox', { name: 'additional purchase_order_number' }));
  await userEvent.type(screen.getByRole('textbox', { name: 'additional purchase_order_number' }), 'A');
  await userEvent.click(screen.getByRole('button', { name: 'Save changed fields' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This value was not accepted. Check it and try again.');
  expect(screen.queryByText('invalid_patch')).not.toBeInTheDocument();
});

describe('AI suggestions on demand', () => {
  it('hides Get AI suggestions for ineligible failed extractions', async () => {
    const failedDetail = { ...detail, status: 'failed', error_code: 'llm_timeout' };
    api.extractionsForDocument.mockResolvedValue(extractionList([failedDetail]));
    api.extraction.mockResolvedValue(failedDetail);
    renderApp('/documents/doc-1');
    await screen.findByText(/timed out|failed/i);
    expect(screen.queryByRole('button', { name: 'Get AI suggestions' })).not.toBeInTheDocument();
  });

  it('handles loading, error with retry, and empty state', async () => {
    let rejectFirst: (err: Error) => void = () => {};
    api.requestAiSuggestions
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }))
      .mockResolvedValueOnce({ items: [], dropped_count: 0, model: 'openai/gpt-oss-120b' });
    renderApp('/documents/doc-1');
    const button = await screen.findByRole('button', { name: 'Get AI suggestions' });
    await userEvent.click(button);
    expect(screen.getByRole('button', { name: 'Getting AI suggestions…' })).toBeDisabled();
    rejectFirst(new ApiError(503, 'AI suggestions are temporarily unavailable'));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No AI suggestions')).toBeInTheDocument();
  });

  it('renders AI results, ignores items, and hides Apply for non-applicable items', async () => {
    api.requestAiSuggestions.mockResolvedValue({
      items: [
        { field_key: 'supplier_name', current_value: 'Northstar Ltd', proposed_value: 'Northstar Limited', reason: 'Full legal name in header', confidence: 'high', evidence: 'Supplier: Northstar Limited', applicable: true },
        { field_key: 'currency', current_value: 'USD', proposed_value: 'EUR', reason: 'Manual field check', confidence: 'low', evidence: 'EUR', applicable: false },
      ],
      dropped_count: 0,
      model: 'openai/gpt-oss-120b',
    });
    renderApp('/documents/doc-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Get AI suggestions' }));
    expect(await screen.findByText(/AI suggestion: supplier name/i)).toBeInTheDocument();
    expect(screen.getByText(/Confidence: high/)).toBeInTheDocument();
    expect(screen.getByText(/Evidence: Supplier: Northstar Limited/)).toBeInTheDocument();
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1);
    const ignoreButtons = screen.getAllByRole('button', { name: 'Ignore' });
    await userEvent.click(ignoreButtons[0]);
    expect(screen.queryByText(/AI suggestion: supplier name/i)).not.toBeInTheDocument();
  });

  it('refreshes and skips PATCH when an AI suggestion is stale', async () => {
    api.patchExtraction.mockClear();
    api.requestAiSuggestions.mockResolvedValue({
      items: [
        { field_key: 'supplier_name', current_value: 'Northstar Ltd', proposed_value: 'Northstar Limited', reason: 'Full legal name in header', confidence: 'medium', evidence: 'Supplier: Northstar Limited', applicable: true },
      ],
      dropped_count: 0,
      model: 'openai/gpt-oss-120b',
    });
    renderApp('/documents/doc-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Get AI suggestions' }));
    await screen.findByText(/AI suggestion: supplier name/i);
    api.extraction.mockResolvedValueOnce({ ...detail, fields: { ...detail.fields, supplier_name: 'Changed Elsewhere' } });
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('This value changed. Suggestions were refreshed; review them before applying.')).toBeInTheDocument();
    expect(api.patchExtraction).not.toHaveBeenCalled();
  });

  it('dismisses an applied AI suggestion card after a successful PATCH', async () => {
    api.patchExtraction.mockClear();
    api.requestAiSuggestions.mockResolvedValue({
      items: [
        { field_key: 'supplier_name', current_value: 'Northstar Ltd', proposed_value: 'Northstar Limited', reason: 'Full legal name in header', confidence: 'high', evidence: 'Supplier: Northstar Limited', applicable: true },
      ],
      dropped_count: 0,
      model: 'openai/gpt-oss-120b',
    });
    api.patchExtraction.mockResolvedValue({ ...detail, fields: { ...detail.fields, supplier_name: 'Northstar Limited' }, supplier_name_norm: 'northstar limited' });
    renderApp('/documents/doc-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Get AI suggestions' }));
    await screen.findByText(/AI suggestion: supplier name/i);
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.patchExtraction).toHaveBeenCalledWith('ext-1', { supplier_name: 'Northstar Limited' }));
    await waitFor(() => expect(screen.queryByText(/AI suggestion: supplier name/i)).not.toBeInTheDocument());
    expect(screen.getByText('No AI suggestions')).toBeInTheDocument();
  });
});
