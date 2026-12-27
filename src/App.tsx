import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, documentApi, isTerminalDocument } from './api/client';
import type { AdditionalFieldValue, AiSuggestionItem, DocumentRecord, Extraction, ExtractionDetail, ExtractionFilters, ExtractionPatch, ExtractionSuggestion, Segment, UploadOutcome } from './api/types';
import { buildReviewCards, canEditReviewCard, extractionFailureMessage, focusTargetForCard, type ReviewCard } from './reviewIssues';

const pollMs = 2500;
const terminalForExtraction = ['extracted', 'partially_extracted', 'review_required', 'completed'];
const display = (value: unknown) => value === null || value === undefined || value === '' ? 'Not found in this invoice.' : typeof value === 'object' ? 'Available' : String(value);
const statusLabel = (status: string) => ({ needs_review: 'Needs review', valid: 'Reviewed', failed: 'Failed', completed: 'Complete', extracted: 'Extracted', partially_extracted: 'Partially extracted', review_required: 'Review required' }[status] ?? status.replaceAll('_', ' '));
const titleCase = (key: string) => key.replaceAll('_', ' ');

function useDocumentIndex(offset = 0) {
  return useQuery({
    queryKey: ['documents', offset],
    queryFn: async () => {
      const list = await documentApi.listDocuments(20, offset);
      const summaries = await Promise.all(list.items.filter((doc) => terminalForExtraction.includes(doc.status) && isTerminalDocument(doc.status, doc.active_stage, doc.processing_outcome) && doc.processing_outcome !== 'no_invoice_detected').map(async (doc) => [doc.id, await documentApi.extractionsForDocument(doc.id)] as const));
      return { ...list, summaries: Object.fromEntries(summaries) };
    },
    refetchInterval: (query) => {
      const result = query.state.data;
      if (!result) return false;
      const docsBusy = result.items.some((doc: DocumentRecord) => !isTerminalDocument(doc.status, doc.active_stage, doc.processing_outcome));
      const extractionsBusy = Object.values(result.summaries).some((list) => (list.summary?.pending ?? 0) > 0);
      return docsBusy || extractionsBusy ? pollMs : false;
    },
  });
}

function UploadBox({ onUploaded }: { onUploaded?: () => void }) {
  const [outcomes, setOutcomes] = useState<UploadOutcome[]>([]);
  const [error, setError] = useState('');
  const cache = useQueryClient();
  const upload = useMutation({ mutationFn: documentApi.upload, onSuccess: (result) => { setOutcomes(result.results); setError(''); void cache.invalidateQueries({ queryKey: ['documents'] }); onUploaded?.(); }, onError: (cause) => setError(cause instanceof Error ? cause.message : 'Upload failed') });
  return <section className="panel upload-panel">
    <label className="drop-target"><span className="upload-mark">↑</span><strong>Upload invoices</strong><span>PDF, images, CSV, XLS and XLSX. Choose several files at once.</span><input aria-label="Upload invoice files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.csv,.xls,.xlsx" onChange={(event) => { const files = Array.from(event.target.files ?? []); if (files.length) upload.mutate(files); event.currentTarget.value = ''; }} /></label>
    {upload.isPending && <p role="status">Uploading files…</p>}{error && <p className="error" role="alert">{error}</p>}
    {outcomes.length > 0 && <div className="outcomes" aria-live="polite"><h3>Upload results</h3>{outcomes.map((item, index) => <div className="outcome" key={`${item.filename}-${index}`}><span><b>{item.filename}</b><small>{item.error ?? item.status ?? 'Upload result'}</small></span><strong className={`outcome-${item.outcome}`}>{item.outcome} · {item.http_status}</strong>{item.outcome === 'duplicate' && item.document_id && <Link to={`/documents/${item.document_id}`}>Open existing document {item.document_id.slice(0, 8)}</Link>}</div>)}</div>}
  </section>;
}

