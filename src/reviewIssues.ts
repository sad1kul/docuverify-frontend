import type { AdditionalField, ExtractionDetail, Issue } from './api/types';

export interface ReviewReason {
  code: string;
  text: string;
  page: number | null;
  evidence: string | null;
}

export interface ReviewCard {
  id: string;
  scope: 'field' | 'line_item' | 'invoice';
  fieldKey: string | null;
  additionalFieldKey?: string;
  rowIndex?: number;
  fieldName: string;
  title: string;
  severity: 'error' | 'warning';
  severityLabel: 'Needs fixing' | 'Please review';
  currentValues: string[];
  reasons: ReviewReason[];
  relatedExtractionId?: string;
  editableField?: string;
}

export interface ReviewCardGroups {
  cards: ReviewCard[];
  fieldCards: ReviewCard[];
  rowCards: ReviewCard[];
  invoiceCards: ReviewCard[];
}

export const fieldLabels: Record<string, string> = {
  invoice_number: 'Invoice number',
  invoice_date: 'Invoice date',
  supplier_name: 'Supplier name',
  customer_name: 'Customer name',
  subtotal: 'Subtotal',
  tax: 'Tax',
  total: 'Total',
  currency: 'Currency',
  description: 'Description',
  quantity: 'Quantity',
  unit_price: 'Unit price',
  amount: 'Amount',
};

const standardOrder = [
  'invoice_number', 'invoice_date', 'supplier_name', 'customer_name',
  'subtotal', 'tax', 'total', 'currency',
];
const editableFields = new Set([...standardOrder, 'line_items']);

type IssueDetail = Record<string, unknown>;
const detailOf = (issue: Issue): IssueDetail => (
  typeof issue.detail === 'object' && issue.detail !== null && !Array.isArray(issue.detail)
    ? issue.detail as IssueDetail
    : {}
);
const safeText = (value: unknown): string | null => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
};
const humanField = (key: string) => fieldLabels[key] ?? key.replaceAll('_', ' ').replace(/^./, (first) => first.toUpperCase());

export function isMissingValue(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

function plainValue(value: unknown): string {
  if (isMissingValue(value)) return 'Not found';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object' && value !== null && 'iso' in value) {
    return safeText((value as { iso?: unknown }).iso) ?? 'Not found';
  }
  return 'Not found';
}

function storedStandardValue(record: ExtractionDetail, key: string): unknown {
  if (Object.hasOwn(record.fields, key)) {
    const value = record.fields[key];
    if (key === 'invoice_date' && typeof value === 'object' && value !== null && 'iso' in value) {
      return (value as { iso?: unknown }).iso;
    }
    return value;
  }
  const fallback: Record<string, unknown> = {
    invoice_number: record.invoice_number_norm,
    supplier_name: record.supplier_name_norm,
    invoice_date: record.invoice_date,
    currency: record.currency,
    total: record.total_amount,
  };
  return fallback[key];
}

function currentValuesForField(record: ExtractionDetail, key: string): string[] {
  if (key === 'line_items') return ['Line items'];
  return [plainValue(storedStandardValue(record, key))];
}

function currentValuesForRow(record: ExtractionDetail, rowIndex: number, key: string): string[] {
  const rows = record.fields.line_items;
  const row = Array.isArray(rows) ? rows[rowIndex] : undefined;
  const value = typeof row === 'object' && row !== null ? (row as Record<string, unknown>)[key] : undefined;
  return [plainValue(value)];
}

function storedRowValue(record: ExtractionDetail, rowIndex: number, key: string): unknown {
  const rows = record.fields.line_items;
  const row = Array.isArray(rows) ? rows[rowIndex] : undefined;
  return typeof row === 'object' && row !== null ? (row as Record<string, unknown>)[key] : undefined;
}

function currentValuesForAdditional(field: AdditionalField | undefined): string[] {
  const values = field?.values ?? [];
  if (!values.length) return ['Not found'];
  return values.map((entry) => plainValue(entry.value));
}

function additionalValueIsMissing(field: AdditionalField | undefined): boolean {
  const values = field?.values ?? [];
  return values.length === 0 || values.every((entry) => isMissingValue(entry.value));
}

function numberText(detail: IssueDetail, key: string): string | null {
  return safeText(detail[key]);
}

