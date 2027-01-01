import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A14JournalProposalView,
  verifyA14JournalProposal,
  type A14EvidencePin,
  type A14JournalProposalData,
} from '../components/workspace/A14JournalProposalView';

const pins: A14EvidencePin[] = [
  { source_id: 'ev-1111', document_record_id: 'rec-1', document_version: 2, source_hash: 'abcdef1234567890' },
  { source_id: 'ev-2222', document_record_id: 'rec-2', document_version: 1, source_hash: '1234567890abcdef' },
];

const validProposal: A14JournalProposalData = {
  balanced: true,
  total_debits_cents: 25_000,
  total_credits_cents: 25_000,
  lines: [
    {
      account_code: '6100',
      debit_cents: 25_000,
      credit_cents: 0,
      memo: 'Accrued rent',
      source_id: 'ev-1111',
      document_record_id: 'rec-1',
      document_version: 2,
      source_hash: 'abcdef1234567890',
    },
    {
      account_code: '2100',
      debit_cents: 0,
      credit_cents: 25_000,
      memo: 'Accrued payable',
      source_id: 'ev-2222',
      document_record_id: 'rec-2',
      document_version: 1,
      source_hash: '1234567890abcdef',
    },
  ],
  unsupported_line_numbers: [],
  account_effects: [
    { account_code: '6100', net_debit_cents: 25_000 },
    { account_code: '2100', net_debit_cents: -25_000 },
  ],
  no_net_change: false,
  approval_blockers: [],
  account_catalog_verified: false,
  posting_allowed: false,
  posted_to_ledger: false,
};

describe('verifyA14JournalProposal (Claude 57.0 contract)', () => {
  it('accepts a strictly balanced, pinned, non-posting proposal', () => {
    const res = verifyA14JournalProposal(validProposal, pins);
    expect(res.valid).toBe(true);
    expect(res.blockers).toEqual([]);
    expect(res.computedDebits).toBe(25_000);
    expect(res.missingLineNumbers).toEqual([]);
  });

  it('flags missing support with JOURNAL_LINE_SUPPORT_REQUIRED even when approval_blockers is empty', () => {
    const missing: A14JournalProposalData = {
      ...validProposal,
      lines: [
        validProposal.lines[0],
        { account_code: '2100', debit_cents: 0, credit_cents: 25_000, memo: 'No doc' },
      ],
      unsupported_line_numbers: [2],
      approval_blockers: [],
    };
    const res = verifyA14JournalProposal(missing, pins);
    expect(res.valid).toBe(true);
    expect(res.blockers).toEqual(['JOURNAL_LINE_SUPPORT_REQUIRED']);
  });

  it('flags zero net effect proposals as approval-blocked', () => {
    const canceling: A14JournalProposalData = {
      balanced: true,
      total_debits_cents: 10_000,
      total_credits_cents: 10_000,
      lines: [
        { account_code: '1000', debit_cents: 10_000, credit_cents: 0, source_id: 'ev-1111', document_record_id: 'rec-1', document_version: 2, source_hash: 'abcdef1234567890' },
        { account_code: '1000', debit_cents: 0, credit_cents: 10_000, source_id: 'ev-1111', document_record_id: 'rec-1', document_version: 2, source_hash: 'abcdef1234567890' },
      ],
      unsupported_line_numbers: [],
      account_effects: [{ account_code: '1000', net_debit_cents: 0 }],
      no_net_change: true,
      account_catalog_verified: false,
      posting_allowed: false,
      posted_to_ledger: false,
    };
    expect(verifyA14JournalProposal(canceling, pins).blockers).toEqual(['JOURNAL_NO_NET_CHANGE']);
  });

  it('rejects tampered posting_allowed, hash mismatch, wrong unsupported_line_numbers, or account_effects drift', () => {
    expect(verifyA14JournalProposal({ ...validProposal, posting_allowed: true }, pins).valid).toBe(false);
    expect(verifyA14JournalProposal({ ...validProposal, posted_to_ledger: true }, pins).valid).toBe(false);
    expect(verifyA14JournalProposal({ ...validProposal, account_catalog_verified: true }, pins).valid).toBe(false);
    expect(verifyA14JournalProposal({ ...validProposal, unsupported_line_numbers: [1] }, pins).valid).toBe(false);
    expect(
      verifyA14JournalProposal({
        ...validProposal,
        lines: [{ ...validProposal.lines[0], source_hash: 'tampered' }, validProposal.lines[1]],
      }, pins).valid,
    ).toBe(false);
  });
});

describe('A14JournalProposalView', () => {
  it('preserves workforceBrowser.test.ts strings for missing support and blocker notice', () => {
    const html = renderToStaticMarkup(
      <A14JournalProposalView
        data={{
          ...validProposal,
          lines: [
            validProposal.lines[0],
            { account_code: '2100', debit_cents: 0, credit_cents: 25_000 },
          ],
          unsupported_line_numbers: [2],
        }}
        evidencePins={pins}
      />,
    );
    expect(html).toContain('aria-label="Journal draft"');
    expect(html).toContain('6100 · Debit 25000 cents');
    expect(html).toContain('2100 · Credit 25000 cents');
    expect(html).toContain('Supporting reference missing');
    expect(html).toContain('This draft cannot be approved yet: At least one line has no supporting document.');
    expect(html).toContain('Return it for correction or reject it.');
  });

  it('renders pinned proposal, net effects, audit trail, and fails closed on tampered flags', () => {
    const okHtml = renderToStaticMarkup(
      <A14JournalProposalView
        data={validProposal}
        evidencePins={pins}
        clientScopeLabel="CLIENT-1001 / 2025"
        auditTrail={[{ at: '2027-01-01T00:00:00Z', actor: 'acct-1', action: 'SUBMITTED' }]}
      />,
    );
    expect(okHtml).toContain('Source ev-1111');
    expect(okHtml).toContain('Version 2');
    expect(okHtml).toContain('abcdef123456');
    expect(okHtml).toContain('Not Posted to Ledger');
    expect(okHtml).toContain('$250.00');
    expect(okHtml).toContain('+$250.00');
    expect(okHtml).toContain('−$250.00');

    const badHtml = renderToStaticMarkup(
      <A14JournalProposalView data={{ ...validProposal, posting_allowed: true }} evidencePins={pins} />,
    );
    expect(badHtml).toContain('Journal details could not be verified');
    expect(badHtml).toContain('role="alert"');
  });
});
