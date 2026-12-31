import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A14JournalProposalView,
  verifyA14JournalProposal,
  type A14EvidencePin,
  type A14JournalProposalData,
} from '../components/workspace/A14JournalProposalView';

const pins: A14EvidencePin[] = [
  { source_id: 'ev-1111', document_version: 2, source_hash: 'abcdef1234567890' },
  { source_id: 'ev-2222', document_version: 1, source_hash: '1234567890abcdef' },
];

const validProposal: A14JournalProposalData = {
  balanced: true,
  account_effects: [
    { account_code: '6100', net_debit_cents: 25_000 },
    { account_code: '2100', net_debit_cents: -25_000 },
  ],
  total_debits_cents: 25_000,
  total_credits_cents: 25_000,
  lines: [
    { account_code: '6100', debit_cents: 25_000, credit_cents: 0, memo: 'Accrued rent', evidence_source_ids: ['ev-1111'] },
    { account_code: '2100', debit_cents: 0, credit_cents: 25_000, memo: 'Accrued payable', evidence_source_ids: ['ev-2222'] },
  ],
  lines_without_evidence: 0,
  no_net_change: false,
  approval_blockers: [],
  account_catalog_verified: false,
  posting_authorized: false,
  posted_to_ledger: false,
};

describe('verifyA14JournalProposal', () => {
  it('accepts a strictly balanced, evidenced, non-posting proposal', () => {
    const res = verifyA14JournalProposal(validProposal, pins);
    expect(res.valid).toBe(true);
    expect(res.blockers).toEqual([]);
    expect(res.computedDebits).toBe(25_000);
    expect(res.computedCredits).toBe(25_000);
    expect(res.citedSourceIds).toEqual(['ev-1111', 'ev-2222']);
  });

  it('recomputes approval blockers even if stored approval_blockers array is empty', () => {
    const missingEvidence: A14JournalProposalData = {
      ...validProposal,
      lines: [
        { ...validProposal.lines[0], evidence_source_ids: [] },
        validProposal.lines[1],
      ],
      lines_without_evidence: 1,
      approval_blockers: [],
    };
    const res = verifyA14JournalProposal(missingEvidence, pins);
    expect(res.valid).toBe(true);
    expect(res.blockers).toEqual(['JOURNAL_LINE_EVIDENCE_REQUIRED']);
  });

  it('flags zero net effect proposals as approval-blocked', () => {
    const canceling: A14JournalProposalData = {
      balanced: true,
      account_effects: [{ account_code: '1000', net_debit_cents: 0 }],
      total_debits_cents: 10_000,
      total_credits_cents: 10_000,
      lines: [
        { account_code: '1000', debit_cents: 10_000, credit_cents: 0, evidence_source_ids: ['ev-1111'] },
        { account_code: '1000', debit_cents: 0, credit_cents: 10_000, evidence_source_ids: ['ev-1111'] },
      ],
      lines_without_evidence: 0,
      no_net_change: true,
      account_catalog_verified: false,
      posting_authorized: false,
      posted_to_ledger: false,
    };
    expect(verifyA14JournalProposal(canceling, pins).blockers).toEqual(['JOURNAL_NO_NET_CHANGE']);
  });

  it('rejects tampered posting flags, mismatched account effects, unbalanced totals, and unauthorized evidence refs', () => {
    expect(verifyA14JournalProposal({ ...validProposal, posting_authorized: true }, pins).valid).toBe(false);
    expect(verifyA14JournalProposal({ ...validProposal, posted_to_ledger: true }, pins).valid).toBe(false);
    expect(verifyA14JournalProposal({ ...validProposal, account_catalog_verified: true }, pins).valid).toBe(false);
    expect(verifyA14JournalProposal({ ...validProposal, total_debits_cents: 24_999 }, pins).valid).toBe(false);
    expect(
      verifyA14JournalProposal({
        ...validProposal,
        account_effects: [
          { account_code: '6100', net_debit_cents: 20_000 },
          { account_code: '2100', net_debit_cents: -20_000 },
        ],
      }, pins).valid,
    ).toBe(false);
    expect(
      verifyA14JournalProposal({
        ...validProposal,
        lines: [
          { ...validProposal.lines[0], evidence_source_ids: ['ev-unlisted'] },
          validProposal.lines[1],
        ],
      }, pins).valid,
    ).toBe(false);
  });
});

describe('A14JournalProposalView', () => {
  it('renders balanced proposal, net account effects, evidence pins, audit trail, and non-posting notices', () => {
    const html = renderToStaticMarkup(
      <A14JournalProposalView
        data={validProposal}
        evidencePins={pins}
        clientScopeLabel="CLIENT-1001 / 2025"
        auditTrail={[{ at: '2027-01-01T00:00:00Z', actor: 'acct-1', action: 'SUBMITTED', note: 'Synthetic workpaper checked' }]}
      />,
    );
    expect(html).toContain('Adjusting Journal Entry Proposal (A14)');
    expect(html).toContain('CLIENT-1001 / 2025');
    expect(html).toContain('Not Posted to Ledger');
    expect(html).toContain('Account catalog is not independently verified');
    expect(html).toContain('$250.00');
    expect(html).toContain('+$250.00');
    expect(html).toContain('−$250.00');
    expect(html).toContain('ev-1111');
    expect(html).toContain('abcdef123456');
    expect(html).toContain('SUBMITTED');
  });

  it('displays approval blockers and fails closed on tampered data', () => {
    const blockedHtml = renderToStaticMarkup(
      <A14JournalProposalView
        data={{
          ...validProposal,
          lines: [
            { ...validProposal.lines[0], evidence_source_ids: [] },
            validProposal.lines[1],
          ],
          lines_without_evidence: 1,
        }}
        evidencePins={pins}
      />,
    );
    expect(blockedHtml).toContain('JOURNAL_LINE_EVIDENCE_REQUIRED');
    expect(blockedHtml).toContain('Evidence Missing');
    expect(blockedHtml).toContain('Approval blocked pending correction');

    const tamperedHtml = renderToStaticMarkup(
      <A14JournalProposalView data={{ ...validProposal, posting_authorized: true }} evidencePins={pins} />,
    );
    expect(tamperedHtml).toContain('Journal proposal integrity could not be verified');
    expect(tamperedHtml).toContain('role="alert"');
  });
});