function DocumentList() {
  const [page, setPage] = useState(0);
  const query = useDocumentIndex(page * 20);
  const rows = query.data?.items ?? [];
  return <main className="page"><div className="page-title"><div><p className="eyebrow">DOCUMENT WORKSPACE</p><h1>Invoices</h1><p>Upload files and follow extraction progress.</p></div><span className="live">Auto refreshes while work is pending</span></div>
    <UploadBox />
    <section className="panel"><div className="panel-heading"><div><h2>Documents</h2><p>{query.data?.total ?? 0} total · page {page + 1}</p></div><button onClick={() => void query.refetch()}>Refresh</button></div>
      {query.isLoading ? <p role="status">Loading documents…</p> : query.isError ? <p role="alert" className="error">Could not load documents. {query.error.message}</p> : rows.length === 0 ? <p>No documents yet.</p> : <div className="table-wrap"><table><thead><tr><th>File</th><th>Type</th><th>Status</th><th>Pages</th><th>Extraction records</th><th>Uploaded</th></tr></thead><tbody>{rows.map((doc) => { const summary = query.data?.summaries[doc.id]?.summary; const isTerminal = isTerminalDocument(doc.status, doc.active_stage, doc.processing_outcome); return <tr key={doc.id}><td><Link to={`/documents/${doc.id}`}>{doc.original_filename}</Link>{!isTerminal && doc.error && <small className="error block">{doc.error}</small>}</td><td>{doc.file_type}</td><td><Status status={doc.status} /></td><td>{doc.page_count ?? '—'}</td><td>{summary ? `${summary.pending} pending · ${summary.failed} failed · ${summary.completed} complete` : isTerminal && terminalForExtraction.includes(doc.status) ? 'None' : 'Waiting'}</td><td>{new Date(doc.created_at).toLocaleString()}</td></tr>; })}</tbody></table></div>}
      <div className="pagination"><button disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Previous</button><button disabled={rows.length < 20} onClick={() => setPage((n) => n + 1)}>Next</button></div>
    </section></main>;
}

function Status({ status }: { status: string }) { return <span className={`badge badge-${status}`}>{statusLabel(status)}</span>; }

function DocumentDetail() {
  const { id = '' } = useParams();
  const cache = useQueryClient();
  const doc = useQuery({ queryKey: ['document', id], queryFn: () => documentApi.getDocument(id), refetchInterval: (query) => query.state.data && !isTerminalDocument(query.state.data.status, query.state.data.active_stage, query.state.data.processing_outcome) ? pollMs : false });
  const segments = useQuery({ queryKey: ['segments', id, doc.data?.status, doc.data?.active_stage, doc.data?.processing_outcome], queryFn: () => documentApi.segments(id), refetchInterval: () => doc.data && !isTerminalDocument(doc.data.status, doc.data.active_stage, doc.data.processing_outcome) ? pollMs : false });
  const records = useQuery({ queryKey: ['document-extractions', id, doc.data?.status, doc.data?.active_stage, doc.data?.processing_outcome], queryFn: () => documentApi.extractionsForDocument(id), enabled: Boolean(doc.data && isTerminalDocument(doc.data.status, doc.data.active_stage, doc.data.processing_outcome) && doc.data.processing_outcome !== 'no_invoice_detected'), refetchInterval: (q) => (doc.data && !isTerminalDocument(doc.data.status, doc.data.active_stage, doc.data.processing_outcome)) || (q.state.data?.summary?.pending ?? 0) > 0 ? pollMs : false });
  const [message, setMessage] = useState('');
  const retryDoc = useMutation({ mutationFn: () => documentApi.retryDocument(id), onSuccess: () => { setMessage('Document retry queued.'); void cache.invalidateQueries({ queryKey: ['document'] }); void cache.invalidateQueries({ queryKey: ['documents'] }); }, onError: (cause) => setMessage(errorMessage(cause)) });
  const rescanDoc = useMutation({ mutationFn: () => documentApi.rescanDocument(id), onSuccess: () => { setMessage('Document rescan queued.'); void cache.invalidateQueries({ queryKey: ['document'] }); void cache.invalidateQueries({ queryKey: ['segments', id] }); void cache.invalidateQueries({ queryKey: ['documents'] }); }, onError: (cause) => setMessage(errorMessage(cause)) });
  const retryExtraction = useMutation({ mutationFn: () => documentApi.retryExtraction(id), onSuccess: () => { setMessage('Extraction retry queued.'); void cache.invalidateQueries({ queryKey: ['document-extractions', id] }); void cache.invalidateQueries({ queryKey: ['documents'] }); }, onError: (cause) => setMessage(errorMessage(cause)) });
  if (doc.isLoading) return <main className="page"><p role="status">Loading document…</p></main>;
  if (doc.isError) return <main className="page"><p role="alert" className="error">{doc.error.message}</p></main>;
  const document = doc.data;
  if (!document) return <main className="page"><p role="alert" className="error">Document not found.</p></main>;
  const processing = !isTerminalDocument(document.status, document.active_stage, document.processing_outcome);
  const noInvoiceDetected = document.processing_outcome === 'no_invoice_detected';
  const allRecords = records.data?.items ?? [];
  return <main className="page"><Link to="/">← Documents</Link><div className="page-title"><div><p className="eyebrow">DOCUMENT DETAIL</p><h1>{document.original_filename}</h1><p>{document.file_type} · {document.page_count ?? 'Unknown'} pages · {document.id}</p></div><Status status={document.status} /></div>
    {['failed', 'partially_extracted'].includes(document.status) && !noInvoiceDetected && <button disabled={retryDoc.isPending || processing} onClick={() => retryDoc.mutate()}>Retry document</button>}{message && <p role="status">{message}</p>}
    {processing ? <section className="panel" aria-label="Document processing"><p role="status">Document processing is in progress.</p>{document.active_stage && <p>Current stage: {document.active_stage.replaceAll('_', ' ')}</p>}</section> : noInvoiceDetected ? <section className="panel no-invoice-notice" aria-label="No invoice detected"><p><strong>No invoice structure detected in this document.</strong></p><p>Non-invoice documents such as task briefs, contracts, and resumes do not produce extraction records.</p><button disabled={rescanDoc.isPending} onClick={() => rescanDoc.mutate()}>Rescan document</button></section> : document.error && <p className="error">{document.error}</p>}
    {!processing && <section className="panel"><div className="panel-heading"><div><h2>Invoice segments</h2><p>Automatic segmentation boundaries</p></div></div>{segments.isError ? <p role="alert">{segments.error.message}</p> : segments.isLoading ? <p>Loading segments…</p> : segments.data?.length ? <div className="table-wrap"><table><thead><tr><th>Segment</th><th>Pages</th><th>Status</th><th>Confidence</th><th>Invoice hint</th><th>Reasons</th><th>Source</th></tr></thead><tbody>{segments.data.map((s: Segment) => <tr key={s.id}><td>{s.segment_index}</td><td>{s.page_start}–{s.page_end}</td><td>{statusLabel(s.status)}</td><td>{s.confidence}</td><td>{s.invoice_number_hint ?? '—'}</td><td>{s.reasons.map((reason) => titleCase(reason)).join(', ')}</td><td>{s.source}</td></tr>)}</tbody></table></div> : <p>No segments.</p>}</section>}
    {!processing && !noInvoiceDetected && <section className="panel"><div className="panel-heading"><div><h2>Extraction records</h2><p>{records.data?.summary ? `${records.data.summary.pending} pending · ${records.data.summary.failed} failed · ${records.data.summary.skipped} skipped` : 'Loading status…'}</p></div>{document.status === 'extracted' && records.data?.summary?.failed ? <button disabled={retryExtraction.isPending} onClick={() => retryExtraction.mutate()}>Retry failed extractions</button> : null}</div>
      {records.isError ? <p role="alert">{records.error.message}</p> : records.isLoading ? <p>Loading extraction records…</p> : allRecords.length ? <div className="record-list">{allRecords.map((record) => <ExtractionCard key={record.id} record={record} documentId={id} />)}</div> : <p>No extraction records.</p>}
    </section>}
    </main>;
}

