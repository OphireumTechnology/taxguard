import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { AmendmentEvidenceReview, canApproveAmendment } from '../components/workspace/AmendmentEvidenceReview';
import { runA42Amendment } from '../server/ai/workforce/batches/batch4ReviewRelease';
import type { ClientWorkforceAdvisory } from '../services/aiWorkforceService';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const docs = ['1', '2', '3'].map(i => ({ ...scope, source_id: 'source-' + i, document_record_id: 'record-' + i,
  document_version: 1, source_hash: i.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const payload = { original_tax_cents: 200, corrected_tax_cents: 100, amendment_reason: 'Corrected wages',
  original_filing_source_id: docs[0].source_id, original_filing_version: 1,
  procedure_id: 'review-v1', procedure_source_id: docs[2].source_id, procedure_document_version: 1,
  amendment_items: [{ line: '1a', original_cents: 500, corrected_cents: 400, source_id: docs[1].source_id, document_version: 1 }] };
const advisory = (input: Record<string, unknown> = payload) => {
  const data = runA42Amendment({ scope, caseRecord: { ...scope, status: 'ACTIVE', client_uid: 'client-user' },
    actor: { uid: 'staff', tenant_id: 'firm', role: 'ea', status: 'active' }, evidence: docs } as never, input);
  return { agent_id: 'A42', structured_data: data.structured_data, evidence_pins: docs,
    human_review_required: true, authoritative_mutation: false, external_submission_allowed: false } as unknown as ClientWorkforceAdvisory;
};
it('shows exact changed lines, document versions and proposal-only boundary', () => {
  const adv = advisory();
  const html = renderToStaticMarkup(<AmendmentEvidenceReview advisory={adv} />);
  expect(canApproveAmendment(adv)).toBe(true);
  expect(html).toContain('source-2 (version 1)');
  expect(html).toContain('source-1 (version 1)');
  expect(html).toContain('source-3 (version 1)');
  expect(html).toContain('Changed items (cents)');
  expect(html).toContain('No amendment is authorized or filed');
});
it('names missing prerequisites and hides approval for legacy or damaged comparison', () => {
  const input = { original_tax_cents: 200, corrected_tax_cents: 100, amendment_reason: 'Corrected wages' };
  const incomplete = advisory(input);
  const html = renderToStaticMarkup(<AmendmentEvidenceReview advisory={incomplete} />);
  expect(html).toContain('Original filing evidence and version required');
  expect(html).toContain('Applicable approved procedure evidence required');
  expect(canApproveAmendment(incomplete)).toBe(false);
  const adv = advisory();
  expect(canApproveAmendment({ ...adv, structured_data: { ...adv.structured_data, net_change_cents: 1 } })).toBe(false);
  expect(canApproveAmendment({ ...adv, structured_data: { ...adv.structured_data, amendment_schema: 'legacy' } })).toBe(false);
  expect(canApproveAmendment({ ...adv, evidence_pins: [] })).toBe(false);
});
