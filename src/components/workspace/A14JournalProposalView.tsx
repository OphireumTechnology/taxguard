import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';

/**
 * Exact additive contract emitted by A14 runA14JournalEntry (`structured_data`)
 * and validated by `a14JournalApprovalBlockers` on `origin/claude/master-development-57.0` (`57c47044`).
 */
export interface A14JournalLine {
  account_code: string;
  debit_cents: number;
  credit_cents: number;
  memo?: string;
  source_id?: string;
  document_version?: number;
  document_record_id?: string;
  source_hash?: string;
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
  total_debits_cents: number;
  total_credits_cents: number;
  lines: A14JournalLine[];
  unsupported_line_numbers: number[];
  account_effects: A14AccountEffect[];
  no_net_change: boolean;
  approval_blockers?: string[];
  account_catalog_verified: boolean;
  posting_allowed: boolean;
  posted_to_ledger: boolean;
}

export interface A14VerificationResult {
  valid: boolean;
  blockers: string[];
  computedDebits: number;
  computedCredits: number;
  missingLineNumbers: number[];
  computedNoNetChange: boolean;
  computedEffects: A14AccountEffect[];
}

const BLOCKER_LABELS: Record<string, string> = {
  JOURNAL_LINE_SUPPORT_REQUIRED: 'At least one line has no supporting document.',
  JOURNAL_NO_NET_CHANGE: 'The lines cancel each other out.',
  JOURNAL_INVALID_STORED_PROPOSAL: 'The stored draft could not be verified.',
};

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Independently recomputes A14 debit/credit balance, account effects, per-line
 * pin integrity (`source_id`, `document_record_id`, `document_version`, `source_hash`),
 * and non-posting invariants using BigInt arithmetic.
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
    missingLineNumbers: [],
    computedNoNetChange: false,
    computedEffects: [],
  });

  if (!data || typeof data !== 'object' || !Array.isArray(data.lines) || data.lines.length < 2) {
    return fail();
  }
  if (
    data.balanced !== true ||
    data.posting_allowed !== false ||
    data.posted_to_ledger !== false ||
    data.account_catalog_verified !== false ||
    !Array.isArray(data.unsupported_line_numbers)
  ) {
    return fail();
  }
  if (evidencePins !== undefined && !Array.isArray(evidencePins)) {
    return fail();
  }

  let totalDebits = 0n;
  let totalCredits = 0n;
  const missingLineNumbers: number[] = [];
  const netByAccount = new Map<string, bigint>();
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);

  for (const [index, line] of data.lines.entries()) {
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

    if (line.source_id === undefined) {
      if (
        line.document_version !== undefined ||
        line.document_record_id !== undefined ||
        line.source_hash !== undefined
      ) {
        return fail();
      }
      missingLineNumbers.push(index + 1);
    } else {
      if (
        typeof line.source_id !== 'string' ||
        !line.source_id.trim() ||
        !Number.isSafeInteger(line.document_version) ||
        (line.document_version as number) < 1
      ) {
        return fail();
      }
      if (
        evidencePins &&
        !evidencePins.some(
          pin =>
            pin?.source_id === line.source_id &&
            pin.document_record_id === line.document_record_id &&
            pin.document_version === line.document_version &&
            pin.source_hash === line.source_hash,
        )
      ) {
        return fail();
      }
    }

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
    data.no_net_change !== computedNoNetChange ||
    JSON.stringify(data.unsupported_line_numbers) !== JSON.stringify(missingLineNumbers) ||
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
  if (missingLineNumbers.length > 0) blockers.push('JOURNAL_LINE_SUPPORT_REQUIRED');
  if (computedNoNetChange) blockers.push('JOURNAL_NO_NET_CHANGE');

  return {
    valid: true,
    blockers,
    computedDebits,
    computedCredits,
    missingLineNumbers,
    computedNoNetChange,
    computedEffects,
  };
}

/**
 * Read-only presentation component for A14 journal-entry proposals aligned to
 * `origin/claude/master-development-57.0` (`57c47044`). Never grants posting authority,
 * never treats an unverified account catalog as authoritative, and fails closed on
 * tampered totals, account effects, evidence pins, or non-posting invariants.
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
      <section aria-label="Journal draft">
        <Alert tone="error" title="Journal details could not be verified">
          Stored lines, debit/credit totals, account effects, evidence pins, or non-posting invariants failed independent validation. Run A14 again before review.
        </Alert>
      </section>
    );
  }

  const approvalBlocked = verification.blockers.length > 0;
  const blockerSentence = verification.blockers
    .map(code => BLOCKER_LABELS[code] ?? code)
    .join(' ');
  const statusTone =
    reviewStatus === 'REJECTED' || approvalBlocked
      ? 'error'
      : reviewStatus === 'RETURNED_FOR_CORRECTION' || reviewStatus === 'ESCALATED'
        ? 'warning'
        : reviewStatus === 'APPROVED_NON_POSTING'
          ? 'info'
          : 'gold';

  return (
    <section aria-label="Journal draft" className="space-y-4 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-serif text-base font-bold text-[#F8FAFC]">
            Adjusting Journal Entry Proposal (A14)
          </h4>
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
        title={approvalBlocked ? 'Approval blocked pending correction' : 'Accountant review only. This draft cannot post to the ledger.'}
      >
        {approvalBlocked ? (
          <span>
            This draft cannot be approved yet: {blockerSentence} Return it for correction or reject it.
          </span>
        ) : (
          <span>
            Debits equal credits ({formatExactCents(verification.computedDebits)}) and all lines cite pinned supporting documents.{' '}
          </span>
        )}
        <span className="block mt-1">
          Account catalog is not independently verified. This draft cannot post to the ledger without separate authorized approval.
        </span>
      </Alert>

      <Card surface="elevated" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-sm font-bold text-[#F8FAFC]">Proposed Journal Lines</h5>
          <span className="text-xs text-[#CBD5E1] tabular-nums">
            Debits {formatExactCents(verification.computedDebits)} · Credits {formatExactCents(verification.computedCredits)}
          </span>
        </div>
        <ol className="space-y-2 list-decimal pl-5 text-sm text-[#F8FAFC]">
          {data.lines.map((line, idx) => (
            <li key={`${line.account_code}-${idx}`} className="space-y-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs tabular-nums">
                  {line.account_code} · {line.debit_cents ? 'Debit' : 'Credit'} {line.debit_cents || line.credit_cents} cents
                </span>
                <span className="tabular-nums text-xs font-semibold text-[#CBD5E1]">
                  {formatExactCents(line.debit_cents || line.credit_cents)}
                </span>
              </div>
              {line.memo && <p className="text-xs text-[#CBD5E1]">{line.memo}</p>}
              {line.source_id ? (
                <p className="text-xs font-mono text-[#94A3B8] tabular-nums">
                  Source {line.source_id} · Version {line.document_version}
                  {line.source_hash ? ` · sha ${line.source_hash.slice(0, 12)}` : ''}
                </p>
              ) : (
                <strong className="block text-xs text-amber-300">Supporting reference missing</strong>
              )}
            </li>
          ))}
        </ol>
      </Card>

      <Card surface="deep" className="space-y-2">
        <h5 className="text-sm font-bold text-[#F8FAFC]">Net Account Effects</h5>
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

      {auditTrail.length > 0 && (
        <Card surface="deep" className="space-y-2">
          <h5 className="text-sm font-bold text-[#F8FAFC]">Review Audit Trail</h5>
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
