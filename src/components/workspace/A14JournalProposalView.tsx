import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';

/**
 * Exact additive contract emitted by A14 runA14JournalEntry (`structured_data`)
 * and validated by `a14JournalApprovalBlockers` on
 * `origin/review/a14-journal-review-evidence-20270101` (`7623d619`).
 */
export interface A14JournalLine {
  account_code: string;
  debit_cents: number;
  credit_cents: number;
  memo?: string;
  evidence_source_ids: string[];
}

export interface A14AccountEffect {
  account_code: string;
  net_debit_cents: number;
}

export interface A14EvidencePin {
  source_id: string;
  document_record_id?: string;
  document_version?: number;
  source_hash?: string;
}

export interface A14AuditEntry {
  at: string;
  actor: string;
  action: string;
  note?: string;
}

export type A14ReviewStatus =
  | 'REVIEW_REQUIRED'
  | 'ADVISORY'
  | 'RETURNED_FOR_CORRECTION'
  | 'REJECTED'
  | 'ESCALATED'
  | 'APPROVED_NON_POSTING';

export interface A14JournalProposalData {
  balanced: boolean;
  account_effects: A14AccountEffect[];
  total_debits_cents: number;
  total_credits_cents: number;
  lines: A14JournalLine[];
  lines_without_evidence: number;
  no_net_change?: boolean;
  approval_blockers?: string[];
  account_catalog_verified?: boolean;
  posting_authorized: boolean;
  posted_to_ledger: boolean;
}

export interface A14VerificationResult {
  valid: boolean;
  blockers: string[];
  computedDebits: number;
  computedCredits: number;
  computedUnsupportedLines: number;
  computedNoNetChange: boolean;
  computedEffects: A14AccountEffect[];
  citedSourceIds: string[];
}

const BLOCKER_LABELS: Record<string, string> = {
  JOURNAL_LINE_EVIDENCE_REQUIRED: 'One or more journal lines lack authorized supporting evidence references.',
  JOURNAL_NO_NET_CHANGE: 'All account effects cancel to zero net change.',
  JOURNAL_INVALID_STORED_PROPOSAL: 'Stored proposal failed independent integrity verification; do not approve.',
};

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Independently recomputes A14 debit/credit balance, account effects, evidence pin
 * authorization, and non-posting invariants using BigInt arithmetic.
 * Never trusts caller-supplied or previously stored flags alone.
 */
