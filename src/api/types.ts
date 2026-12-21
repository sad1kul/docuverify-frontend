export type DocumentStatus =
  | 'uploaded'
  | 'queued'
  | 'inspecting'
  | 'inspected'
  | 'extracting'
  | 'validating'
  | 'review_required'
  | 'completed'
  | 'failed';

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  title: string;
  detail: string;
  field?: string;
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface InvoiceData {
  invoiceNumber: string;
  invoiceDate: string;
  supplierName: string;
  customerName: string;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  currency: string;
  lineItems: InvoiceLine[];
}

export interface DocumentRecord {
  id: string;
  fileName: string;
  fileType: 'PDF' | 'XLSX' | 'CSV' | 'PNG' | 'JPG' | 'TIFF';
  status: DocumentStatus;
  uploadedAt: string;
  pages: number;
  supplierName: string | null;
  invoiceNumber: string | null;
  total: number | null;
  currency: string | null;
  confidence: number | null;
  issues: ValidationIssue[];
  invoice?: InvoiceData;
}

export interface DocumentListResponse {
  items: DocumentRecord[];
  total: number;
}

export interface DocumentApi {
  listDocuments(query?: string): Promise<DocumentListResponse>;
  getDocument(id: string): Promise<DocumentRecord | null>;
  saveCorrections(id: string, invoice: InvoiceData): Promise<DocumentRecord>;
  reprocess(id: string): Promise<DocumentRecord>;
  uploadDocuments(files: File[]): Promise<DocumentRecord[]>;
}