function listWords(parts: string[]): string {
  if (parts.length < 2) return parts[0] ?? 'invoice details';
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

export function issueWording(issue: Issue, readableField: string): string {
  const context = detailOf(issue);
  switch (issue.code) {
    case 'missing_required_field':
      return `No ${readableField.toLowerCase()} was found.`;
    case 'invalid_currency':
      return 'The currency code is not recognized.';
    case 'totals_mismatch': {
      const computed = numberText(context, 'computed_total');
      const stated = numberText(context, 'stated_total');
      const difference = numberText(context, 'difference');
      return computed && stated && difference
        ? `Subtotal plus tax is ${computed}, but the stated total is ${stated} (difference: ${difference}).`
        : 'Subtotal plus tax does not match the stated total.';
    }
    case 'line_items_sum_mismatch': {
      const sum = numberText(context, 'lines_sum');
      const subtotal = numberText(context, 'subtotal');
      const difference = numberText(context, 'difference');
      const tolerance = numberText(context, 'tolerance');
      return sum && subtotal && difference && tolerance
        ? `Line items add to ${sum}, but subtotal is ${subtotal} (difference: ${difference}; tolerance: ${tolerance}).`
        : 'The line items do not add up to the subtotal.';
    }
    case 'duplicate_invoice':
      return issue.related_extraction_id
        ? 'This invoice matches another record. Compare the linked invoice.'
        : 'This invoice matches another record.';
    case 'duplicate_invoice_value_mismatch': {
      const components = [
        context.total_differs ? 'total' : null,
        context.currency_differs ? 'currency' : null,
        context.date_differs ? 'date' : null,
      ].filter((value): value is string => value !== null);
      return `The matching invoice differs in ${listWords(components)}.`;
    }
    case 'missing_customer_name':
      return 'No customer name was found.';
    case 'line_amount_mismatch': {
      const expected = numberText(context, 'expected');
      const actual = numberText(context, 'actual');
      const difference = numberText(context, 'difference');
      return expected && actual && difference
        ? `The line item amount is ${actual}; expected ${expected} (difference: ${difference}).`
        : 'The line item amount does not match quantity multiplied by unit price.';
    }
    case 'negative_amount':
      return 'This amount is negative.';
    case 'ambiguous_date':
      return 'The invoice date could not be interpreted consistently. Please review the date on the invoice.';
    case 'value_not_found_in_text':
      if (issue.field?.startsWith('additional_fields[') && !safeText(context.additional_field_key)) {
        return 'An additional field could not be matched to the invoice text.';
      }
      return 'The extracted value could not be matched to the invoice text.';
    case 'segment_partially_sent': {
      const sent = numberText(context, 'pages_sent');
      const total = numberText(context, 'pages_total');
      const truncated = numberText(context, 'truncated_pages');
      return sent && total && truncated
        ? `Only ${sent} of ${total} pages were sent for extraction; ${truncated} pages were truncated.`
        : 'Some invoice pages could not be sent for extraction.';
    }
    case 'low_ocr_confidence': {
      const average = numberText(context, 'average_percent');
      const threshold = numberText(context, 'threshold_percent');
      return average && threshold
        ? `OCR confidence was ${average}%, below the ${threshold}% threshold.`
        : 'Text recognition confidence was low.';
    }
    case 'segment_needs_review':
      return 'This invoice needs a manual check before you rely on it.';
    default:
      console.warn('Unmapped invoice review issue code', issue.code);
      return `${readableField || 'Invoice check'}: This check needs review.`;
  }
}

function reasonFor(issue: Issue, fieldName: string): ReviewReason {
  const context = detailOf(issue);
  const page = typeof context.page === 'number' && Number.isInteger(context.page) ? context.page : null;
  return {
    code: issue.code,
    text: issueWording(issue, fieldName),
    page,
    evidence: safeText(context.evidence ?? context.snippet),
  };
}

function makeCard(
  id: string,
  scope: ReviewCard['scope'],
  fieldKey: string | null,
  fieldName: string,
  values: string[],
  issues: Issue[],
  options: { additionalFieldKey?: string; rowIndex?: number; relatedExtractionId?: string; missing?: boolean } = {},
): ReviewCard {
  const severity: 'error' | 'warning' = issues.some((issue) => issue.severity === 'error') ? 'error' : 'warning';
  const missing = options.missing ?? (values.length === 0 || values.every((value) => value === 'Not found'));
  const title = scope === 'invoice'
    ? 'Invoice check'
    : scope === 'line_item'
      ? `Line item ${(options.rowIndex ?? 0) + 1}: ${fieldName} ${missing ? 'is missing' : 'needs review'}`
      : `${fieldName} ${missing ? 'is missing' : 'needs review'}`;
  const firstRelated = issues.find((issue) => issue.related_extraction_id)?.related_extraction_id;
  return {
    id,
    scope,
    fieldKey,
    additionalFieldKey: options.additionalFieldKey,
    rowIndex: options.rowIndex,
    fieldName,
    title,
    severity,
    severityLabel: severity === 'error' ? 'Needs fixing' : 'Please review',
    currentValues: values,
    reasons: issues.map((issue) => reasonFor(issue, fieldName)),
    relatedExtractionId: firstRelated ?? undefined,
    editableField: scope === 'invoice' ? undefined : options.additionalFieldKey ?? fieldKey ?? undefined,
  };
}

function severityOrder(card: ReviewCard): number { return card.severity === 'error' ? 0 : 1; }

export function buildReviewCards(record: ExtractionDetail): ReviewCardGroups {
  const standardGroups = new Map<string, Issue[]>();
  const additionalGroups = new Map<string, Issue[]>();
  const rowGroups = new Map<string, { rowIndex: number; fieldKey: string; issues: Issue[] }>();
  const invoiceGroups = new Map<string, Issue[]>();
  const additionalKeys = Object.keys(record.additional_fields ?? {});

  for (const issue of record.issues) {
    const detail = detailOf(issue);
    const additionalKey = safeText(detail.additional_field_key);
    const rowMatch = issue.field?.match(/^line_items\[(\d+)\]\.([a-z_]+)$/);
    if (additionalKey && Object.hasOwn(record.additional_fields ?? {}, additionalKey)) {
      const group = additionalGroups.get(additionalKey) ?? [];
      if (!group.some((existing) => existing.code === issue.code)) group.push(issue);
      additionalGroups.set(additionalKey, group);
    } else if (rowMatch) {
      const rowIndex = Number(rowMatch[1]);
      const fieldKey = rowMatch[2];
      const id = `${rowIndex}:${fieldKey}`;
      const group = rowGroups.get(id) ?? { rowIndex, fieldKey, issues: [] };
      if (!group.issues.some((existing) => existing.code === issue.code)) group.issues.push(issue);
      rowGroups.set(id, group);
    } else if (issue.field && !issue.field.startsWith('additional_fields[')) {
      const group = standardGroups.get(issue.field) ?? [];
      if (!group.some((existing) => existing.code === issue.code)) group.push(issue);
      standardGroups.set(issue.field, group);
    } else {
      const invoiceKey = `${issue.field ?? 'invoice'}:${issue.code}`;
      const group = invoiceGroups.get(invoiceKey) ?? [];
      if (!group.some((existing) => existing.code === issue.code)) group.push(issue);
      invoiceGroups.set(invoiceKey, group);
    }
  }

  const fieldCards: ReviewCard[] = [];
  for (const key of standardOrder) {
    const issues = standardGroups.get(key);
    if (issues) fieldCards.push(makeCard(`field:${key}`, 'field', key, humanField(key), currentValuesForField(record, key), issues, { missing: isMissingValue(storedStandardValue(record, key)) }));
  }
  for (const [key, issues] of standardGroups) {
    if (!standardOrder.includes(key)) {
      fieldCards.push(makeCard(`field:${key}`, 'field', key, humanField(key), currentValuesForField(record, key), issues, { missing: isMissingValue(storedStandardValue(record, key)) }));
    }
  }
  for (const key of additionalKeys) {
    const issues = additionalGroups.get(key);
    const field = record.additional_fields[key];
    if (issues) fieldCards.push(makeCard(`additional:${key}`, 'field', key, field.label || humanField(key), currentValuesForAdditional(field), issues, { additionalFieldKey: key, missing: additionalValueIsMissing(field) }));
  }
  fieldCards.sort((left, right) => severityOrder(left) - severityOrder(right));

  const rowCards = [...rowGroups.values()]
    .sort((left, right) => left.rowIndex - right.rowIndex || left.fieldKey.localeCompare(right.fieldKey))
    .map(({ rowIndex, fieldKey, issues }) => makeCard(
      `line:${rowIndex}:${fieldKey}`,
      'line_item',
      `line_items[${rowIndex}].${fieldKey}`,
      humanField(fieldKey),
      currentValuesForRow(record, rowIndex, fieldKey),
      issues,
      { rowIndex, missing: isMissingValue(storedRowValue(record, rowIndex, fieldKey)) },
    ));

  const invoiceCards = [...invoiceGroups.entries()]
    .map(([id, issues]) => makeCard(`invoice:${id}`, 'invoice', null, 'Invoice check', [], issues))
    .sort((left, right) => severityOrder(left) - severityOrder(right));

  const cards = [...fieldCards, ...rowCards, ...invoiceCards]
    .map((card, position) => ({ card, position }))
    .sort((left, right) => severityOrder(left.card) - severityOrder(right.card) || left.position - right.position)
    .map(({ card }) => card);
  return { cards, fieldCards, rowCards, invoiceCards };
}

export const extractionFailureWording: Record<string, string> = {
  llm_invalid_response: 'The invoice data could not be read reliably.',
  llm_rate_limited: 'The extraction service is currently rate-limited.',
  llm_unavailable: 'The extraction service is temporarily unavailable.',
  llm_timeout: 'The extraction took too long to finish.',
  segment_too_large: 'This invoice section was too large to process.',
  too_many_records: 'This document contains more invoice records than can be processed at once.',
};

export function extractionFailureMessage(code: string | null): string {
  return (code && extractionFailureWording[code])
    || 'Extraction could not be completed. Review the source document.';
}

export function canEditReviewCard(card: ReviewCard): boolean {
  if (card.scope === 'invoice') return false;
  if (card.additionalFieldKey) return true;
  if (card.scope === 'line_item') return true;
  return card.fieldKey !== null && editableFields.has(card.fieldKey);
}

export function focusTargetForCard(card: ReviewCard): string | null {
  if (!canEditReviewCard(card)) return null;
  return card.additionalFieldKey ? `additional:${card.additionalFieldKey}` : card.fieldKey;
}