function errorMessage(error: unknown) { return error instanceof ApiError ? `${error.message}${error.status === 409 ? ' (request conflicts with the current processing state)' : ''}` : error instanceof Error ? error.message : 'Request failed'; }

const editableFields = ['invoice_number', 'invoice_date', 'supplier_name', 'customer_name', 'subtotal', 'tax', 'total', 'currency', 'line_items'] as const;
type EditableField = typeof editableFields[number];
type LineItem = { description?: string; quantity?: string | number; unit_price?: string | number; amount?: string | number };
function initialValue(record: ExtractionDetail, field: EditableField) {
  if (field in record.fields) {
    const stored = record.fields[field];
    if (field === 'invoice_date' && typeof stored === 'object' && stored !== null && 'iso' in stored) return String(stored.iso ?? '');
    return stored;
  }
  if (field === 'invoice_date') return record.invoice_date;
  if (field === 'invoice_number') return record.invoice_number_norm;
  if (field === 'supplier_name') return record.supplier_name_norm;
  if (field === 'currency') return record.currency;
  if (field === 'total') return record.total_amount;
  return field === 'line_items' ? [] : null;
}
function reviewText(value: AdditionalFieldValue) { return value.status === 'uncertain' || value.status === 'conflicting' ? 'Please review.' : null; }
function renderAdditionalValue(value: AdditionalFieldValue) {
  return <div className="additional-value"><span>{value.value === null ? (reviewText(value) ?? 'Not found in this invoice.') : String(value.value)}</span>{reviewText(value) && value.value !== null && <strong>{reviewText(value)}</strong>}{value.evidence && <small>Invoice text: {value.evidence}</small>}{value.page !== null && <small>Page {value.page}</small>}</div>;
}
function ReviewCardView({ card, onEdit }: { card: ReviewCard; onEdit: (card: ReviewCard) => void }) {
  return <article className={`review-card review-card-${card.severity}`} aria-label={`${card.severityLabel}: ${card.title}`}>
    <div className="review-card-heading"><h5>{card.title}</h5><span className="review-severity">{card.severityLabel}</span></div>
    {card.scope !== 'invoice' && <div className="review-current"><b>Current value</b><ul>{card.currentValues.map((value, index) => <li key={`${card.id}-value-${index}`}>{value}</li>)}</ul></div>}
    <ul className="review-reasons">{card.reasons.map((reason, index) => <li key={`${card.id}-${reason.code}-${index}`}><span>{reason.text}</span>{reason.evidence && <small>{reason.page !== null ? `Page ${reason.page}: ` : ''}{reason.evidence}</small>}</li>)}</ul>
    {card.relatedExtractionId && <Link to={`/search?extraction_id=${card.relatedExtractionId}`}>Compare the linked invoice</Link>}
    {canEditReviewCard(card) && <button type="button" onClick={() => onEdit(card)}>Edit manually</button>}
  </article>;
}
function suggestionValue(record: ExtractionDetail, field: string) {
  if (field in record.fields) {
    const stored = record.fields[field];
    if (field === 'invoice_date' && typeof stored === 'object' && stored !== null && 'iso' in stored) return stored.iso;
    return stored;
  }
  if (field === 'currency') return record.currency;
  if (field === 'total') return record.total_amount;
  if (field === 'invoice_date') return record.invoice_date;
  return null;
}
function suggestionKey(item: ExtractionSuggestion) {
  return JSON.stringify([item.rule_id, item.field_key, item.proposed_value]);
}
function aiSuggestionKey(item: AiSuggestionItem) {
  return JSON.stringify(['ai', item.field_key, item.proposed_value]);
}
function SuggestionView({ item, ignored, onIgnore, onApply, busy }: { item: ExtractionSuggestion; ignored: boolean; onIgnore: () => void; onApply: () => void; busy: boolean }) {
  if (ignored) return null;
  const label = item.kind === 'computed_comparison' ? 'Computed' : item.kind === 'warning' ? 'Warning' : 'Suggestion';
  return <article className={`rule-suggestion rule-suggestion-${item.kind}`}>
    <div><strong>{label}: {titleCase(item.field_key)}</strong><p>{item.reason}</p>{item.proposed_value !== null && <p>Proposed value: {String(item.proposed_value)}</p>}</div>
    <div className="suggestion-actions">{item.kind === 'suggestion' && item.proposed_value !== null && <button type="button" disabled={busy} onClick={onApply}>Apply</button>}<button type="button" onClick={onIgnore}>Ignore</button></div>
  </article>;
}
function AiSuggestionView({ item, ignored, onIgnore, onApply, busy }: { item: AiSuggestionItem; ignored: boolean; onIgnore: () => void; onApply: () => void; busy: boolean }) {
  if (ignored) return null;
  return <article className="ai-suggestion">
    <div>
      <strong>AI suggestion: {titleCase(item.field_key)}</strong> <span className={`ai-confidence ai-confidence-${item.confidence}`}>Confidence: {item.confidence}</span>
      <p>{item.reason}</p>
      {item.proposed_value !== null && <p>Proposed value: {String(item.proposed_value)}</p>}
      <blockquote className="ai-evidence">Evidence: {item.evidence}</blockquote>
      {!item.applicable && <small className="ai-readonly">Read-only (manually edited field)</small>}
    </div>
    <div className="suggestion-actions">{item.applicable && <button type="button" disabled={busy} onClick={onApply}>Apply</button>}<button type="button" onClick={onIgnore}>Ignore</button></div>
  </article>;
}
function ExtractionCard({ record, documentId }: { record: Extraction; documentId?: string }) {
  const detail = useQuery({ queryKey: ['extraction', record.id], queryFn: () => documentApi.extraction(record.id), refetchInterval: (query) => query.state.data?.status === 'pending' ? pollMs : false });
  const cache = useQueryClient();
  useEffect(() => { void cache.invalidateQueries({ queryKey: ['extraction', record.id] }); }, [cache, record.id, record.status, record.updated_at]);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [lineItems, setLineItems] = useState<LineItem[]>([]);
  const [error, setError] = useState('');
  const [additionalValues, setAdditionalValues] = useState<Record<string, string>>({});
  const [clearedAdditional, setClearedAdditional] = useState<Set<string>>(new Set());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [ignoredSuggestions, setIgnoredSuggestions] = useState<Set<string>>(new Set());
  const [aiState, setAiState] = useState<'idle' | 'loading' | 'error' | 'empty' | 'results'>('idle');
  const [aiItems, setAiItems] = useState<AiSuggestionItem[]>([]);
  const [aiError, setAiError] = useState('');
  const focusTarget = useRef<string | null>(null);
  const current = detail.data;
  const mutation = useMutation({ mutationFn: (patch: ExtractionPatch) => documentApi.patchExtraction(record.id, patch), onSuccess: (updated) => { cache.setQueryData(['extraction', record.id], updated); void cache.invalidateQueries({ queryKey: ['extraction'], predicate: (query) => query.queryKey[1] !== record.id }); void cache.invalidateQueries({ queryKey: ['search'] }); void cache.invalidateQueries({ queryKey: ['document-extractions', documentId] }); void cache.invalidateQueries({ queryKey: ['documents'] }); setEditing(false); setError(''); setFieldErrors({}); }, onError: (cause) => {
    if (cause instanceof ApiError && cause.status === 422) {
      const body = cause.body as { detail?: unknown } | undefined;
      const message = typeof body?.detail === 'string' ? body.detail : cause.message;
      const index = message.match(/additional_fields\[(\d+)\]/)?.[1];
      if (index !== undefined) {
        const changedKeys = Object.entries(additionalValues).filter(([key, next]) => !clearedAdditional.has(key) && next !== String(current?.additional_fields[key]?.values[0]?.value ?? '')).map(([key]) => key);
        const orderedKeys = [...changedKeys, ...Array.from(clearedAdditional)];
        const key = orderedKeys[Number(index)];
        if (key) setFieldErrors((old) => ({ ...old, [key]: 'This value was not accepted. Check it and try again.' }));
        else setError('One or more values were not accepted. Check the fields and try again.');
      } else setError('One or more values were not accepted. Check the fields and try again.');
    } else setError(errorMessage(cause));
  } });
  const applySuggestion = async (item: ExtractionSuggestion) => {
    setError('');
    const refreshed = await detail.refetch();
    const latest = refreshed.data;
    if (!latest) { setError('Could not refresh this extraction. Try again.'); return; }
    if (JSON.stringify(suggestionValue(latest, item.field_key)) !== JSON.stringify(item.current_value)) {
      setError('This value changed. Suggestions were refreshed; review them before applying.');
      return;
    }
    // A simultaneous edit between this refetch and PATCH is not prevented.
    await mutation.mutateAsync({ [item.field_key]: item.proposed_value });
    await detail.refetch();
  };
  const fetchAiSuggestions = async () => {
    setAiState('loading');
    setAiError('');
    try {
      const response = await documentApi.requestAiSuggestions(record.id);
      if (response.items.length === 0) {
        setAiItems([]);
        setAiState('empty');
      } else {
        setAiItems(response.items);
        setAiState('results');
      }
    } catch (cause) {
      setAiError(errorMessage(cause));
      setAiState('error');
    }
  };
  const applyAiSuggestion = async (item: AiSuggestionItem) => {
    setError('');
    const refreshed = await detail.refetch();
    const latest = refreshed.data;
    if (!latest) { setError('Could not refresh this extraction. Try again.'); return; }
    if (JSON.stringify(suggestionValue(latest, item.field_key)) !== JSON.stringify(item.current_value)) {
      setError('This value changed. Suggestions were refreshed; review them before applying.');
      return;
    }
    await mutation.mutateAsync({ [item.field_key]: item.proposed_value });
    await detail.refetch();
    setAiItems((prev) => {
      const next = prev.filter((i) => !(i.field_key === item.field_key && i.proposed_value === item.proposed_value));
      if (next.length === 0) setAiState('empty');
      return next;
    });
  };
  const value = (field: EditableField) => values[field] ?? (current && initialValue(current, field) != null ? String(initialValue(current, field)) : '');
  const retry = useMutation({ mutationFn: () => documentApi.retryExtraction(documentId!), onSuccess: () => { setError('Extraction retry queued.'); void cache.invalidateQueries({ queryKey: ['document-extractions', documentId] }); }, onError: (cause) => setError(errorMessage(cause)) });
  const beginEdit = () => { setValues({}); setCleared(new Set()); setAdditionalValues({}); setClearedAdditional(new Set()); setFieldErrors({}); const items = initialValue(current!, 'line_items'); setLineItems(Array.isArray(items) ? items.filter((item): item is LineItem => typeof item === 'object' && item !== null) : []); setEditing(true); };
  useEffect(() => {
    if (editing && focusTarget.current) {
      const target = Array.from(document.querySelectorAll<HTMLElement>('[data-review-edit-target]'))
        .find((element) => element.dataset.reviewEditTarget === focusTarget.current);
      target?.focus();
      focusTarget.current = null;
    }
  }, [editing]);
  const editReviewCard = (card: ReviewCard) => { focusTarget.current = focusTargetForCard(card); beginEdit(); };
  const save = () => {
    const patch: ExtractionPatch = {};
    for (const field of editableFields) {
      if (cleared.has(field)) patch[field] = null;
      else if (field === 'line_items' && values[field] !== undefined) patch[field] = lineItems;
      else if (field !== 'line_items' && values[field] !== undefined && values[field] !== display(initialValue(current!, field))) {
        patch[field] = values[field] === '' ? null : values[field];
      }
    }
    const changedAdditional = Object.entries(additionalValues).filter(([key]) => !clearedAdditional.has(key) && additionalValues[key] !== String(current?.additional_fields[key]?.values[0]?.value ?? ''));
    const additionalPatch = [...changedAdditional.map(([key, next]) => ({ key, value: next })), ...Array.from(clearedAdditional).map((key) => ({ key, value: null }))];
    if (additionalPatch.length) patch.additional_fields = additionalPatch;
    if (Object.keys(patch).length === 0) { setEditing(false); return; }
    mutation.mutate(patch);
  };
  if (!current) return <article className="record"><b>Record {record.id}</b><p>{detail.isLoading ? 'Loading details…' : detail.error?.message}</p></article>;
  const failed = current.status === 'failed';
  const extractionFailed = failed || current.error_code !== null;
  const reviewCards = buildReviewCards(current);
  return <article className="record"><div className="panel-heading"><div><h3>Record {record.record_index + 1}</h3><p><Status status={current.status} /> · {current.review_status === 'needs_review' ? 'Please review.' : statusLabel(current.review_status)}</p></div>{failed && documentId && <button disabled={retry.isPending} onClick={() => retry.mutate()}>Retry failed extraction</button>}</div>
    {extractionFailed ? <><p role="alert" className="error">{extractionFailureMessage(current.error_code)}</p>{failed && documentId && <p className="retry-hint">Use “Retry failed extraction” to try again.</p>}</> : <>
    {!editing && error && <p role="status">{error}</p>}
    {reviewCards.cards.length > 0 && <section className="review-cards" aria-label="Invoice review cards">
      {reviewCards.cards.map((card) => <ReviewCardView key={card.id} card={card} onEdit={editReviewCard} />)}
    </section>}
    {current.suggestions?.length > 0 && <section className="rule-suggestions" aria-label="Rule-based suggestions"><h4>Rule-based suggestions</h4>{current.suggestions.map((item) => <SuggestionView key={suggestionKey(item)} item={item} ignored={ignoredSuggestions.has(suggestionKey(item))} onIgnore={() => setIgnoredSuggestions((old) => new Set(old).add(suggestionKey(item)))} onApply={() => void applySuggestion(item)} busy={mutation.isPending} />)}</section>}
    {current.status === 'completed' && <section className="ai-suggestions" aria-label="AI suggestions">
      <div className="ai-suggestions-header">
        <h4>AI suggestions</h4>
        <button type="button" disabled={aiState === 'loading'} onClick={() => void fetchAiSuggestions()}>{aiState === 'loading' ? 'Getting AI suggestions…' : 'Get AI suggestions'}</button>
      </div>
      {aiState === 'error' && <div role="alert" className="error"><span>{aiError}</span> <button type="button" onClick={() => void fetchAiSuggestions()}>Retry</button></div>}
      {aiState === 'empty' && <p>No AI suggestions</p>}
      {aiState === 'results' && aiItems.map((item) => <AiSuggestionView key={aiSuggestionKey(item)} item={item} ignored={ignoredSuggestions.has(aiSuggestionKey(item))} onIgnore={() => setIgnoredSuggestions((old) => new Set(old).add(aiSuggestionKey(item)))} onApply={() => void applyAiSuggestion(item)} busy={mutation.isPending} />)}
    </section>}
    <div className="fields">{editableFields.filter((field) => field !== 'line_items').map((field) => <div key={field}><b>{titleCase(field)}</b><span>{display(initialValue(current, field))}</span></div>)}</div>
    {Array.isArray(initialValue(current, 'line_items')) && (initialValue(current, 'line_items') as LineItem[]).length > 0 && <section className="line-items"><h4>Line items</h4><div className="table-wrap"><table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>{(initialValue(current, 'line_items') as LineItem[]).map((item, index) => <tr key={index}><td>{display(item.description)}</td><td>{display(item.quantity)}</td><td>{display(item.unit_price)}</td><td>{display(item.amount)}</td></tr>)}</tbody></table></div></section>}
    {Object.keys(current.additional_fields ?? {}).length > 0 && <section className="additional-fields"><h4>Additional invoice fields</h4>{Object.entries(current.additional_fields).map(([key, field]) => <div className="additional-field" key={key}><div className="additional-heading"><b>{field.label || titleCase(key)}</b>{field.original_labels.length > 0 && <small>Invoice labels: {field.original_labels.join(', ')}</small>}</div>{field.values.map((item, index) => <div key={`${key}-${index}`}>{renderAdditionalValue(item)}</div>)}{editing && <label className="additional-edit">Correct {field.label || titleCase(key)}<input data-review-edit-target={`additional:${key}`} aria-label={`additional ${key}`} value={additionalValues[key] ?? String(field.values[0]?.value ?? '')} onChange={(event) => { setAdditionalValues((old) => ({ ...old, [key]: event.target.value })); setClearedAdditional((old) => { const next = new Set(old); next.delete(key); return next; }); setFieldErrors((old) => ({ ...old, [key]: '' })); }} /><button type="button" onClick={() => { setClearedAdditional((old) => new Set(old).add(key)); setAdditionalValues((old) => ({ ...old, [key]: '' })); }}>Remove field</button>{fieldErrors[key] && <small className="error" role="alert">{fieldErrors[key]}</small>}</label>}</div>)}</section>}
    {editing && <div className="edit-form"><h4>Manual correction</h4>{editableFields.filter((field) => field !== 'line_items').map((field) => <label key={field}>{titleCase(field)}<input data-review-edit-target={field} type={field === 'invoice_date' ? 'date' : 'text'} maxLength={field === 'currency' ? 3 : undefined} aria-label={titleCase(field)} value={value(field)} onChange={(event) => { const changed = field === 'currency' ? event.target.value.toUpperCase() : event.target.value; setValues((old) => ({ ...old, [field]: changed })); setCleared((old) => { const next = new Set(old); next.delete(field); return next; }); }} /><button type="button" onClick={() => setCleared((old) => new Set(old).add(field))}>Clear</button>{cleared.has(field) && <small>Will send null</small>}</label>)}<div className="line-item-editor"><h4>Line items</h4>{lineItems.map((item, index) => <div className="line-edit-row" key={index}>{(['description', 'quantity', 'unit_price', 'amount'] as const).map((column) => <label key={column}>{titleCase(column)}<input data-review-edit-target={`line_items[${index}].${column}`} aria-label={`line item ${index + 1} ${titleCase(column)}`} value={String(item[column] ?? '')} onChange={(event) => { const next = [...lineItems]; next[index] = { ...item, [column]: event.target.value }; setLineItems(next); setValues((old) => ({ ...old, line_items: 'changed' })); }} /></label>)}<button type="button" onClick={() => { setLineItems((old) => old.filter((_, row) => row !== index)); setValues((old) => ({ ...old, line_items: 'changed' })); }}>Remove row</button></div>)}<button type="button" onClick={() => { setLineItems((old) => [...old, {}]); setValues((old) => ({ ...old, line_items: 'changed' })); }}>Add line item</button></div>{error && <p className="error" role="alert">{error}</p>}<div className="form-actions"><button onClick={() => setEditing(false)}>Cancel</button><button className="primary" disabled={mutation.isPending} onClick={save}>Save changed fields</button></div></div>}
    {!editing && <button onClick={beginEdit}>Edit fields</button>}
    </>}
  </article>;
}

