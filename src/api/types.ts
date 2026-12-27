export type DocumentStatus = 'uploaded' | 'queued' | 'inspecting' | 'inspected' | 'extracting' | 'extracted' | 'partially_extracted' | 'validating' | 'review_required' | 'completed' | 'failed';

export type ProcessingOutcome = 'extracted' | 'no_invoice_detected' | 'failed' | 'partially_extracted';
export type ActiveStage = 'inspecting' | 'segmenting' | 'extracting';

export interface DocumentRecord {
  id: string;
  original_filename: string;
  file_type: string;
  mime_type: string;
  size_bytes: number;
  status: DocumentStatus;
  processing_outcome?: ProcessingOutcome | null;
  active_stage?: ActiveStage | null;
  page_count: number | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}
export interface DocumentList { items: DocumentRecord[]; total: number; limit: number; offset: number }
export interface UploadOutcome { filename: string; outcome: 'accepted' | 'duplicate' | 'rejected'; http_status: number; document_id: string | null; processing_job_id: string | null; status: DocumentStatus | null; error: string | null }
export interface UploadResponse { results: UploadOutcome[] }
export interface Segment { id: string; document_id: string; segment_index: number; page_start: number; page_end: number; status: string; confidence: string; reasons: string[]; invoice_number_hint: string | null; source: string }
export interface Issue { id: string; code: string; severity: string; field: string | null; related_extraction_id: string | null; detail: unknown; created_at: string }
export type AdditionalValueStatus = 'found' | 'uncertain' | 'conflicting';
export interface AdditionalFieldValue { value: string | number | null; page: number | null; evidence: string | null; confidence: number | null; status: AdditionalValueStatus }
export interface AdditionalField { label: string; original_labels: string[]; values: AdditionalFieldValue[] }
export type AdditionalFields = Record<string, AdditionalField>;
export interface AdditionalFieldPatch { key: string; value: string | number | null; label?: string }
export interface ExtractionPatch extends Record<string, unknown> { additional_fields?: AdditionalFieldPatch[] }
export interface Extraction { id: string; segment_id: string; record_index: number; status: string; error_code: string | null; source: string; fields: Record<string, unknown>; additional_fields: AdditionalFields; original_fields: Record<string, unknown> | null; review_status: string; invoice_number_norm: string | null; supplier_name_norm: string | null; invoice_date: string | null; currency: string | null; total_amount: string | null; created_at: string; updated_at: string }
export type SuggestionKind = 'suggestion' | 'computed_comparison' | 'warning';
export interface ExtractionSuggestion { rule_id: string; field_key: string; current_value: unknown; proposed_value: unknown; reason: string; kind: SuggestionKind }
export type AiConfidence = 'low' | 'medium' | 'high';
export interface AiSuggestionItem { field_key: string; current_value: unknown; proposed_value: unknown; reason: string; confidence: AiConfidence; evidence: string; applicable: boolean }
export interface AiSuggestionsResponse { items: AiSuggestionItem[]; dropped_count: number; model: string }
export interface ExtractionDetail extends Extraction { issues: Issue[]; suggestions: ExtractionSuggestion[] }
export interface ExtractionList { items: Extraction[]; total: number; limit: number; offset: number; summary?: Record<string, number> }
export interface ApiErrorPayload { error?: string; detail?: unknown }

export interface ExtractionFilters {
  supplier?: string; invoice_number?: string; date_from?: string; date_to?: string;
  currency?: string; total_min?: string; total_max?: string; review_status?: string;
  has_errors?: boolean; document_id?: string; q?: string; limit?: number; offset?: number;
}
