import type { DocumentApi, DocumentRecord, InvoiceData } from './types';

const initialDocuments: DocumentRecord[] = [
  {
    id: 'doc-1008', fileName: 'northstar-invoice-1048.pdf', fileType: 'PDF', status: 'review_required',
    uploadedAt: '2026-12-21T09:42:00Z', pages: 3, supplierName: 'Northstar Office Supply',
    invoiceNumber: 'NS-1048', total: 12840, currency: 'USD', confidence: 0.91,
    issues: [{ id: 'issue-1', severity: 'warning', title: 'Total differs from line items', detail: 'Extracted line items total $12,740.00; invoice total is $12,840.00.', field: 'total' }],
    invoice: { invoiceNumber: 'NS-1048', invoiceDate: '2026-12-18', supplierName: 'Northstar Office Supply', customerName: 'Acme Operations', subtotal: 12000, tax: 840, total: 12840, currency: 'USD', lineItems: [
      { description: 'A4 copy paper, case', quantity: 40, unitPrice: 180, amount: 7200 },
      { description: 'Toner cartridge, black', quantity: 8, unitPrice: 692.5, amount: 5540 },
    ] },
  },
  {
    id: 'doc-1007', fileName: 'atlas-freight-dec-19.pdf', fileType: 'PDF', status: 'completed',
    uploadedAt: '2026-12-21T09:36:00Z', pages: 2, supplierName: 'Atlas Freight Ltd.', invoiceNumber: 'AF-7782',
    total: 4260, currency: 'USD', confidence: 0.98, issues: [],
    invoice: { invoiceNumber: 'AF-7782', invoiceDate: '2026-12-19', supplierName: 'Atlas Freight Ltd.', customerName: 'Acme Operations', subtotal: 4000, tax: 260, total: 4260, currency: 'USD', lineItems: [{ description: 'Regional freight service', quantity: 1, unitPrice: 4000, amount: 4000 }] },
  },
  {
    id: 'doc-1006', fileName: 'vendor-register-q4.xlsx', fileType: 'XLSX', status: 'extracting',
    uploadedAt: '2026-12-21T09:30:00Z', pages: 8, supplierName: null, invoiceNumber: null,
    total: null, currency: null, confidence: null, issues: [],
  },
  {
    id: 'doc-1005', fileName: 'brightline-invoice-2081.pdf', fileType: 'PDF', status: 'failed',
    uploadedAt: '2026-12-21T09:18:00Z', pages: 1, supplierName: 'Brightline Media', invoiceNumber: null,
    total: null, currency: null, confidence: null,
    issues: [{ id: 'issue-2', severity: 'error', title: 'Text extraction failed', detail: 'The document could not be read. Retry with OCR or upload a clearer scan.' }],
  },
  {
    id: 'doc-1004', fileName: 'greenfield-invoice-558.pdf', fileType: 'PDF', status: 'completed',
    uploadedAt: '2026-12-20T16:24:00Z', pages: 4, supplierName: 'Greenfield Packaging', invoiceNumber: 'GP-558',
    total: 9870, currency: 'USD', confidence: 0.99, issues: [],
    invoice: { invoiceNumber: 'GP-558', invoiceDate: '2026-12-17', supplierName: 'Greenfield Packaging', customerName: 'Acme Operations', subtotal: 9000, tax: 870, total: 9870, currency: 'USD', lineItems: [{ description: 'Corrugated cartons', quantity: 600, unitPrice: 15, amount: 9000 }] },
  },
  {
    id: 'doc-1003', fileName: 'city-power-receipt.png', fileType: 'PNG', status: 'queued',
    uploadedAt: '2026-12-20T15:51:00Z', pages: 1, supplierName: null, invoiceNumber: null,
    total: null, currency: null, confidence: null, issues: [],
  },
];

let records = structuredClone(initialDocuments);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const mockApi: DocumentApi = {
  async listDocuments(query = '') {
    await delay(180);
    const normalized = query.trim().toLowerCase();
    const items = normalized
      ? records.filter((item) => [
          item.fileName,
          item.supplierName,
          item.invoiceNumber,
          item.total === null ? '' : String(item.total),
          ...(item.invoice?.lineItems.map((line) => line.description) ?? []),
        ].some((value) => value?.toLowerCase().includes(normalized)))
      : records;
    return { items: structuredClone(items), total: items.length };
  },
  async getDocument(id) {
    await delay(120);
    return structuredClone(records.find((item) => item.id === id) ?? null);
  },
  async saveCorrections(id, invoice: InvoiceData) {
    await delay(220);
    const index = records.findIndex((item) => item.id === id);
    if (index < 0) throw new Error('Document not found');
    records[index] = { ...records[index], invoice, supplierName: invoice.supplierName, invoiceNumber: invoice.invoiceNumber, total: invoice.total, currency: invoice.currency, status: 'completed', issues: [] };
    return structuredClone(records[index]);
  },
  async reprocess(id) {
    await delay(260);
    const index = records.findIndex((item) => item.id === id);
    if (index < 0) throw new Error('Document not found');
    records[index] = { ...records[index], status: 'queued', issues: [] };
    return structuredClone(records[index]);
  },
  async uploadDocuments(files) {
    await delay(350);
    const created = files.map((file, index) => {
      const extension = file.name.split('.').pop()?.toUpperCase() || 'PDF';
      const type = (['PDF', 'XLSX', 'CSV', 'PNG', 'JPG', 'TIFF'].includes(extension) ? extension : 'PDF') as DocumentRecord['fileType'];
      return { id: `doc-${Date.now()}-${index}`, fileName: file.name, fileType: type, status: 'queued' as const, uploadedAt: new Date().toISOString(), pages: 1, supplierName: null, invoiceNumber: null, total: null, currency: null, confidence: null, issues: [] };
    });
    records = [...created, ...records];
    return structuredClone(created);
  },
};
