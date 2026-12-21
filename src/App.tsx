import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, BadgeCheck, Bell, Check, CheckCircle2,
  ChevronDown, CircleAlert, CloudUpload, FileClock, FileSearch, FileSpreadsheet,
  FileText, Filter, FolderOpen, HelpCircle, LayoutDashboard, LoaderCircle, MoreHorizontal,
  RefreshCw, Search, Settings2, ShieldCheck, Sparkles, Upload, X, type LucideIcon,
} from 'lucide-react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiMode, documentApi } from './api/client';
import type { DocumentRecord, DocumentStatus, InvoiceData, ValidationIssue } from './api/types';

const queryKey = ['documents'];

function money(value: number | null, currency: string | null = 'USD') {
  if (value === null) return '—';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency || ''} ${value.toFixed(2)}`.trim();
  }
}

function shortDate(value: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

function exportDocumentCsv(documents: DocumentRecord[]) {
  const quote = (value: string | number | null) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const rows = [
    ['File', 'Supplier', 'Invoice number', 'Total', 'Currency', 'Status', 'Uploaded'],
    ...documents.map((item) => [item.fileName, item.supplierName, item.invoiceNumber, item.total, item.currency, item.status, item.uploadedAt]),
  ];
  const blob = new Blob([rows.map((row) => row.map(quote).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'docuverify-documents.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

function StatusBadge({ status }: { status: DocumentStatus }) {
  const labels: Record<DocumentStatus, string> = {
    uploaded: 'Uploaded', queued: 'Queued', inspecting: 'Inspecting', inspected: 'Inspected',
    extracting: 'Extracting', validating: 'Validating', review_required: 'Needs review', completed: 'Complete', failed: 'Failed',
  };
  return <span className={`status status-${status}`}><span className="status-dot" />{labels[status]}</span>;
}

function FileTypeIcon({ type }: { type: DocumentRecord['fileType'] }) {
  const Icon = type === 'XLSX' || type === 'CSV' ? FileSpreadsheet : FileText;
  return <span className={`file-icon file-${type.toLowerCase()}`}><Icon size={17} strokeWidth={1.8} /></span>;
}

function Sidebar() {
  const nav = [
    { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/documents', label: 'Documents', icon: FolderOpen },
    { to: '/review', label: 'Review queue', icon: FileSearch, count: '2' },
    { to: '/search', label: 'Search', icon: Search },
  ];
  return <aside className="sidebar">
    <Link to="/" className="brand"><span className="brand-mark"><span /></span><span>docu<span>verify</span></span></Link>
    <div className="workspace-switch"><span className="workspace-avatar">A</span><span className="workspace-label"><b>Acme Operations</b><small>Workspace</small></span><ChevronDown size={15} /></div>
    <div className="nav-label">WORKSPACE</div>
    <nav className="main-nav">{nav.map(({ to, label, icon: Icon, end, count }) => <NavLink to={to} end={end} key={to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{count && <span className="nav-count">{count}</span>}</NavLink>)}</nav>
    <div className="nav-label nav-label-lower">MANAGE</div>
    <nav className="main-nav"><button className="nav-item" type="button"><Settings2 size={18} strokeWidth={1.8} /><span>Settings</span></button><button className="nav-item" type="button"><HelpCircle size={18} strokeWidth={1.8} /><span>Help center</span></button></nav>
    <div className="sidebar-bottom"><div className="plan-card"><span className="plan-icon"><Sparkles size={16} /></span><div><b>Processing capacity</b><small>68% of monthly volume</small></div><span className="plan-chevron">···</span><div className="capacity-track"><span /></div></div><div className="user-row"><div className="user-avatar">SI</div><div className="user-copy"><b>Sadikul Islam</b><small>Administrator</small></div><MoreHorizontal size={18} className="user-more" /></div></div>
  </aside>;
}

function Header({ title, subtitle, onUpload }: { title: string; subtitle: string; onUpload: () => void }) {
  return <header className="topbar"><div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><b>{title}</b></div><div className="topbar-actions"><div className="system-status"><span />All systems operational</div><button className="icon-button" aria-label="Notifications"><Bell size={18} /><i /></button><button className="top-upload" onClick={onUpload}><Upload size={16} />Upload documents</button></div><div className="mobile-heading"><span>{subtitle}</span><h1>{title}</h1></div></header>;
}

function SectionHeading({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return <div className="section-heading"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>;
}

function StatCard({ label, value, note, icon: Icon, tone, change }: { label: string; value: string; note: string; icon: LucideIcon; tone: string; change?: string }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19} /></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{change && <span className="positive">{change}</span>} {note}</div></div>;
}

function DocumentTable({ documents, compact = false }: { documents: DocumentRecord[]; compact?: boolean }) {
  const navigate = useNavigate();
  return <div className="table-scroll"><table className="document-table"><thead><tr><th>DOCUMENT</th><th>SUPPLIER / INVOICE</th><th>UPLOADED</th><th>AMOUNT</th><th>STATUS</th><th aria-label="Actions" /></tr></thead><tbody>{documents.length ? documents.map((doc) => <tr key={doc.id} onClick={() => navigate(`/documents/${doc.id}`)} className="click-row"><td><div className="document-name"><FileTypeIcon type={doc.fileType} /><div><b>{doc.fileName}</b><small>{doc.pages} {doc.pages === 1 ? 'page' : 'pages'} <span>·</span> {doc.fileType}</small></div></div></td><td><div className="supplier-cell">{doc.supplierName || <span className="muted">—</span>}<small>{doc.invoiceNumber || 'Invoice details pending'}</small></div></td><td className="date-cell">{shortDate(doc.uploadedAt)}</td><td className="amount-cell">{money(doc.total, doc.currency)}</td><td><StatusBadge status={doc.status} /></td><td><button className="row-more" aria-label={`More actions for ${doc.fileName}`} onClick={(event) => event.stopPropagation()}><MoreHorizontal size={17} /></button></td></tr>) : <tr><td colSpan={6}><div className="empty-state"><FileSearch size={25} /><b>No documents match</b><span>Try a different search or upload a document.</span></div></td></tr>}</tbody></table>{compact && documents.length > 0 && <div className="table-footer"><span>Showing {documents.length} sample documents</span><Link to="/documents">View all documents <ArrowRight size={14} /></Link></div>}</div>;
}

function Overview() {
  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => documentApi.listDocuments() });
  const documents = data?.items ?? [];
  const reviewCount = documents.filter((doc) => doc.status === 'review_required' || doc.status === 'failed').length;
  const failedCount = documents.filter((doc) => doc.status === 'failed').length;
  const completedCount = documents.filter((doc) => doc.status === 'completed').length;
  const processingCount = documents.filter((doc) => ['queued', 'inspecting', 'inspected', 'extracting', 'validating'].includes(doc.status)).length;
  return <main className="page-content">
    <SectionHeading eyebrow="SAMPLE WORKSPACE · MONDAY, DECEMBER 21, 2026" title="Good morning, Sadikul" description="Explore a sample of document processing and review workflows." actions={<button className="button-secondary" onClick={() => exportDocumentCsv(documents)}><ArrowDownToLine size={16} />Export sample CSV</button>} />
    <div className="stats-grid"><StatCard label="Documents processed" value={String(completedCount)} note="in this sample set" icon={BadgeCheck} tone="tone-blue" /><StatCard label="Needs attention" value={String(reviewCount)} note="review or retry" icon={CircleAlert} tone="tone-amber" /><StatCard label="Processing" value={String(processingCount).padStart(2, '0')} note="sample jobs" icon={LoaderCircle} tone="tone-purple" /><StatCard label="Failed documents" value={`${failedCount}`} note="retry available" icon={FileClock} tone="tone-rose" /></div>
    <section className="content-card recent-card"><div className="card-heading"><div><h2>Recent documents</h2><p>Latest uploads and processing activity</p></div><div className="card-actions"><button className="small-filter"><Filter size={15} />Last 7 days<ChevronDown size={14} /></button><Link to="/documents" className="text-link">View all <ArrowRight size={15} /></Link></div></div>{isLoading ? <div className="loading-row"><LoaderCircle className="spin" size={19} /> Loading documents…</div> : isError ? <div className="inline-error">Could not load documents. Check the API connection and retry.</div> : <DocumentTable documents={documents.slice(0, 5)} compact />}</section>
    <div className="overview-bottom"><section className="content-card processing-card"><div className="card-heading"><div><h2>Processing activity</h2><p>Illustrative sample trend</p></div><button className="small-filter">Sample week <ChevronDown size={14} /></button></div><div className="chart-area"><div className="chart-y"><span>100</span><span>75</span><span>50</span><span>25</span><span>0</span></div><div className="chart-bars">{[['M',45,65],['T',60,76],['W',54,71],['T',77,88],['F',49,68],['S',28,40],['S',38,57]].map(([day, processed, success], i) => <div className="bar-group" key={`${day}-${i}`}><div className="bars"><span style={{ height: `${processed}%` }} /><span style={{ height: `${success}%` }} /></div><small>{day}</small></div>)}</div></div><div className="chart-legend"><span><i className="legend-processed" />Documents processed</span><span><i className="legend-success" />Successfully extracted</span></div></section><section className="content-card queue-card"><div className="card-heading"><div><h2>Review queue</h2><p>Documents needing your attention</p></div><Link to="/review" className="round-arrow"><ArrowRight size={16} /></Link></div><div className="queue-summary"><div className="queue-number">{String(reviewCount).padStart(2, '0')}</div><div><b>Documents to review</b><span>Sample review and retry items</span></div></div><div className="queue-progress"><span>Sample list</span><b>{documents.length} documents</b><div><i style={{ width: `${Math.max(16, ((documents.filter((doc) => doc.status === 'completed').length) / Math.max(1, documents.length)) * 100)}%` }} /></div></div><Link to="/review" className="review-link">Open review queue <ArrowRight size={15} /></Link></section></div>
  </main>;
}

function DocumentsPage({ reviewOnly = false }: { reviewOnly?: boolean }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All documents');
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: [...queryKey, search], queryFn: () => documentApi.listDocuments(search) });
  const visible = useMemo(() => (data?.items ?? []).filter((doc) => {
    if (reviewOnly) return doc.status === 'review_required' || doc.status === 'failed';
    if (filter === 'Needs review') return doc.status === 'review_required';
    if (filter === 'Failed') return doc.status === 'failed';
    if (filter === 'Completed') return doc.status === 'completed';
    return true;
  }), [data, filter, reviewOnly]);
  const title = reviewOnly ? 'Review queue' : 'Documents';
  return <main className="page-content"><SectionHeading eyebrow={reviewOnly ? 'QUALITY CONTROL' : 'DOCUMENT LIBRARY'} title={title} description={reviewOnly ? 'Resolve flagged fields and verify extracted invoice details.' : 'Manage uploads, processing status and extracted invoice data.'} actions={<UploadButton />} />
    <section className="content-card list-card"><div className="list-toolbar"><div className="segmented-tabs">{(reviewOnly ? ['Needs attention', 'All flagged'] : ['All documents', 'Needs review', 'Completed', 'Failed']).map((item) => <button key={item} onClick={() => setFilter(item === 'Needs attention' || item === 'All flagged' ? 'Needs review' : item)} className={filter === item || (reviewOnly && item === 'Needs attention') ? 'selected' : ''}>{item}{item === 'Needs review' && <span className="tab-count">2</span>}</button>)}</div><div className="list-controls"><label className="table-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search documents" /><kbd>⌘ K</kbd></label><button className="square-button" aria-label="Filter documents"><Filter size={16} /></button><button className="square-button" aria-label="Refresh" onClick={() => void refetch()}><RefreshCw size={15} /></button></div></div>{isLoading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> Loading documents…</div> : isError ? <div className="error-panel">Could not load documents. <button onClick={() => void refetch()}>Try again</button></div> : <DocumentTable documents={visible} />}</section>
    <div className="list-note"><ShieldCheck size={15} /><span>Documents are processed in the background. You can leave this page while jobs continue.</span></div>
  </main>;
}

function UploadButton() {
  const [open, setOpen] = useState(false);
  return <><button className="button-primary" onClick={() => setOpen(true)}><Upload size={16} />Upload documents</button>{open && <UploadDialog onClose={() => setOpen(false)} />}</>;
}

function UploadDialog({ onClose }: { onClose: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState('');
  const queryClient = useQueryClient();
  const upload = useMutation({ mutationFn: (items: File[]) => documentApi.uploadDocuments(items), onSuccess: () => { void queryClient.invalidateQueries({ queryKey }); setMessage('Upload added to the processing queue.'); } });
  const addFiles = (incoming: FileList | null) => { if (!incoming) return; setFiles((current) => [...current, ...Array.from(incoming)].filter((file, index, all) => all.findIndex((candidate) => candidate.name === file.name && candidate.size === file.size) === index)); };
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="upload-modal" role="dialog" aria-modal="true" aria-labelledby="upload-title"><div className="modal-head"><div><span className="eyebrow">NEW UPLOAD</span><h2 id="upload-title">Add documents</h2><p>Upload invoices and supporting files for processing.</p></div><button className="icon-button modal-close" onClick={onClose} aria-label="Close"><X size={18} /></button></div>{message ? <div className="success-message"><CheckCircle2 size={21} /><div><b>{message}</b><span>New files will appear in your document list.</span></div></div> : <><label className={`dropzone${dragging ? ' dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}><input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv" onChange={(event) => addFiles(event.target.files)} /><span className="drop-icon"><CloudUpload size={23} /></span><b>Drop files here, or <em>browse</em></b><small>PDF, JPG, PNG, TIFF, XLSX, XLS, CSV · up to 50 MB per file</small></label>{files.length > 0 && <div className="selected-files">{files.map((file) => <div className="selected-file" key={`${file.name}-${file.size}`}><FileText size={15} /><span>{file.name}</span><small>{(file.size / 1024 / 1024).toFixed(1)} MB</small><button onClick={() => setFiles((current) => current.filter((item) => item !== file))} aria-label={`Remove ${file.name}`}><X size={14} /></button></div>)}</div>}<div className="upload-note"><ShieldCheck size={15} />Your files are encrypted in transit and at rest.</div></>}{upload.isError && <div className="inline-error">{upload.error.message}</div>}<div className="modal-actions"><button className="button-secondary" onClick={onClose}>{message ? 'Close' : 'Cancel'}</button>{!message && <button className="button-primary" disabled={!files.length || upload.isPending} onClick={() => upload.mutate(files)}>{upload.isPending ? <LoaderCircle size={16} className="spin" /> : <Upload size={16} />}{upload.isPending ? 'Uploading…' : `Upload ${files.length || ''} ${files.length === 1 ? 'file' : 'files'}`}</button>}</div></section></div>;
}

function ReviewPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { data: document, isLoading, isError } = useQuery({
    queryKey: [...queryKey, id],
    queryFn: () => documentApi.getDocument(id),
  });
  const [saved, setSaved] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceData>();
  const current = invoice ?? document?.invoice;
  const save = useMutation({
    mutationFn: (value: InvoiceData) => documentApi.saveCorrections(id, value),
    onSuccess: (value) => {
      setInvoice(value.invoice);
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  const retry = useMutation({
    mutationFn: () => documentApi.reprocess(id),
    onSuccess: () => {
      setSaved(false);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  if (isLoading) return <main className="page-content"><div className="loading-row"><LoaderCircle className="spin" size={18} /> Loading document…</div></main>;
  if (isError || !document) return <main className="page-content"><div className="error-panel">Document not found or unavailable. <Link to="/documents">Return to documents</Link></div></main>;

  const updateInvoice = (patch: Partial<InvoiceData>) => {
    if (current) setInvoice({ ...current, ...patch });
  };

  return <main className="page-content review-page">
    <div className="review-topline">
      <Link to="/documents" className="back-link"><ArrowLeft size={15} />All documents</Link>
      <div className="review-step"><span>Sample document review</span><button className="square-button" aria-label="Previous document"><ArrowLeft size={15} /></button><button className="square-button" aria-label="Next document"><ArrowRight size={15} /></button></div>
    </div>
    <div className="review-title">
      <div className="title-file"><FileTypeIcon type={document.fileType} /><div><h1>{document.fileName}</h1><span>Uploaded {shortDate(document.uploadedAt)} <span className="dot-separator">·</span> {document.pages} {document.pages === 1 ? 'page' : 'pages'}</span></div></div>
      <div className="review-title-actions"><StatusBadge status={document.status} /><button className="button-secondary"><MoreHorizontal size={16} />More</button></div>
    </div>
    <div className="review-layout">
      <section className="source-panel">
        <div className="panel-toolbar"><div><b>Source document</b><span className="source-badge"><ShieldCheck size={12} />Sample data</span></div><div><button className="square-button" aria-label="Zoom out" disabled>−</button><span className="zoom-value">100%</span><button className="square-button" aria-label="Zoom in" disabled>+</button><button className="square-button" aria-label="Download source" disabled><ArrowDownToLine size={15} /></button></div></div>
        <div className="paper-stage">
          {current ? <article className="invoice-paper">
            <div className="paper-top"><div className="paper-logo"><span>{current.supplierName.charAt(0).toUpperCase()}</span><div><b>{current.supplierName.toUpperCase()}</b><small>SUPPLIER INVOICE</small></div></div><div className="paper-invoice-heading"><span>INVOICE</span><b>{current.invoiceNumber}</b></div></div>
            <div className="paper-rule" />
            <div className="paper-meta"><div><small>BILL TO</small><b>{current.customerName}</b><span>Customer details from source document</span></div><div><small>INVOICE DETAILS</small><span>Invoice date <b>{current.invoiceDate}</b></span><span>Pages <b>{document.pages}</b></span><span>Currency <b>{current.currency}</b></span></div></div>
            <div className="paper-lines"><div className="paper-line header"><span>DESCRIPTION</span><span>QTY</span><span>RATE</span><span>AMOUNT</span></div>{current.lineItems.map((line) => <div className="paper-line" key={`${line.description}-${line.quantity}`}><span>{line.description}</span><span>{line.quantity}</span><span>{money(line.unitPrice, current.currency)}</span><span>{money(line.amount, current.currency)}</span></div>)}<div className="paper-empty" /><div className="paper-empty short" /></div>
            <div className="paper-total"><div><span>Subtotal</span><b>{money(current.subtotal, current.currency)}</b></div><div><span>Tax</span><b>{money(current.tax, current.currency)}</b></div><div className="grand-total"><span>Total due</span><b>{money(current.total, current.currency)}</b></div></div>
            <div className="paper-footer">Illustrative source preview generated from sample data.</div>
          </article> : <div className="source-unavailable"><FileSearch size={25} /><b>Source preview unavailable</b><span>The sample record has no extracted invoice content yet.</span><span className="source-filename">{document.fileName}</span></div>}
        </div>
        <div className="source-footer"><span>Sample page 1</span><div><button className="square-button" aria-label="Previous page" disabled><ArrowLeft size={15} /></button><button className="square-button" aria-label="Next page" disabled><ArrowRight size={15} /></button></div><span>Fit to page <ChevronDown size={13} /></span></div>
      </section>
      <section className="extraction-panel">
        <div className="extract-head"><div><div className="extract-title"><h2>Extracted information</h2><span className="ai-pill"><Sparkles size={12} />AI extracted</span></div><p>Review the fields below and correct anything that looks off.</p></div>{document.confidence !== null && <div className="confidence-pill"><span />{Math.round(document.confidence * 100)}% confidence</div>}</div>
        {document.issues.length > 0 && <div className="validation-box"><div className="validation-title"><CircleAlert size={16} /><b>Validation needs attention</b><span>{document.issues.length} {document.issues.length === 1 ? 'issue' : 'issues'}</span></div>{document.issues.map((issue) => <Issue key={issue.id} issue={issue} />)}</div>}
        {saved && <div className="saved-banner"><CheckCircle2 size={16} />Changes saved. Document marked complete.</div>}
        <div className="fields-grid">{current ? <>
          <Field label="Invoice number" value={current.invoiceNumber} onChange={(value) => updateInvoice({ invoiceNumber: value })} />
          <Field label="Invoice date" value={current.invoiceDate} onChange={(value) => updateInvoice({ invoiceDate: value })} type="date" />
          <Field label="Supplier name" value={current.supplierName} onChange={(value) => updateInvoice({ supplierName: value })} />
          <Field label="Customer name" value={current.customerName} onChange={(value) => updateInvoice({ customerName: value })} />
          <Field label="Subtotal" value={String(current.subtotal ?? '')} onChange={(value) => updateInvoice({ subtotal: value ? Number(value) : null })} prefix={current.currency} />
          <Field label="Tax" value={String(current.tax ?? '')} onChange={(value) => updateInvoice({ tax: value ? Number(value) : null })} prefix={current.currency} />
          <Field label="Total" value={String(current.total ?? '')} onChange={(value) => updateInvoice({ total: value ? Number(value) : null })} prefix={current.currency} />
          <Field label="Currency" value={current.currency} onChange={(value) => updateInvoice({ currency: value })} />
        </> : <div className="empty-extraction"><FileSearch size={18} /><span>Structured invoice fields aren't available yet.</span></div>}</div>
        {current && <div className="line-items"><div className="line-heading"><h3>Line items</h3><button className="text-link" onClick={() => updateInvoice({ lineItems: [...current.lineItems, { description: '', quantity: 1, unitPrice: 0, amount: 0 }] })}>+ Add item</button></div><div className="line-table"><div className="line-row line-header"><span>Description</span><span>Qty</span><span>Rate</span><span>Amount</span></div>{current.lineItems.map((line, index) => <div className="line-row" key={`${line.description}-${index}`}><input aria-label={`Line item ${index + 1} description`} value={line.description} onChange={(event) => updateInvoice({ lineItems: current.lineItems.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item) })} /><input aria-label={`Line item ${index + 1} quantity`} type="number" min="0" step="1" value={line.quantity} onChange={(event) => { const quantity = Number(event.target.value); updateInvoice({ lineItems: current.lineItems.map((item, itemIndex) => itemIndex === index ? { ...item, quantity, amount: Math.round(quantity * item.unitPrice * 100) / 100 } : item) }); }} /><input aria-label={`Line item ${index + 1} unit price`} type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => { const unitPrice = Number(event.target.value); updateInvoice({ lineItems: current.lineItems.map((item, itemIndex) => itemIndex === index ? { ...item, unitPrice, amount: Math.round(item.quantity * unitPrice * 100) / 100 } : item) }); }} /><b>{money(line.amount, current.currency)}</b></div>)}</div></div>}
        <div className="evidence-note"><ShieldCheck size={15} /><span>Sample values are illustrative. Real source evidence will be linked after the backend review contract is available.</span></div>
        <div className="review-actions"><button className="button-secondary" onClick={() => retry.mutate()} disabled={retry.isPending}><RefreshCw size={15} className={retry.isPending ? 'spin' : ''} />Reprocess</button><button className="button-primary" onClick={() => current && save.mutate(current)} disabled={!current || save.isPending}>{save.isPending ? <LoaderCircle size={15} className="spin" /> : <Check size={16} />}{save.isPending ? 'Saving…' : 'Save corrections'}</button></div>
        {(save.isError || retry.isError) && <div className="inline-error">{(save.error || retry.error)?.message}</div>}
      </section>
    </div>
  </main>;
}

function Field({ label, value, onChange, type = 'text', prefix }: { label: string; value: string; onChange: (value: string) => void; type?: string; prefix?: string }) {
  return <label className="field"><span>{label}</span><div className="field-input">{prefix && <i>{prefix}</i>}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} /></div></label>;
}

function Issue({ issue }: { issue: ValidationIssue }) {
  return <div className="issue-row"><span className={`issue-symbol ${issue.severity}`}><ArrowDown size={12} /></span><div><b>{issue.title}</b><span>{issue.detail}</span></div><button className="issue-action">View</button></div>;
}

function SearchPage() {
  const [search, setSearch] = useState('');
  const [semantic, setSemantic] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: [...queryKey, search], queryFn: () => documentApi.listDocuments(search), enabled: search.trim().length > 0 });
  return <main className="page-content"><SectionHeading eyebrow="DOCUMENT DISCOVERY" title="Search documents" description="Find invoices by supplier, invoice number, file name or extracted content." /><section className="content-card search-card"><div className="search-large"><Search size={21} /><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search invoices, suppliers, amounts…" /><kbd>↵</kbd></div><div className="search-options"><span>Search mode</span><button className={`mode-option${!semantic ? ' active' : ''}`} onClick={() => setSemantic(false)}><Search size={14} />Keyword</button><button className={`mode-option${semantic ? ' active' : ''}`} onClick={() => setSemantic(true)}><Sparkles size={14} />Semantic <span className="soon-label">Preview</span></button><span className="search-hint">Semantic search will connect when the backend endpoint is available.</span></div>{!search && <div className="search-empty"><div className="search-empty-icon"><FileSearch size={22} /></div><b>Search across your documents</b><span>Search invoice numbers, suppliers, amounts and extracted text.</span><div className="suggestions"><button onClick={() => setSearch('Northstar')}>Northstar</button><button onClick={() => setSearch('NS-1048')}>NS-1048</button><button onClick={() => setSearch('invoice')}>Invoice</button></div></div>}{search && <div className="search-results"><div className="result-count">{isLoading ? 'Searching…' : `${data?.total ?? 0} results for “${search}”`}</div>{!isLoading && <DocumentTable documents={data?.items ?? []} />}</div>}</section></main>;
}

function App() {
  const [uploadOpen, setUploadOpen] = useState(false);
  const titleForPath = (path: string) => path.startsWith('/documents/') ? 'Document review' : path === '/documents' ? 'Documents' : path === '/review' ? 'Review queue' : path === '/search' ? 'Search' : 'Overview';
  const location = useLocation();
  const pageTitle = titleForPath(location.pathname);
  const pageSubtitle = 'Document intelligence workspace';
  return <div className="app-shell"><Sidebar /><div className="main-shell"><Header title={pageTitle} subtitle={pageSubtitle} onUpload={() => setUploadOpen(true)} /><Routes><Route path="/" element={<Overview />} /><Route path="/documents" element={<DocumentsPage />} /><Route path="/documents/:id" element={<ReviewPage />} /><Route path="/review" element={<DocumentsPage reviewOnly />} /><Route path="/search" element={<SearchPage />} /><Route path="*" element={<Overview />} /></Routes><footer className="app-footer"><span>DocuVerify · Document intelligence</span><span className="footer-health"><span />Connected to {apiMode === 'mock' ? 'sample workspace' : 'local API'}</span></footer></div>{uploadOpen && <UploadDialog onClose={() => setUploadOpen(false)} />}</div>;
}

export default App;