export function verifyA14JournalProposal(
  data: A14JournalProposalData | null | undefined,
  evidencePins?: readonly A14EvidencePin[],
): A14VerificationResult {
  const fail = (): A14VerificationResult => ({
    valid: false,
    blockers: ['JOURNAL_INVALID_STORED_PROPOSAL'],
    computedDebits: 0,
    computedCredits: 0,
    computedUnsupportedLines: 0,
    computedNoNetChange: false,
    computedEffects: [],
    citedSourceIds: [],
  });

  if (!data || typeof data !== 'object' || !Array.isArray(data.lines) || data.lines.length < 2) {
    return fail();
  }
  if (
    data.balanced !== true ||
    data.posting_authorized !== false ||
    data.posted_to_ledger !== false ||
    (data.account_catalog_verified !== undefined && data.account_catalog_verified !== false)
  ) {
    return fail();
  }

  let authorizedIds: Set<string> | null = null;
  if (evidencePins !== undefined) {
    if (!Array.isArray(evidencePins) || evidencePins.some(p => !p || typeof p.source_id !== 'string' || !p.source_id.trim())) {
      return fail();
    }
    authorizedIds = new Set(evidencePins.map(p => p.source_id));
  }

  let totalDebits = 0n;
  let totalCredits = 0n;
  let unsupportedLines = 0;
  const cited = new Set<string>();
  const netByAccount = new Map<string, bigint>();
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);

  for (const line of data.lines) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) return fail();
    const accountCode = typeof line.account_code === 'string' ? line.account_code.trim() : '';
    if (!accountCode || !isNonNegativeSafeInt(line.debit_cents) || !isNonNegativeSafeInt(line.credit_cents)) {
      return fail();
    }
    const debit = BigInt(line.debit_cents);
    const credit = BigInt(line.credit_cents);
    if ((debit === 0n && credit === 0n) || (debit > 0n && credit > 0n)) {
      return fail();
    }
    totalDebits += debit;
    totalCredits += credit;
    if (totalDebits > maxSafe || totalCredits > maxSafe) {
      return fail();
    }
    const refs = line.evidence_source_ids === undefined ? [] : line.evidence_source_ids;
    if (!Array.isArray(refs) || refs.some(id => typeof id !== 'string' || !id.trim())) {
      return fail();
    }
    if (authorizedIds && refs.some(id => !authorizedIds!.has(id))) {
      return fail();
    }
    for (const ref of refs) cited.add(ref);
    if (refs.length === 0) unsupportedLines++;
    netByAccount.set(accountCode, (netByAccount.get(accountCode) ?? 0n) + (debit - credit));
  }

  if (totalDebits !== totalCredits) {
    return fail();
  }

  const computedEffects: A14AccountEffect[] = [];
  for (const [account_code, netBig] of netByAccount.entries()) {
    if (netBig > maxSafe || netBig < -maxSafe) return fail();
    computedEffects.push({ account_code, net_debit_cents: Number(netBig) });
  }

  const computedDebits = Number(totalDebits);
  const computedCredits = Number(totalCredits);
  const computedNoNetChange = computedEffects.every(a => a.net_debit_cents === 0);

  if (
    data.total_debits_cents !== computedDebits ||
    data.total_credits_cents !== computedCredits ||
    data.lines_without_evidence !== unsupportedLines ||
    (data.no_net_change !== undefined && data.no_net_change !== computedNoNetChange) ||
    !Array.isArray(data.account_effects) ||
    data.account_effects.length !== computedEffects.length ||
    computedEffects.some((expected, i) => {
      const actual = data.account_effects[i];
      return !actual || actual.account_code !== expected.account_code || actual.net_debit_cents !== expected.net_debit_cents;
    })
  ) {
    return fail();
  }

  const blockers: string[] = [];
  if (unsupportedLines > 0) blockers.push('JOURNAL_LINE_EVIDENCE_REQUIRED');
  if (computedNoNetChange) blockers.push('JOURNAL_NO_NET_CHANGE');

  return {
    valid: true,
    blockers,
    computedDebits,
    computedCredits,
    computedUnsupportedLines: unsupportedLines,
    computedNoNetChange,
    computedEffects,
    citedSourceIds: [...cited],
  };
}

/**
 * Read-only presentation component for A14 journal-entry proposals (`origin/review/a14-journal-review-evidence-20270101`).
 * Never grants posting authority, never treats an unverified account catalog as authoritative, and fails closed
 * whenever stored totals, account effects, evidence pins, or non-posting invariants fail verification.
 */
