export const backendIssueCodes = [
  'missing_required_field',
  'invalid_currency',
  'totals_mismatch',
  'line_items_sum_mismatch',
  'duplicate_invoice',
  'duplicate_invoice_value_mismatch',
  'missing_customer_name',
  'line_amount_mismatch',
  'negative_amount',
  'ambiguous_date',
  'value_not_found_in_text',
  'segment_partially_sent',
  'low_ocr_confidence',
  'segment_needs_review',
] as const;

export const backendExtractionFailureCodes = [
  'llm_invalid_response',
  'llm_rate_limited',
  'llm_unavailable',
  'llm_timeout',
  'segment_too_large',
  'too_many_records',
] as const;
