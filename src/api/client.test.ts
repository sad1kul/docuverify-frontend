import { describe, expect, it } from 'vitest';
import { isTerminalDocument } from './client';

describe('document polling termination', () => {
  it.each(['extracted', 'partially_extracted', 'review_required', 'completed', 'failed'])(
    'stops legacy polling for terminal status %s',
    (status) => {
      expect(isTerminalDocument(status, null, null)).toBe(true);
      expect(isTerminalDocument(status, undefined, undefined)).toBe(true);
    },
  );

  it.each(['uploaded', 'queued', 'inspecting', 'inspected', 'extracting', 'validating'])(
    'continues polling for queued or active status %s',
    (status) => expect(isTerminalDocument(status, null, null)).toBe(false),
  );

  it('keeps polling whenever a verified active stage exists', () => {
    expect(isTerminalDocument('extracted', 'segmenting', null)).toBe(false);
    expect(isTerminalDocument('queued', 'inspecting', null)).toBe(false);
  });

  it.each(['extracted', 'no_invoice_detected', 'failed', 'partially_extracted'])(
    'stops polling when processing outcome is terminal: %s',
    (outcome) => expect(isTerminalDocument('queued', null, outcome)).toBe(true),
  );
});