export function A14JournalProposalView({
  data,
  evidencePins,
  reviewStatus = 'REVIEW_REQUIRED',
  auditTrail = [],
  clientScopeLabel,
}: {
  data: A14JournalProposalData | null | undefined;
  evidencePins?: readonly A14EvidencePin[];
  reviewStatus?: A14ReviewStatus;
  auditTrail?: readonly A14AuditEntry[];
  clientScopeLabel?: string;
}) {
  const verification = verifyA14JournalProposal(data, evidencePins);

  if (!verification.valid || !data) {
    return (
      <section aria-label="A14 journal entry proposal">
        <Alert tone="error" title="Journal proposal integrity could not be verified">
          Stored lines, debit/credit totals, account effects, evidence references, or non-posting invariants failed independent validation. Approval is blocked; regenerate the proposal before review.
        </Alert>
      </section>
    );
  }

  const approvalBlocked = verification.blockers.length > 0;
  const statusTone =
    reviewStatus === 'REJECTED' || approvalBlocked
      ? 'error'
      : reviewStatus === 'RETURNED_FOR_CORRECTION' || reviewStatus === 'ESCALATED'
        ? 'warning'
        : reviewStatus === 'APPROVED_NON_POSTING'
          ? 'info'
          : 'gold';

  return (
    <section aria-labelledby="a14-journal-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="a14-journal-heading" className="font-serif text-lg font-bold text-[#F8FAFC]">
            Adjusting Journal Entry Proposal (A14)
          </h3>
          {clientScopeLabel && (
            <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">Scope: {clientScopeLabel}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone}>{reviewStatus.replaceAll('_', ' ')}</Badge>
          <Badge tone="neutral">Not Posted to Ledger</Badge>
        </div>
      </div>

      <Alert
        tone={approvalBlocked ? 'error' : 'warning'}
        title={approvalBlocked ? 'Approval blocked pending correction' : 'Advisory only — posting is not authorized'}
      >
        {approvalBlocked ? (
          <ul className="list-disc pl-4 space-y-1">
            {verification.blockers.map(code => (
              <li key={code}>
                <strong>{code}</strong>: {BLOCKER_LABELS[code] ?? 'Independent human review required.'}
              </li>
            ))}
          </ul>
        ) : (
          <span>
            Debits equal credits ({formatExactCents(verification.computedDebits)}) and all lines cite authorized evidence.{' '}
          </span>
        )}
        <span className="block mt-1">
          Account catalog is not independently verified. An AI proposal cannot become a posted accounting entry without separate authorized ledger approval.
        </span>
      </Alert>

      <Card surface="elevated" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-[#F8FAFC]">Proposed Journal Lines</h4>
          <span className="text-xs text-[#CBD5E1] tabular-nums">
            Debits {formatExactCents(verification.computedDebits)} · Credits {formatExactCents(verification.computedCredits)}
          </span>
        </div>
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">A14 proposed journal entry lines with debits, credits, and evidence references</caption>
            <thead className="bg-[#102D4F] text-xs uppercase tracking-wider text-[#A9B7C8]">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">Account</th>
                <th scope="col" className="px-3 py-2 text-left">Memo</th>
                <th scope="col" className="px-3 py-2 text-right">Debit</th>
                <th scope="col" className="px-3 py-2 text-right">Credit</th>
                <th scope="col" className="px-3 py-2 text-left">Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(148,163,184,0.16)] text-[#F8FAFC]">
              {data.lines.map((line, idx) => {
                const refs = line.evidence_source_ids ?? [];
                return (
                  <tr key={`${line.account_code}-${idx}`}>
                    <td className="px-3 py-2 font-mono text-xs">{line.account_code}</td>
                    <td className="px-3 py-2 text-[#CBD5E1]">{line.memo || '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {line.debit_cents > 0 ? formatExactCents(line.debit_cents) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {line.credit_cents > 0 ? formatExactCents(line.credit_cents) : '—'}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {refs.length > 0 ? (
                        <span className="font-mono text-[#CBD5E1]">{refs.join(', ')}</span>
                      ) : (
                        <Badge tone="error">Evidence Missing</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card surface="deep" className="space-y-2">
        <h4 className="text-sm font-bold text-[#F8FAFC]">Net Account Effects</h4>
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Net debit or credit effect per account</caption>
            <thead className="text-xs uppercase tracking-wider text-[#A9B7C8]">
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left">Account Code</th>
                <th scope="col" className="py-1.5 text-right">Net Debit Effect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(148,163,184,0.14)] text-[#CBD5E1]">
              {verification.computedEffects.map(eff => (
                <tr key={eff.account_code}>
                  <td className="py-1.5 pr-3 font-mono text-xs text-[#F8FAFC]">{eff.account_code}</td>
                  <td className="py-1.5 text-right tabular-nums whitespace-nowrap">
                    {formatExactCents(eff.net_debit_cents, { signed: true })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {evidencePins && evidencePins.length > 0 && (
        <Card surface="deep" className="space-y-2">
          <h4 className="text-sm font-bold text-[#F8FAFC]">Supporting Evidence Pins</h4>
          <ul className="space-y-1 text-xs text-[#CBD5E1]">
            {evidencePins.map(pin => (
              <li key={pin.source_id} className="font-mono tabular-nums break-all">
                {pin.source_id}
                {pin.document_version !== undefined ? ` · v${pin.document_version}` : ''}
                {pin.source_hash ? ` · sha ${pin.source_hash.slice(0, 12)}` : ''}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {auditTrail.length > 0 && (
        <Card surface="deep" className="space-y-2">
          <h4 className="text-sm font-bold text-[#F8FAFC]">Review Audit Trail</h4>
          <ol className="space-y-1.5 text-xs text-[#CBD5E1]">
            {auditTrail.map((entry, idx) => (
              <li key={`${entry.at}-${idx}`} className="tabular-nums">
                <time dateTime={entry.at}>{entry.at}</time> · <strong>{entry.action}</strong> by {entry.actor}
                {entry.note ? ` — ${entry.note}` : ''}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </section>
  );
}
