import { describe, expect, it, vi } from 'vitest';
import type { ExtractionDetail, Issue } from './api/types';
import { backendExtractionFailureCodes, backendIssueCodes } from './backendContractFixtures';
import {
  buildReviewCards,
  canEditReviewCard,
  extractionFailureMessage,
  extractionFailureWording,
  focusTargetForCard,
  isMissingValue,
  issueWording,
} from './reviewIssues';

let nextIssueId = 0;
function issue(code: string, field: string | null, severity = 'warning', detail: Record<string, unknown> = {}, related: string | null = null): Issue {
  nextIssueId += 1;
  return { id: `issue-${nextIssueId}`, code, severity, field, related_extraction_id: related, detail, created_at: '2026-01-01T00:00:00Z' };
}

function record(overrides: Partial<ExtractionDetail> = {}): ExtractionDetail {
  return {
    id: 'extraction-1', segment_id: 'segment-1', record_index: 0, status: 'completed', error_code: null,
    source: 'llm', fields: { invoice_number: 'INV-7', supplier_name: 'Acme', line_items: [] },
    additional_fields: {}, original_fields: null, review_status: 'needs_review', invoice_number_norm: 'INV-7',
    supplier_name_norm: 'acme', invoice_date: null, currency: null, total_amount: null,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', issues: [], suggestions: [], ...overrides,
  };
}

describe('backend issue wording contract', () => {
  it('has a wording entry for every issue code in the committed backend fixture', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const code of backendIssueCodes) {
      const text = issueWording(issue(code, 'invoice_date'), 'Invoice date');
      expect(text).not.toContain('This check needs review.');
    }
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('has a separate readable wording entry for every extraction failure fixture code', () => {
    for (const code of backendExtractionFailureCodes) {
      expect(extractionFailureWording[code]).toBeTruthy();
      expect(extractionFailureMessage(code)).not.toContain(code);
    }
    expect(Object.keys(extractionFailureWording).sort()).toEqual([...backendExtractionFailureCodes].sort());
  });
});

