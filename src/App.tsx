import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError, documentApi, isTerminalDocument } from './api/client';
import type { DocumentRecord, Extraction, ExtractionDetail, ExtractionFilters, Segment, UploadOutcome } from './api/types';

const pollMs = 2500;
const terminalForExtraction = ['extracted', 'partially_extracted', 'review_required', 'completed'];
const display = (value: unknown) => value === null || value === undefined || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const issueDetail = (value: unknown) => typeof value === 'object' && value !== null && 'message' in value ? String(value.message) : display(value);
const statusLabel = (status: string) => status.replaceAll('_', ' ');

function useDocumentIndex(offset = 0) {
  return useQuery({
    queryKey: ['documents', offset],
    queryFn: async () => {
      const list = await documentApi.listDocuments(20, offset);
      const summaries = await Promise.all(list.items.filter((doc) => terminalForExtraction.includes(doc.status)).map(async (doc) => [doc.id, await documentApi.extractionsForDocument(doc.id)] as const));
      return { ...list, summaries: Object.fromEntries(summaries) };
    },
    refetchInterval: (query) => {
      const result = query.state.data;
      if (!result) return false;
      const docsBusy = result.items.some((doc: DocumentRecord) => !isTerminalDocument(doc.status));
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
      {query.isLoading ? <p role="status">Loading documents…</p> : query.isError ? <p role="alert" className="error">Could not load documents. {query.error.message}</p> : rows.length === 0 ? <p>No documents yet.</p> : <div className="table-wrap"><table><thead><tr><th>File</th><th>Type</th><th>Status</th><th>Pages</th><th>Extraction records</th><th>Uploaded</th></tr></thead><tbody>{rows.map((doc) => { const summary = query.data?.summaries[doc.id]?.summary; return <tr key={doc.id}><td><Link to={`/documents/${doc.id}`}>{doc.original_filename}</Link>{doc.error && <small className="error block">{doc.error}</small>}</td><td>{doc.file_type}</td><td><Status status={doc.status} /></td><td>{doc.page_count ?? '—'}</td><td>{summary ? `${summary.pending} pending · ${summary.failed} failed · ${summary.completed} complete` : terminalForExtraction.includes(doc.status) ? 'None' : 'Waiting'}</td><td>{new Date(doc.created_at).toLocaleString()}</td></tr>; })}</tbody></table></div>}
      <div className="pagination"><button disabled={page === 0} onClick={() => setPage((n) => n - 1)}>Previous</button><button disabled={rows.length < 20} onClick={() => setPage((n) => n + 1)}>Next</button></div>
    </section></main>;
}

function Status({ status }: { status: string }) { return <span className={`badge badge-${status}`}>{statusLabel(status)}</span>; }

function DocumentDetail() {
  const { id = '' } = useParams();
  const cache = useQueryClient();
  const doc = useQuery({ queryKey: ['document', id], queryFn: () => documentApi.getDocument(id), refetchInterval: (query) => query.state.data && !isTerminalDocument(query.state.data.status) ? pollMs : false });
  const segments = useQuery({ queryKey: ['segments', id, doc.data?.status], queryFn: () => documentApi.segments(id), refetchInterval: () => doc.data && !isTerminalDocument(doc.data.status) ? pollMs : false });
  const records = useQuery({ queryKey: ['document-extractions', id, doc.data?.status], queryFn: () => documentApi.extractionsForDocument(id), refetchInterval: (q) => (doc.data && !isTerminalDocument(doc.data.status)) || (q.state.data?.summary?.pending ?? 0) > 0 ? pollMs : false });
  const [message, setMessage] = useState('');
  const retryDoc = useMutation({ mutationFn: () => documentApi.retryDocument(id), onSuccess: () => { setMessage('Document retry queued.'); void cache.invalidateQueries({ queryKey: ['document'] }); void cache.invalidateQueries({ queryKey: ['documents'] }); }, onError: (cause) => setMessage(errorMessage(cause)) });
  const retryExtraction = useMutation({ mutationFn: () => documentApi.retryExtraction(id), onSuccess: () => { setMessage('Extraction retry queued.'); void cache.invalidateQueries({ queryKey: ['document-extractions', id] }); void cache.invalidateQueries({ queryKey: ['documents'] }); }, onError: (cause) => setMessage(errorMessage(cause)) });
  if (doc.isLoading) return <main className="page"><p role="status">Loading document…</p></main>;
  if (doc.isError) return <main className="page"><p role="alert" className="error">{doc.error.message}</p></main>;
  const document = doc.data;
  if (!document) return <main className="page"><p role="alert" className="error">Document not found.</p></main>;
  const allRecords = records.data?.items ?? [];
  return <main className="page"><Link to="/">← Documents</Link><div className="page-title"><div><p className="eyebrow">DOCUMENT DETAIL</p><h1>{document.original_filename}</h1><p>{document.file_type} · {document.page_count ?? 'Unknown'} pages · {document.id}</p></div><Status status={document.status} /></div>
    {['failed', 'partially_extracted'].includes(document.status) && <button disabled={retryDoc.isPending} onClick={() => retryDoc.mutate()}>Retry document</button>}{message && <p role="status">{message}</p>}
    {document.error && <p className="error">{document.error}</p>}
    <section className="panel"><div className="panel-heading"><div><h2>Invoice segments</h2><p>Automatic segmentation boundaries</p></div></div>{segments.isError ? <p role="alert">{segments.error.message}</p> : segments.isLoading ? <p>Loading segments…</p> : segments.data?.length ? <div className="table-wrap"><table><thead><tr><th>Segment</th><th>Pages</th><th>Status</th><th>Confidence</th><th>Invoice hint</th><th>Reasons</th><th>Source</th></tr></thead><tbody>{segments.data.map((s: Segment) => <tr key={s.id}><td>{s.segment_index}</td><td>{s.page_start}–{s.page_end}</td><td>{s.status}</td><td>{s.confidence}</td><td>{s.invoice_number_hint ?? '—'}</td><td>{s.reasons.join(', ')}</td><td>{s.source}</td></tr>)}</tbody></table></div> : <p>No segments.</p>}</section>
    <section className="panel"><div className="panel-heading"><div><h2>Extraction records</h2><p>{records.data?.summary ? `${records.data.summary.pending} pending · ${records.data.summary.failed} failed · ${records.data.summary.skipped} skipped` : 'Loading status…'}</p></div>{document.status === 'extracted' && records.data?.summary?.failed ? <button disabled={retryExtraction.isPending} onClick={() => retryExtraction.mutate()}>Retry failed extractions</button> : null}</div>
      {records.isError ? <p role="alert">{records.error.message}</p> : records.isLoading ? <p>Loading extraction records…</p> : allRecords.length ? <div className="record-list">{allRecords.map((record) => <ExtractionCard key={record.id} record={record} documentId={id} />)}</div> : <p>No extraction records.</p>}
    </section></main>;
}

function errorMessage(error: unknown) { return error instanceof ApiError ? `${error.message}${error.status === 409 ? ' (request conflicts with the current processing state)' : ''}` : error instanceof Error ? error.message : 'Request failed'; }

const editableFields = ['invoice_number', 'invoice_date', 'supplier_name', 'customer_name', 'subtotal', 'tax', 'total', 'currency', 'line_items'] as const;
type EditableField = typeof editableFields[number];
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
function ExtractionCard({ record, documentId }: { record: Extraction; documentId?: string }) {
  const detail = useQuery({ queryKey: ['extraction', record.id], queryFn: () => documentApi.extraction(record.id), refetchInterval: (query) => query.state.data?.status === 'pending' ? pollMs : false });
  const cache = useQueryClient();
  useEffect(() => { void cache.invalidateQueries({ queryKey: ['extraction', record.id] }); }, [cache, record.id, record.status, record.updated_at]);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [lineItems, setLineItems] = useState('[]');
  const [error, setError] = useState('');
  const mutation = useMutation({ mutationFn: (patch: Record<string, unknown>) => documentApi.patchExtraction(record.id, patch), onSuccess: (updated) => { cache.setQueryData(['extraction', record.id], updated); void cache.invalidateQueries({ queryKey: ['extraction'], predicate: (query) => query.queryKey[1] !== record.id }); void cache.invalidateQueries({ queryKey: ['search'] }); void cache.invalidateQueries({ queryKey: ['document-extractions', documentId] }); void cache.invalidateQueries({ queryKey: ['documents'] }); setEditing(false); setError(''); }, onError: (cause) => setError(cause instanceof ApiError && cause.status === 422 ? `Validation error (422): ${cause.message}` : errorMessage(cause)) });
  const current = detail.data;
  const value = (field: EditableField) => values[field] ?? (current && initialValue(current, field) != null ? String(initialValue(current, field)) : '');
  const retry = useMutation({ mutationFn: () => documentApi.retryExtraction(documentId!), onSuccess: () => { setError('Extraction retry queued.'); void cache.invalidateQueries({ queryKey: ['document-extractions', documentId] }); }, onError: (cause) => setError(errorMessage(cause)) });
  const beginEdit = () => { setValues({}); setCleared(new Set()); setLineItems(JSON.stringify(initialValue(current!, 'line_items') ?? [], null, 2)); setEditing(true); };
  const save = () => {
    const patch: Record<string, unknown> = {};
    for (const field of editableFields) {
      if (cleared.has(field)) patch[field] = null;
      else if (field === 'line_items' && values[field] !== undefined) {
        try { patch[field] = JSON.parse(lineItems); } catch { setError('Line items must be valid JSON.'); return; }
      } else if (field !== 'line_items' && values[field] !== undefined && values[field] !== display(initialValue(current!, field))) {
        patch[field] = values[field] === '' ? null : values[field];
      }
    }
    if (Object.keys(patch).length === 0) { setEditing(false); return; }
    mutation.mutate(patch);
  };
  if (!current) return <article className="record"><b>Record {record.id}</b><p>{detail.isLoading ? 'Loading details…' : detail.error?.message}</p></article>;
  return <article className="record"><div className="panel-heading"><div><h3>Record {record.record_index + 1}</h3><p><Status status={current.status} /> · review: {current.review_status} · {current.source}</p></div>{current.status === 'failed' && documentId && <button disabled={retry.isPending} onClick={() => retry.mutate()}>Retry failed extraction</button>}</div>
    {current.error_code && <p role="alert" className="error">Extraction error: {current.error_code}</p>}
    {!editing && error && <p role="status">{error}</p>}
    <div className="fields">{editableFields.filter((field) => field !== 'line_items').map((field) => <div key={field}><b>{field.replaceAll('_', ' ')}</b><span>{display(initialValue(current, field))}</span></div>)}<div className="line-items"><b>Line items</b><pre>{display(initialValue(current, 'line_items'))}</pre></div></div>
    {current.issues.length > 0 && <div className="issues"><h4>Validation issues</h4>{current.issues.map((issue) => <div key={issue.id} className={`issue issue-${issue.severity}`}><strong>{issue.severity}: {issue.code}</strong><span>Field: {issue.field ?? 'not specified'}</span><p>{issueDetail(issue.detail)}</p>{issue.code.toLowerCase().includes('duplicate') && (issue.related_extraction_id ? <Link to={`/search?extraction_id=${issue.related_extraction_id}`}>Open related extraction {issue.related_extraction_id}</Link> : <span>Related duplicate record is unavailable (no related id was returned).</span>)}</div>)}</div>}
    {editing && <div className="edit-form"><h4>Manual correction</h4>{editableFields.filter((field) => field !== 'line_items').map((field) => <label key={field}>{field.replaceAll('_', ' ')}<input type={field === 'invoice_date' ? 'date' : 'text'} maxLength={field === 'currency' ? 3 : undefined} aria-label={field.replaceAll('_', ' ')} value={value(field)} onChange={(event) => { const changed = field === 'currency' ? event.target.value.toUpperCase() : event.target.value; setValues((old) => ({ ...old, [field]: changed })); setCleared((old) => { const next = new Set(old); next.delete(field); return next; }); }} /><button type="button" onClick={() => setCleared((old) => new Set(old).add(field))}>Clear</button>{cleared.has(field) && <small>Will send null</small>}</label>)}<label>Line items JSON (replaced as a whole list)<textarea value={lineItems} onChange={(event) => { setLineItems(event.target.value); setValues((old) => ({ ...old, line_items: 'changed' })); }} /></label>{error && <p className="error" role="alert">{error}</p>}<div className="form-actions"><button onClick={() => setEditing(false)}>Cancel</button><button className="primary" disabled={mutation.isPending} onClick={save}>Save changed fields</button></div></div>}
    {!editing && <button onClick={beginEdit}>Edit fields</button>}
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
      {results.isLoading ? <p role="status">Searching…</p> : results.isError ? <p role="alert" className="error">{results.error.message}</p> : <><p>{results.data!.total} results</p><div className="table-wrap"><table><thead><tr><th>Supplier</th><th>Invoice</th><th>Date</th><th>Total</th><th>Review</th><th>Record</th></tr></thead><tbody>{results.data!.items.map((item: Extraction) => <tr key={item.id}><td>{item.supplier_name_norm ?? display(item.fields.supplier_name)}</td><td>{item.invoice_number_norm ?? display(item.fields.invoice_number)}</td><td>{item.invoice_date ?? '—'}</td><td>{item.total_amount ?? '—'} {item.currency}</td><td>{item.review_status}</td><td><Link to={`/search?extraction_id=${item.id}`}>{item.id.slice(0, 8)}</Link></td></tr>)}</tbody></table></div><div className="pagination"><button disabled={!applied.offset} onClick={() => setApplied({ ...applied, offset: Math.max(0, (applied.offset ?? 0) - 20) })}>Previous</button><button disabled={(applied.offset ?? 0) + 20 >= results.data!.total} onClick={() => setApplied({ ...applied, offset: (applied.offset ?? 0) + 20 })}>Next</button></div></>}
    </section></main>;
}

export default function App() {
  const [showUpload, setShowUpload] = useState(false);
  const navigate = useNavigate();
  return <div className="app"><header className="topbar"><Link className="brand" to="/">Docu<span>Verify</span></Link><nav><NavLink to="/" end>Documents</NavLink><NavLink to="/search">Search extractions</NavLink></nav><button className="primary" onClick={() => setShowUpload((open) => !open)}>Upload files</button></header>{showUpload && <div className="global-upload"><UploadBox onUploaded={() => navigate('/')} /></div>}<Routes><Route path="/" element={<DocumentList />} /><Route path="/documents/:id" element={<DocumentDetail />} /><Route path="/search" element={<SearchPage />} /><Route path="*" element={<DocumentList />} /></Routes><footer>DocuVerify · Local API at 127.0.0.1:8000</footer></div>;
}