function SearchPage() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const extractionId = params.get('extraction_id');
  const [filters, setFilters] = useState<ExtractionFilters>({ q: params.get('q') ?? '', limit: 20, offset: 0 });
  const [applied, setApplied] = useState<ExtractionFilters>(filters);
  const results = useQuery({ queryKey: ['search', applied], queryFn: () => documentApi.search(applied) });
  const set = (name: keyof ExtractionFilters, value: string | boolean | number | undefined) => setFilters((current) => ({ ...current, [name]: value, offset: 0 }));
  const extractionDetail = useQuery({ queryKey: ['extraction', extractionId], queryFn: () => documentApi.extraction(extractionId!), enabled: Boolean(extractionId) });
  return <main className="page"><div className="page-title"><div><p className="eyebrow">EXTRACTION SEARCH</p><h1>Search invoices</h1><p>Keyword search and filter extracted records.</p></div></div>{extractionId && <section className="panel"><div className="panel-heading"><h2>Extraction record</h2><Link to="/search">Close</Link></div>{extractionDetail.data ? <ExtractionCard record={extractionDetail.data} /> : extractionDetail.isError ? <p role="alert">{extractionDetail.error.message}</p> : <p>Loading extraction…</p>}</section>}<section className="panel"><form className="filter-grid" onSubmit={(event) => { event.preventDefault(); setApplied(filters); }}><label>Keyword<input value={filters.q ?? ''} onChange={(e) => set('q', e.target.value)} placeholder="Supplier or invoice number prefix" /></label><label>Supplier<input value={filters.supplier ?? ''} onChange={(e) => set('supplier', e.target.value)} /></label><label>Invoice number<input value={filters.invoice_number ?? ''} onChange={(e) => set('invoice_number', e.target.value)} /></label><label>Document ID<input value={filters.document_id ?? ''} onChange={(e) => set('document_id', e.target.value)} /></label><label>Currency<input maxLength={3} value={filters.currency ?? ''} onChange={(e) => set('currency', e.target.value.toUpperCase())} /></label><label>Date from<input type="date" value={filters.date_from ?? ''} onChange={(e) => set('date_from', e.target.value)} /></label><label>Date to<input type="date" value={filters.date_to ?? ''} onChange={(e) => set('date_to', e.target.value)} /></label><label>Total min<input inputMode="decimal" value={filters.total_min ?? ''} onChange={(e) => set('total_min', e.target.value)} /></label><label>Total max<input inputMode="decimal" value={filters.total_max ?? ''} onChange={(e) => set('total_max', e.target.value)} /></label><label>Review status<select value={filters.review_status ?? ''} onChange={(e) => set('review_status', e.target.value || undefined)}><option value="">Any</option><option value="valid">Valid</option><option value="needs_review">Needs review</option></select></label><label>Has errors<select value={filters.has_errors === undefined ? '' : String(filters.has_errors)} onChange={(e) => set('has_errors', e.target.value === '' ? undefined : e.target.value === 'true')}><option value="">Any</option><option value="true">Yes</option><option value="false">No</option></select></label><button className="primary" type="submit">Search</button></form>
      {results.isLoading ? <p role="status">Searching…</p> : results.isError ? <p role="alert" className="error">{results.error.message}</p> : <><p>{results.data!.total} results</p><div className="table-wrap"><table><thead><tr><th>Supplier</th><th>Invoice</th><th>Date</th><th>Total</th><th>Review</th><th>Record</th></tr></thead><tbody>{results.data!.items.map((item: Extraction) => <tr key={item.id}><td>{item.status === 'failed' ? 'Extraction failed' : item.supplier_name_norm ?? display(item.fields.supplier_name)}</td><td>{item.status === 'failed' ? 'Extraction failed' : item.invoice_number_norm ?? display(item.fields.invoice_number)}</td><td>{item.status === 'failed' ? 'Extraction failed' : item.invoice_date ?? 'Not found in this invoice.'}</td><td>{item.status === 'failed' ? 'Extraction failed' : `${item.total_amount ?? 'Not found in this invoice.'}${item.currency ? ` ${item.currency}` : ''}`}</td><td>{item.status === 'failed' ? 'Extraction failed' : item.review_status === 'needs_review' ? 'Please review.' : statusLabel(item.review_status)}</td><td><Link to={`/search?extraction_id=${item.id}`}>{item.id.slice(0, 8)}</Link></td></tr>)}</tbody></table></div><div className="pagination"><button disabled={!applied.offset} onClick={() => setApplied({ ...applied, offset: Math.max(0, (applied.offset ?? 0) - 20) })}>Previous</button><button disabled={(applied.offset ?? 0) + 20 >= results.data!.total} onClick={() => setApplied({ ...applied, offset: (applied.offset ?? 0) + 20 })}>Next</button></div></>}
    </section></main>;
}

export default function App() {
  const [showUpload, setShowUpload] = useState(false);
  const navigate = useNavigate();
  return <div className="app"><header className="topbar"><Link className="brand" to="/">Docu<span>Verify</span></Link><nav><NavLink to="/" end>Documents</NavLink><NavLink to="/search">Search extractions</NavLink></nav><button className="primary" onClick={() => setShowUpload((open) => !open)}>Upload files</button></header>{showUpload && <div className="global-upload"><UploadBox onUploaded={() => navigate('/')} /></div>}<Routes><Route path="/" element={<DocumentList />} /><Route path="/documents/:id" element={<DocumentDetail />} /><Route path="/search" element={<SearchPage />} /><Route path="*" element={<DocumentList />} /></Routes><footer>DocuVerify · Local API at 127.0.0.1:8000</footer></div>;
}