describe('review card grouping and content', () => {
  it('merges reasons by field and drops duplicate field and code pairs', () => {
    const cards = buildReviewCards(record({
      issues: [
        issue('missing_required_field', 'invoice_date', 'error'),
        issue('missing_required_field', 'invoice_date', 'error'),
        issue('value_not_found_in_text', 'invoice_date', 'warning'),
      ],
    }));
    expect(cards.fieldCards).toHaveLength(1);
    expect(cards.fieldCards[0].title).toBe('Invoice date is missing');
    expect(cards.fieldCards[0].severityLabel).toBe('Needs fixing');
    expect(cards.fieldCards[0].reasons.map((reason) => reason.code)).toEqual([
      'missing_required_field', 'value_not_found_in_text',
    ]);
  });

  it.each([
    [null, true, 'Not found'],
    [undefined, true, 'Not found'],
    ['', true, 'Not found'],
    ['   ', true, 'Not found'],
    [0, false, '0'],
  ])('handles stored current value %j', (value, missing, current) => {
    const fields = value === undefined ? {} : { invoice_number: value };
    const cards = buildReviewCards(record({ fields, invoice_number_norm: null, issues: [issue('missing_required_field', 'invoice_number', 'error')] }));
    expect(cards.fieldCards[0].title).toBe(`Invoice number ${missing ? 'is missing' : 'needs review'}`);
    expect(cards.fieldCards[0].currentValues).toEqual([current]);
  });

  it('treats only null, absent and blank strings as missing', () => {
    expect(isMissingValue(null)).toBe(true);
    expect(isMissingValue(undefined)).toBe(true);
    expect(isMissingValue(' \n ')).toBe(true);
    expect(isMissingValue(0)).toBe(false);
    expect(isMissingValue(false)).toBe(false);
  });

  it('uses numeric context supplied by a totals mismatch issue', () => {
    const message = issueWording(issue('totals_mismatch', null, 'error', {
      computed_total: '110.00', stated_total: '115.00', difference: '5.00',
    }), 'Invoice check');
    expect(message).toBe('Subtotal plus tax is 110.00, but the stated total is 115.00 (difference: 5.00).');
  });

  it('retains page and evidence only when the issue payload provides them', () => {
    const withEvidence = buildReviewCards(record({ issues: [
      issue('value_not_found_in_text', 'invoice_date', 'warning', { page: 2, evidence: 'Date shown as 10 July' }),
    ] }));
    const withoutEvidence = buildReviewCards(record({ issues: [issue('ambiguous_date', 'invoice_date')] }));
    expect(withEvidence.fieldCards[0].reasons[0]).toMatchObject({ page: 2, evidence: 'Date shown as 10 July' });
    expect(withoutEvidence.fieldCards[0].reasons[0]).toMatchObject({ page: null, evidence: null });
  });

  it('sorts fixing cards before review cards and uses existing invoice field order', () => {
    const cards = buildReviewCards(record({
      issues: [
        issue('missing_customer_name', 'customer_name'),
        issue('missing_required_field', 'total', 'error'),
        issue('missing_required_field', 'invoice_date', 'error'),
      ],
    }));
    expect(cards.fieldCards.map((card) => card.title)).toEqual([
      'Invoice date is missing', 'Total is missing', 'Customer name is missing',
    ]);
  });

  it('places every needs-fixing card before review cards, including invoice-level checks', () => {
    const cards = buildReviewCards(record({
      issues: [
        issue('missing_customer_name', 'customer_name', 'warning'),
        issue('totals_mismatch', null, 'error', { computed_total: '5', stated_total: '6', difference: '1' }),
      ],
    }));
    expect(cards.cards.map((card) => card.severityLabel)).toEqual(['Needs fixing', 'Please review']);
  });

  it('groups line item reasons per row and field and sorts rows', () => {
    const cards = buildReviewCards(record({
      fields: { line_items: [{ amount: '4.00' }, { amount: null }] },
      issues: [
        issue('line_amount_mismatch', 'line_items[1].amount', 'warning', { expected: '2', actual: '4', difference: '2' }),
        issue('negative_amount', 'line_items[0].amount', 'warning'),
        issue('line_amount_mismatch', 'line_items[1].amount', 'warning', { expected: '2', actual: '4', difference: '2' }),
      ],
    }));
    expect(cards.rowCards.map((card) => card.title)).toEqual([
      'Line item 1: Amount needs review', 'Line item 2: Amount is missing',
    ]);
    expect(cards.rowCards[1].reasons).toHaveLength(1);
    expect(cards.rowCards[0].editableField).toBe('line_items[0].amount');
  });

  it('uses the stored additional-field label and supports the existing manual editor', () => {
    const cards = buildReviewCards(record({
      additional_fields: { purchase_order_number: { label: 'Purchase order number', original_labels: ['PO No.'], values: [{ value: null, page: 2, evidence: 'PO No. ???', confidence: 0.4, status: 'uncertain' }] } },
      issues: [issue('value_not_found_in_text', 'additional_fields[0]', 'warning', { additional_field_key: 'purchase_order_number' })],
    }));
    expect(cards.fieldCards[0].title).toBe('Purchase order number is missing');
    expect(cards.fieldCards[0].reasons[0].text).toBe('The extracted value could not be matched to the invoice text.');
    expect(canEditReviewCard(cards.fieldCards[0])).toBe(true);
    expect(focusTargetForCard(cards.fieldCards[0])).toBe('additional:purchase_order_number');
  });

  it('keeps an old additional-field issue without a stored key at invoice level', () => {
    const cards = buildReviewCards(record({
      issues: [issue('value_not_found_in_text', 'additional_fields[0]', 'warning')],
    }));
    expect(cards.fieldCards).toHaveLength(0);
    expect(cards.invoiceCards[0].title).toBe('Invoice check');
    expect(cards.invoiceCards[0].reasons[0].text).toBe('An additional field could not be matched to the invoice text.');
    expect(canEditReviewCard(cards.invoiceCards[0])).toBe(false);
  });

  it('keeps invoice-level checks separate and formats differing components as a list', () => {
    const cards = buildReviewCards(record({ issues: [
      issue('duplicate_invoice_value_mismatch', null, 'error', { total_differs: 1, currency_differs: 1, date_differs: 1 }),
      issue('segment_needs_review', null, 'warning'),
    ] }));
    expect(cards.invoiceCards.map((card) => card.title)).toEqual(['Invoice check', 'Invoice check']);
    expect(cards.invoiceCards[0].reasons[0].text).toContain('total, currency, and date');
    expect(cards.invoiceCards[1].reasons[0].text).toBe('This invoice needs a manual check before you rely on it.');
    expect(cards.invoiceCards.every((card) => !canEditReviewCard(card))).toBe(true);
  });

  it('uses a safe last-resort wording without showing or leaking an unknown code in the UI text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const message = issueWording(issue('unmapped_secret_code', 'invoice_date'), 'Invoice date');
    expect(message).toBe('Invoice date: This check needs review.');
    expect(message).not.toContain('unmapped_secret_code');
    expect(warn).toHaveBeenCalledWith('Unmapped invoice review issue code', 'unmapped_secret_code');
    warn.mockRestore();
  });
});
