import type { Json } from '../../../../ai/types';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch2Accounting.ts';

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

/** A12: Bookkeeping Agent — suggests chart-of-accounts classifications; never posts to ledger. */
export function runA12Bookkeeping(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (payload.transactions !== undefined && !Array.isArray(payload.transactions)) {
    throw new WorkforceError('BOOKKEEPING_INVALID_BATCH', 400);
  }
  const txns = Array.isArray(payload.transactions) ? payload.transactions : [];
  if (txns.length === 0) {
    return {
      status: 'EVIDENCE_REQUIRED',
      summary: 'No transaction lines provided for classification.',
      findings: [
        {
          code: 'NO_TRANSACTIONS_SUPPLIED',
          severity: 'INFO',
          summary: 'Provide transaction descriptors and integer-cent amounts for classification proposals.',
          evidence_source_ids: ctx.evidence.map(e => e.source_id),
          recommended_human_action: 'Select uncategorized ledger lines before running bookkeeping classification.',
        },
      ],
      structured_data: { proposals: [], already_assigned_count: 0, suspense_count: 0, ledger_posted: false },
    };
  }

  const classifyAccount = (desc: string, amountCents: number): {
    account_code: string; account_name: string; category: string; classification_reason: string;
  } => {
    const words = new Set(desc.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? []);
    const has = (...terms: string[]) => terms.some(term => words.has(term));
    const suspense = (classification_reason: string) => ({
      account_code: '6999', account_name: 'Uncategorized — Accountant Review Required',
      category: 'SUSPENSE', classification_reason,
    });
    // A signed imported cash movement is not proof of income or expense. Do not
    // guess when a descriptor indicates financing, transfers or a possible reversal.
    if (amountCents === 0) return suspense('ZERO_AMOUNT');
    if (has('TRANSFER', 'TRANSFERS', 'REFUND', 'REFUNDS', 'REVERSAL', 'REVERSALS',
      'REVERSED', 'CHARGEBACK', 'CHARGEBACKS', 'LOAN', 'LOANS', 'REIMBURSEMENT',
      'REIMBURSEMENTS', 'CONTRIBUTION', 'CONTRIBUTIONS', 'DRAW', 'DRAWS',
      'DEPOSIT', 'DEPOSITS')) return suspense('MOVEMENT_REQUIRES_REVIEW');

    const expenseCandidates = [];
    if (has('PAYROLL', 'ADP', 'GUSTO'))
      expenseCandidates.push({ account_code: '6100', account_name: 'Payroll & Wages Expense', category: 'EXPENSE' });
    if (has('RENT', 'RENTAL', 'LEASE'))
      expenseCandidates.push({ account_code: '6200', account_name: 'Rent Expense', category: 'EXPENSE' });
    if (has('MEAL', 'MEALS', 'RESTAURANT', 'CAFE'))
      expenseCandidates.push({ account_code: '6410', account_name: 'Business Meals (50% Limit Review)', category: 'EXPENSE' });
    if (has('SOFTWARE', 'SAAS', 'CLOUD'))
      expenseCandidates.push({ account_code: '6300', account_name: 'Software & Subscriptions', category: 'EXPENSE' });
    if (expenseCandidates.length > 1) return suspense('AMBIGUOUS_DESCRIPTOR');
    if (amountCents > 0) {
      if (expenseCandidates.length) return suspense('DIRECTION_CONFLICT');
      // Client and deposit labels alone do not establish earned revenue.
      if (has('INVOICE', 'REVENUE') || (has('CLIENT') && has('PAYMENT'))) {
        return { account_code: '4000', account_name: 'Service Revenue', category: 'INCOME',
          classification_reason: 'INFLOW_REVENUE_DESCRIPTOR' };
      }
    } else if (expenseCandidates.length === 1) {
      if (has('REVENUE')) return suspense('AMBIGUOUS_DESCRIPTOR');
      return { ...expenseCandidates[0]!, classification_reason: 'OUTFLOW_EXPENSE_DESCRIPTOR' };
    } else if (has('REVENUE', 'INVOICE') || (has('CLIENT') && has('PAYMENT'))) {
      return suspense('DIRECTION_CONFLICT');
    }
    return suspense('UNSUPPORTED_DESCRIPTOR');
  };

  const proposals: Json[] = [];
  let suspenseCount = 0;

  const seen = new Set<string>();
  const authorizedSourceIds = new Set(ctx.evidence.map(e => e.source_id));
  for (const t of txns) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      throw new WorkforceError('BOOKKEEPING_INVALID_ROW', 400);
    }
    const rec = t as Record<string, unknown>;
    const id = typeof rec.transaction_id === 'string' ? rec.transaction_id.trim() : '';
    const desc = typeof rec.description === 'string' ? rec.description.trim() : '';
    const amountCents = rec.amount_cents;
    if (!id || !desc || !isInt(amountCents)) {
      throw new WorkforceError('BOOKKEEPING_INVALID_ROW', 400);
    }
    if (seen.has(id)) throw new WorkforceError('BOOKKEEPING_DUPLICATE_TRANSACTION', 400);
    seen.add(id);
    // Validate the entire import before excluding already assigned rows.
    const code = rec.account_code;
    if (code != null && typeof code !== 'string') {
      throw new WorkforceError('BOOKKEEPING_INVALID_ROW', 400);
    }
    // Optional row attribution can only refer to evidence already selected and
    // verified by the dispatcher for this case. Check even preassigned rows.
    const refs = rec.evidence_source_ids === undefined ? [] : rec.evidence_source_ids;
    if (!Array.isArray(refs) || Array.from(refs).some(ref =>
      typeof ref !== 'string' || !authorizedSourceIds.has(ref))) {
      throw new WorkforceError('BOOKKEEPING_INVALID_EVIDENCE', 400);
    }
    const evidenceSourceIds = [...new Set<string>(refs)];
    if (typeof code === 'string' && code.trim() && code.trim() !== '6999') continue;
    const suggestion = classifyAccount(desc, amountCents);
    if (suggestion.category === 'SUSPENSE') suspenseCount++;
    proposals.push({
      transaction_id: id,
      amount_cents: amountCents,
      ...suggestion,
      evidence_source_ids: evidenceSourceIds,
      rationale: suggestion.category === 'SUSPENSE'
        ? suggestion.classification_reason === 'AMBIGUOUS_DESCRIPTOR' ? 'Multiple accounts or conflicting descriptors matched. Accountant classification required.'
          : suggestion.classification_reason === 'DIRECTION_CONFLICT' ? 'Signed amount conflicts with the descriptor; verify a refund, reversal or correction. Accountant classification required.'
          : suggestion.classification_reason === 'MOVEMENT_REQUIRES_REVIEW' ? 'Transfer, deposit, financing or reversal descriptor needs source review. Accountant classification required.'
          : suggestion.classification_reason === 'ZERO_AMOUNT' ? 'Zero amount requires accountant review; no income or expense suggested.'
          : 'No supported descriptor matched. Accountant classification required.'
        : suggestion.category === 'INCOME'
          ? 'Positive amount with a revenue-related descriptor. Confirm source before posting.'
          : 'Negative amount matched ' + suggestion.account_name + '. Confirm business purpose before posting.',
      ledger_posted: false,
    });
  }

  const assigned = txns.length - proposals.length;
  if (!proposals.length) {
    return {
      status: 'ADVISORY',
      summary: 'All supplied transactions already have account assignments.',
      findings: [{
        code: 'BOOKKEEPING_ALREADY_ASSIGNED', severity: 'INFO',
        summary: `Preserved ${assigned} existing account assignment(s).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Select uncategorized transactions to request proposals.',
      }],
      structured_data: { proposals, already_assigned_count: assigned, suspense_count: 0, ledger_posted: false },
    };
  }
  return {
    status: suspenseCount > 0 ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: `Generated ${proposals.length} classification proposal(s) (${suspenseCount} routed to suspense for accountant judgment). No ledger entries posted.`,
    findings: [
      {
        code: suspenseCount > 0 ? 'SUSPENSE_TRANSACTIONS_REQUIRE_ACCOUNTANT' : 'BOOKKEEPING_CLASSIFICATIONS_PROPOSED',
        severity: suspenseCount > 0 ? 'WARNING' : 'INFO',
        summary: `Proposed ${proposals.length} classifications; ${suspenseCount} require direct accountant categorization.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Accountant must review and post approved classifications via authoritative ledger service.',
      },
    ],
    structured_data: { proposals, already_assigned_count: assigned, suspense_count: suspenseCount, ledger_posted: false },
  };
}

/** A13: Reconciliation Agent — computes exact integer-cent variances and unmatched bank vs. ledger lines. */
export function runA13Reconciliation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const bankEnding = payload.bank_ending_balance_cents;
  const ledgerEnding = payload.ledger_ending_balance_cents;
  if (!isInt(bankEnding) || !isInt(ledgerEnding)) {
    throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
  }
  const { deposits_in_transit_cents: depositsInTransit = 0, outstanding_checks_cents: outstandingChecks = 0 } = payload;
  if (!isInt(depositsInTransit) || !isInt(outstandingChecks) || depositsInTransit < 0 || outstandingChecks < 0) {
    throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
  }
  const subtotal = bankEnding + depositsInTransit;
  const adjustedBank = subtotal - outstandingChecks;
  const varianceCents = adjustedBank - ledgerEnding;
  if (![subtotal, adjustedBank, varianceCents].every(Number.isSafeInteger)) {
    throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
  }

  type Line = { id: string; cents: number };
  function indexRows(rows: unknown) {
    if (!Array.isArray(rows)) throw new WorkforceError('RECONCILIATION_INVALID_ROWS', 400);
    const index = new Map<string, Line[]>();
    const ids = new Set<string>();
    for (const row of rows) {
      const id = typeof row?.transaction_id === 'string' ? row.transaction_id.trim() : '';
      const key = typeof row?.match_key === 'string' ? row.match_key.trim() : '';
      if (!id || !key || ids.has(id) || !isInt(row.amount_cents)) {
        throw new WorkforceError('RECONCILIATION_INVALID_ROW', 400);
      }
      ids.add(id);
      const group = index.get(key) ?? [];
      group.push({ id, cents: row.amount_cents });
      index.set(key, group);
    }
    return index;
  }

  // Sum signed rows exactly even when large entries cancel within a group.
  function groupTotal(lines: Line[]) {
    const total = Number(lines.reduce((sum, line) => sum + BigInt(line.cents), 0n));
    if (!Number.isSafeInteger(total)) throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
    return total;
  }

  // Repeated references still need review. Suggest only unambiguous signed amounts.
  function uniqueAmounts(lines: Line[]) {
    const amounts = new Map<number, string | null>();
    for (const { cents, id } of lines) amounts.set(cents, amounts.has(cents) ? null : id);
    return amounts;
  }

  const rowsProvided = payload.bank_rows !== undefined || payload.ledger_rows !== undefined;
  const bank = indexRows(rowsProvided ? payload.bank_rows : []);
  const ledger = indexRows(rowsProvided ? payload.ledger_rows : []);
  // A matching closing balance alone cannot establish completeness of the supplied rows.
  // Roll forward each side independently, before applying bank reconciliation adjustments.
  // Keep the feature opt-in for existing balance-only and row-matching callers.
  const bankOpening = payload.bank_opening_balance_cents;
  const ledgerOpening = payload.ledger_opening_balance_cents;
  function rollForward(opening: number, ending: number, index: Map<string, Line[]>) {
    let movement = 0n;
    for (const group of index.values()) {
      for (const line of group) movement += BigInt(line.cents);
    }
    const expected = BigInt(opening) + movement;
    const difference = BigInt(ending) - expected;
    const [movementCents, expectedCents, differenceCents] = [movement, expected, difference].map(Number);
    if (![movementCents, expectedCents, differenceCents].every(Number.isSafeInteger)) {
      throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
    }
    return {
      opening_balance_cents: opening,
      movement_cents: movementCents,
      expected_ending_balance_cents: expectedCents,
      reported_ending_balance_cents: ending,
      difference_cents: differenceCents,
    };
  }
  let periodRollforward: { bank: ReturnType<typeof rollForward>; ledger: ReturnType<typeof rollForward> } | undefined;
  if (bankOpening !== undefined || ledgerOpening !== undefined) {
    if (!isInt(bankOpening) || !isInt(ledgerOpening)) {
      throw new WorkforceError('RECONCILIATION_INVALID_OPENING_BALANCES', 400);
    }
    if (!rowsProvided) throw new WorkforceError('RECONCILIATION_INVALID_ROWS', 400);
    periodRollforward = {
      bank: rollForward(bankOpening, bankEnding, bank),
      ledger: rollForward(ledgerOpening, ledgerEnding, ledger),
    };
  }
  const rollforwardFindings: WorkforceDomainHandlerResult['findings'][number][] = [];
  if (periodRollforward) {
    for (const side of ['bank', 'ledger'] as const) {
      const comparison = periodRollforward[side];
      if (comparison.difference_cents !== 0) {
        rollforwardFindings.push({
          code: side === 'bank' ? 'RECONCILIATION_BANK_ROLLFORWARD_MISMATCH' : 'RECONCILIATION_LEDGER_ROLLFORWARD_MISMATCH',
          severity: 'HIGH',
          summary: `The ${side} opening balance plus supplied signed movements differs from the reported ending balance by ${comparison.difference_cents} cents (reported minus expected).`,
          evidence_source_ids: ctx.evidence.map(e => e.source_id),
          recommended_human_action: 'Verify opening balance, period cutoff and completeness of transaction rows against the authoritative statement or ledger before closing.',
        });
      }
    }
  }

  const candidates: Json[] = [];
  const exceptions: Json[] = [];
  for (const key of new Set([...bank.keys(), ...ledger.keys()])) {
    const left = bank.get(key) ?? [];
    const right = ledger.get(key) ?? [];
    if (left.length === 1 && right.length === 1 && left[0].cents === right[0].cents) {
      candidates.push({ bank_id: left[0].id, ledger_id: right[0].id, amount_cents: left[0].cents });
    } else {
      const bankTotal = groupTotal(left);
      const ledgerTotal = groupTotal(right);
      const difference = bankTotal - ledgerTotal;
      if (!Number.isSafeInteger(difference)) throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
      const suggestedPairs: Json[] = [];
      if (left.length && right.length && (left.length > 1 || right.length > 1)) {
        const ledgerByAmount = uniqueAmounts(right);
        for (const [amount, bankId] of uniqueAmounts(left)) {
          const ledgerId = ledgerByAmount.get(amount);
          if (bankId && ledgerId) {
            suggestedPairs.push({ bank_id: bankId, ledger_id: ledgerId, amount_cents: amount });
          }
        }
      }
      exceptions.push({
        suggested_pairs: suggestedPairs,
        bank_total_cents: bankTotal,
        ledger_total_cents: ledgerTotal,
        bank_minus_ledger_cents: difference,
        bank_ids: left.map(line => line.id),
        ledger_ids: right.map(line => line.id),
        reason: !left.length || !right.length ? 'UNMATCHED' :
          left.length > 1 || right.length > 1 ? 'AMBIGUOUS' : 'AMOUNT_MISMATCH',
      });
    }
  }

  return {
    status: varianceCents !== 0 || exceptions.length > 0 || rollforwardFindings.length > 0 ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: rollforwardFindings.length ? `Accountant review required for ${rollforwardFindings.length} period roll-forward discrepancies and ${exceptions.length} unresolved match groups. Balance variance: ${varianceCents} cents.` :
      exceptions.length ? `Accountant review required for ${exceptions.length} match groups. Balance variance: ${varianceCents} cents.` :
      varianceCents === 0
        ? `Reconciliation balanced to the cent (adjusted balance ${adjustedBank} cents). Accountant sign-off required.`
        : `Reconciliation out of balance by ${varianceCents} cents (adjusted bank ${adjustedBank} vs. ledger ${ledgerEnding}).`,
    findings: [
      {
        code: exceptions.length ? 'RECONCILIATION_ROW_EXCEPTIONS' : varianceCents !== 0 ? 'RECONCILIATION_VARIANCE_DETECTED' :
          rollforwardFindings.length ? 'RECONCILIATION_PERIOD_ROLLFORWARD_MISMATCH' : 'RECONCILIATION_BALANCED_ADVISORY',
        severity: varianceCents !== 0 || exceptions.length || rollforwardFindings.length ? 'HIGH' : 'INFO',
        summary: rollforwardFindings.length ? `Investigate ${rollforwardFindings.length} period roll-forward discrepancies, ${exceptions.length} unresolved groups and ${varianceCents} cents variance before closing.` :
          exceptions.length ? `Investigate ${exceptions.length} unresolved groups and ${varianceCents} cents variance before closing.` :
          varianceCents !== 0
            ? `Unreconciled variance of ${varianceCents} cents requires accountant investigation.`
            : 'Adjusted bank balance equals ledger balance with zero cent variance.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Accountant must investigate variance or formally close the reconciliation period.',
      },
      ...rollforwardFindings,
    ],
    structured_data: {
      bank_ending_balance_cents: bankEnding,
      ledger_ending_balance_cents: ledgerEnding,
      deposits_in_transit_cents: depositsInTransit,
      outstanding_checks_cents: outstandingChecks,
      adjusted_bank_cents: adjustedBank,
      variance_cents: varianceCents,
      rows_provided: rowsProvided,
      candidate_matches: candidates,
      row_exceptions: exceptions,
      ...(periodRollforward ? { period_rollforward: periodRollforward } : {}),
      period_closed: false,
    },
  };
}

/** A14: Journal Entry Agent — proposes strictly balanced debit=credit entries in integer cents; never posts. */
function assessJournalLines(lines: unknown, evidenceIds: ReadonlySet<string>) {
  const rawLines = Array.isArray(lines) ? lines : [];
  if (rawLines.length < 2) {
    throw new WorkforceError('JOURNAL_ENTRY_MINIMUM_TWO_LINES_REQUIRED', 400);
  }

  let totalDebits = 0;
  let totalCredits = 0;
  const normalizedLines: Json[] = [];
  const cited = new Set<string>();
  const netByAccount = new Map<string, number>();
  let unsupportedLines = 0;

  for (const line of rawLines) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) throw new WorkforceError('JOURNAL_ENTRY_INVALID_LINE', 400);
    const l = line as Record<string, unknown>;
    const accountCode = typeof l.account_code === 'string' && l.account_code.trim() ? l.account_code.trim() : null;
    const debit = isInt(l.debit_cents) && l.debit_cents >= 0 ? l.debit_cents : null;
    const credit = isInt(l.credit_cents) && l.credit_cents >= 0 ? l.credit_cents : null;
    if (!accountCode || debit === null || credit === null || (debit === 0 && credit === 0) || (debit > 0 && credit > 0)) {
      throw new WorkforceError('JOURNAL_ENTRY_INVALID_LINE', 400);
    }
    totalDebits += debit;
    totalCredits += credit;
    if (!isInt(totalDebits) || !isInt(totalCredits)) {
      throw new WorkforceError('JOURNAL_ENTRY_TOTAL_OVERFLOW', 400);
    }
    const refs = l.evidence_source_ids === undefined ? [] : l.evidence_source_ids;
    if (!Array.isArray(refs) || Array.from(refs).some(id => typeof id !== 'string' || !evidenceIds.has(id))) {
      throw new WorkforceError('JOURNAL_ENTRY_INVALID_EVIDENCE', 400);
    }
    for (const ref of refs) cited.add(ref);
    netByAccount.set(accountCode, (netByAccount.get(accountCode) ?? 0) + (debit - credit));
    if (!refs.length) unsupportedLines++;
    normalizedLines.push({ evidence_source_ids: [...new Set<string>(refs)], account_code: accountCode, debit_cents: debit, credit_cents: credit, memo: typeof l.memo === 'string' ? l.memo.slice(0, 200) : '' });
  }

  if (totalDebits !== totalCredits) {
    throw new WorkforceError('JOURNAL_ENTRY_UNBALANCED', 400, {
      total_debits_cents: totalDebits,
      total_credits_cents: totalCredits,
      out_of_balance_cents: totalDebits - totalCredits,
    });
  }

  const accountEffects = Array.from(netByAccount, ([account_code, net_debit_cents]) =>
    ({ account_code, net_debit_cents }));
  const noEffect = accountEffects.every(account => account.net_debit_cents === 0);
  const approvalBlockers: string[] = [];
  if (unsupportedLines) approvalBlockers.push('JOURNAL_LINE_EVIDENCE_REQUIRED');
  if (noEffect) approvalBlockers.push('JOURNAL_NO_NET_CHANGE');
  return { totalDebits, totalCredits, normalizedLines, cited, accountEffects, unsupportedLines, noEffect, approvalBlockers };
}

/**
 * Recompute eligibility for approval of an advisory proposal from its stored lines
 * and authorized evidence pins, not from caller-supplied or previously stored flags.
 * Approval is a review disposition, never permission to post to the ledger.
 */
export function a14JournalApprovalBlockers(
  data: Readonly<Record<string, unknown>>,
  pins: readonly { source_id: string }[],
): string[] {
  const invalid = ['JOURNAL_INVALID_STORED_PROPOSAL'];
  try {
    if (!data || !Array.isArray(pins) ||
        pins.some(pin => !pin || typeof pin.source_id !== 'string' || !pin.source_id)) return invalid;
    const verified = assessJournalLines(data.lines, new Set(pins.map(pin => pin.source_id)));
    const effects = data.account_effects;
    if (data.balanced !== true || data.posting_authorized !== false || data.posted_to_ledger !== false ||
        (data.account_catalog_verified !== undefined && data.account_catalog_verified !== false) ||
        data.total_debits_cents !== verified.totalDebits || data.total_credits_cents !== verified.totalCredits ||
        data.lines_without_evidence !== verified.unsupportedLines || data.no_net_change !== verified.noEffect ||
        !Array.isArray(effects) || effects.length !== verified.accountEffects.length ||
        verified.accountEffects.some((expected, i) => {
          const actual = effects[i];
          return !actual || actual.account_code !== expected.account_code ||
            actual.net_debit_cents !== expected.net_debit_cents;
        })) return invalid;
    return verified.approvalBlockers;
  } catch {
    return invalid;
  }
}

export function runA14JournalEntry(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { totalDebits, totalCredits, normalizedLines, cited, accountEffects,
    unsupportedLines, noEffect, approvalBlockers } =
    assessJournalLines(payload.lines, new Set(ctx.evidence.map(e => e.source_id)));
  const findings: WorkforceDomainHandlerResult['findings'][number][] = [];
  if (unsupportedLines) findings.push({
    code: 'JOURNAL_LINE_EVIDENCE_REQUIRED',
    severity: 'WARNING',
    summary: `${unsupportedLines} journal lines lack authorized evidence references. Approval is blocked until corrected.`,
    evidence_source_ids: [...cited],
    recommended_human_action: 'Supply the supporting workpaper references for each affected line and generate a new proposal.',
  });
  if (noEffect) findings.push({
    code: 'JOURNAL_NO_NET_CHANGE',
    severity: 'WARNING',
    summary: 'All account effects cancel; approval of this adjusting journal proposal is blocked.',
    evidence_source_ids: [...cited],
    recommended_human_action: 'Check for offsetting lines and correct the intended adjustment against supporting workpapers.',
  });
  if (!findings.length) findings.push({
    code: 'BALANCED_JOURNAL_PROPOSAL_READY',
    severity: 'INFO',
    summary: `Debits (${totalDebits} cents) equal Credits (${totalCredits} cents). Entry is NOT posted to the general ledger.`,
    evidence_source_ids: [...cited],
    recommended_human_action: 'Accountant must verify the approved account catalog and supporting workpapers before any separate authoritative ledger workflow.',
  });
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Draft adjusting journal entry balanced at ${totalDebits} cents across ${normalizedLines.length} lines. ${unsupportedLines} lines lack evidence references. ${noEffect ? 'No account balance changes. ' : ''}${approvalBlockers.length ? 'Approval blocked. ' : ''}Account catalog is not independently verified; accountant review required.`,
    findings,
    structured_data: {
      balanced: true,
      account_effects: accountEffects,
      no_net_change: noEffect,
      total_debits_cents: totalDebits,
      total_credits_cents: totalCredits,
      lines: normalizedLines,
      lines_without_evidence: unsupportedLines,
      approval_blockers: approvalBlockers,
      account_catalog_verified: false,
      posting_authorized: false,
      posted_to_ledger: false,
    },
  };
}

/** A15: Financial Statement Agent — checks Balance Sheet A = L + E invariant, P&L net income, and materiality ratios. */
export function runA15FinancialStatement(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const assets = payload.total_assets_cents;
  const liabilities = payload.total_liabilities_cents;
  const equity = payload.total_equity_cents;
  const revenue = payload.total_revenue_cents;
  const expenses = payload.total_expenses_cents;

  if (!isInt(assets) || !isInt(liabilities) || !isInt(equity) || !isInt(revenue) || !isInt(expenses)) {
    throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_TOTALS', 400);
  }

  const balanceSheetDiff = assets - (liabilities + equity);
  const netIncome = revenue - expenses;
  if (![liabilities + equity, balanceSheetDiff, netIncome].every(Number.isSafeInteger)) {
    throw new WorkforceError('FINANCIAL_STATEMENT_UNSAFE_ARITHMETIC', 400);
  }
  const comparisons: Json[] = [];
  const discrepancies: WorkforceDomainHandlerResult['findings'][number][] = [];
  for (const field of ['reported_net_income_cents', 'indirect_cash_flow_starting_net_income_cents']) {
    const reported = payload[field];
    if (reported === undefined) continue;
    if (!isInt(reported)) throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_TOTALS', 400);
    const difference = reported - netIncome;
    if (!isInt(difference)) throw new WorkforceError('FINANCIAL_STATEMENT_UNSAFE_ARITHMETIC', 400);
    comparisons.push({ field, reported_cents: reported, expected_cents: netIncome, difference_cents: difference });
    if (difference !== 0) {
      discrepancies.push({
        code: field === 'reported_net_income_cents' ? 'REPORTED_NET_INCOME_MISMATCH' : 'INDIRECT_CASH_FLOW_INCOME_MISMATCH',
        severity: 'HIGH',
        summary: `${field} is ${reported} cents. Revenue less expenses is ${netIncome} cents, a signed difference of ${difference} cents (reported minus calculated).`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Verify the period and reconcile the referenced statement line against revenue and expenses.',
      });
    }
  }
  const opening = payload.beginning_cash_cents;
  const change = payload.net_change_in_cash_cents;
  const closing = payload.ending_cash_cents;
  let cashComparison: Json = null;
  if (opening !== undefined || change !== undefined || closing !== undefined) {
    if (!isInt(opening) || !isInt(change) || !isInt(closing)) {
      throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_TOTALS', 400);
    }
    const expected = opening + change;
    const difference = closing - expected;
    if (!isInt(expected) || !isInt(difference)) {
      throw new WorkforceError('FINANCIAL_STATEMENT_UNSAFE_ARITHMETIC', 400);
    }
    cashComparison = {
      beginning_cash_cents: opening, net_change_in_cash_cents: change,
      ending_cash_cents: closing, expected_ending_cash_cents: expected, difference_cents: difference,
    };
    if (difference !== 0) discrepancies.push({
      code: 'ENDING_CASH_MISMATCH',
      severity: 'HIGH',
      summary: `Ending cash is ${closing} cents. Beginning cash plus net change is ${expected} cents, a difference of ${difference} cents.`,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: 'Reconcile opening and closing cash balances with the cash flow statement for the same period and cash accounts.',
    });
  }
  const beginningEquity = payload.beginning_equity_cents;
  const contributions = payload.owner_contributions_cents;
  const distributions = payload.owner_distributions_cents;
  const otherAdjustments = payload.other_equity_adjustments_cents;
  let equityRollforward: Json = null;
  // This optional comparison is all-or-none. Values are supplied statement
  // amounts, not independently verified ledger balances. Contributions and
  // distributions are nonnegative magnitudes; other adjustments are signed.
  if ([beginningEquity, contributions, distributions, otherAdjustments].some(v => v !== undefined)) {
    if (!isInt(beginningEquity) || !isInt(contributions) || !isInt(distributions) ||
      !isInt(otherAdjustments) || contributions < 0 || distributions < 0) {
      throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_EQUITY_ROLLFORWARD', 400);
    }
    // Perform all intermediate arithmetic exactly; even safe input integers
    // can produce unsafe intermediate sums which later cancel.
    const expectedExact = BigInt(beginningEquity) + BigInt(netIncome) + BigInt(contributions) -
      BigInt(distributions) + BigInt(otherAdjustments);
    const differenceExact = BigInt(equity) - expectedExact;
    const max = BigInt(Number.MAX_SAFE_INTEGER);
    if ([expectedExact, differenceExact].some(value => value < -max || value > max)) {
      throw new WorkforceError('FINANCIAL_STATEMENT_UNSAFE_ARITHMETIC', 400);
    }
    const expected = Number(expectedExact);
    const difference = Number(differenceExact);
    equityRollforward = {
      beginning_equity_cents: beginningEquity, net_income_cents: netIncome,
      owner_contributions_cents: contributions, owner_distributions_cents: distributions,
      other_equity_adjustments_cents: otherAdjustments, reported_ending_equity_cents: equity,
      expected_ending_equity_cents: expected, difference_cents: difference,
    };
    if (difference !== 0) discrepancies.push({
      code: 'ENDING_EQUITY_MISMATCH',
      severity: 'HIGH',
      summary: `Reported ending equity is ${equity} cents; opening equity plus net income, contributions and signed adjustments less distributions is ${expected} cents. Signed difference (reported minus calculated): ${difference} cents.`,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: 'Reconcile opening equity, period net income and equity movements to the reviewed statement lines for the same entity and period before accepting the financial statements.',
    });
  }
  const marginPct = revenue > 0 ? Number(((netIncome / revenue) * 100).toFixed(2)) : 0;

  return {
    status: balanceSheetDiff !== 0 || discrepancies.length > 0 ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: discrepancies.length ? `Accountant review required for ${discrepancies.length} statement discrepancies. Balance sheet difference is ${balanceSheetDiff} cents.` :
      balanceSheetDiff !== 0
        ? `Balance sheet out of balance by ${balanceSheetDiff} cents (A=${assets}, L+E=${liabilities + equity}). Net income: ${netIncome} cents.`
        : `Balance sheet ties exactly (A=L+E=${assets} cents); net income ${netIncome} cents (${marginPct}% margin).`,
    findings: [
      {
        code: balanceSheetDiff !== 0 ? 'BALANCE_SHEET_OUT_OF_BALANCE' : discrepancies.length ? 'BALANCE_SHEET_TIED' : 'FINANCIAL_STATEMENTS_TIED_ADVISORY',
        severity: balanceSheetDiff !== 0 ? 'CRITICAL' : 'INFO',
        summary:
          balanceSheetDiff !== 0
            ? `Accounting equation A = L + E fails by ${balanceSheetDiff} cents.`
            : `Accounting equation holds; net profit margin is ${marginPct}%.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Accountant must review trial balance tie-out and footnote disclosures.',
      },
      ...discrepancies,
    ],
    structured_data: {
      equity_rollforward: equityRollforward,
      cash_comparison: cashComparison,
      income_comparisons: comparisons,
      total_revenue_cents: revenue,
      total_expenses_cents: expenses,
      total_assets_cents: assets,
      total_liabilities_cents: liabilities,
      total_equity_cents: equity,
      balance_sheet_diff_cents: balanceSheetDiff,
      net_income_cents: netIncome,
      net_margin_pct: marginPct,
    },
  };
}

/** A16: Book-to-Tax Agent — computes Schedule M-1/M-3 permanent & temporary book-to-tax adjustments. */
function buildA16Bridge(
  payload: Readonly<Record<string, unknown>>,
  authorized: ReadonlySet<string>,
): WorkforceDomainHandlerResult {
  const bookNetIncome = payload.book_net_income_cents;
  if (!isInt(bookNetIncome)) {
    throw new WorkforceError('BOOK_TO_TAX_INVALID_INCOME', 400);
  }
  const fields = ['book_net_income_cents', 'business_meals_cents', 'penalties_cents',
    'book_depreciation_cents', 'tax_depreciation_cents', 'reported_taxable_income_cents'];
  const links = payload.adjustment_evidence === undefined ? {} : payload.adjustment_evidence;
  if (!links || typeof links !== 'object' || Array.isArray(links)) {
    throw new WorkforceError('BOOK_TO_TAX_INVALID_EVIDENCE', 400);
  }
  const sources = new Map<string, string[]>();
  for (const [field, ids] of Object.entries(links)) {
    if (!fields.includes(field) || payload[field] === undefined || !Array.isArray(ids) ||
        Array.from(ids).some(id => typeof id !== 'string' || !authorized.has(id))) {
      throw new WorkforceError('BOOK_TO_TAX_INVALID_EVIDENCE', 400);
    }
    sources.set(field, [...new Set<string>(ids)]);
  }
  function amount(field: string): number {
    const value = payload[field];
    if (value === undefined) return 0;
    if (!isInt(value) || value < 0) throw new WorkforceError('BOOK_TO_TAX_INVALID_ADJUSTMENT', 400);
    return value;
  }
  const mealsAddback = Math.round(amount('business_meals_cents') * 0.5);
  const nondeductiblePenalties = amount('penalties_cents');
  const depreciationTimingDiff = amount('book_depreciation_cents') - amount('tax_depreciation_cents');
  const missing = fields.filter(field => payload[field] !== undefined && !sources.get(field)?.length);
  let estimatedTaxableIncome = bookNetIncome;
  const bridge: Json[] = [];
  function adjust(kind: string, effect: number, inputs: string[]) {
    estimatedTaxableIncome += effect;
    if (!isInt(estimatedTaxableIncome)) throw new WorkforceError('BOOK_TO_TAX_OVERFLOW', 400);
    bridge.push({
      kind, effect_cents: effect, running_income_cents: estimatedTaxableIncome,
      inputs: inputs.map(field => ({
        field, amount_cents: amount(field), supplied: payload[field] !== undefined,
        evidence_source_ids: sources.get(field) ?? [],
      })),
    });
  }
  adjust('PERMANENT', mealsAddback, ['business_meals_cents']);
  adjust('PERMANENT', nondeductiblePenalties, ['penalties_cents']);
  adjust('TEMPORARY', depreciationTimingDiff, ['book_depreciation_cents', 'tax_depreciation_cents']);

  const reported = payload.reported_taxable_income_cents;
  let variance: number | null = null;
  if (reported !== undefined) {
    if (!isInt(reported)) throw new WorkforceError('BOOK_TO_TAX_INVALID_INCOME', 400);
    variance = reported - estimatedTaxableIncome;
    if (!isInt(variance)) throw new WorkforceError('BOOK_TO_TAX_OVERFLOW', 400);
  }
  const cited = [...new Set([...sources.values()].flat())];
  const differences: WorkforceDomainHandlerResult['findings'][number][] = [];
  if (variance !== null && variance !== 0) {
    differences.push({
      code: 'BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE',
      severity: 'HIGH',
      summary: `Reported taxable income differs from the proposed bridge by ${variance} cents (reported minus proposed).`,
      evidence_source_ids: cited,
      recommended_human_action: 'Reconcile the reported amount and adjustment workpapers before mapping the return.',
    });
  }

  const approvalBlockers: string[] = [];
  const unpairedDepreciation = (payload.book_depreciation_cents === undefined) !==
    (payload.tax_depreciation_cents === undefined);
  if (missing.length) {
    approvalBlockers.push('BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED');
    differences.push({
      code: 'BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED',
      severity: 'WARNING',
      summary: `Approval blocked: ${missing.length} supplied bridge inputs have no authorized evidence references.`,
      evidence_source_ids: cited,
      recommended_human_action: 'Link each supplied value, including explicit zero values, to the reviewed workpaper and rerun the bridge.',
    });
  }
  if (unpairedDepreciation) {
    approvalBlockers.push('BOOK_TO_TAX_UNPAIRED_DEPRECIATION');
    differences.push({
      code: 'BOOK_TO_TAX_UNPAIRED_DEPRECIATION',
      severity: 'WARNING',
      summary: 'Approval blocked: book and tax depreciation must both be supplied for a timing comparison.',
      evidence_source_ids: [...new Set(['book_depreciation_cents', 'tax_depreciation_cents'].flatMap(field => sources.get(field) ?? []))],
      recommended_human_action: 'Supply both amounts from reviewed workpapers, including an evidenced zero when applicable.',
    });
  }
  if (variance !== null && variance !== 0) approvalBlockers.push('BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE');

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Computed M-1 book-to-tax bridge: book income ${bookNetIncome} cents → advisory taxable income ${estimatedTaxableIncome} cents.${approvalBlockers.length ? ' Approval blocked until discrepancies are corrected.' : ' Independent tax professional review required.'}`,
    findings: [
      {
        code: 'BOOK_TO_TAX_BRIDGE_PROPOSED',
        severity: missing.length ? 'WARNING' : 'INFO',
        summary: `Permanent add-backs: meals 50% (${mealsAddback} cents), penalties (${nondeductiblePenalties} cents); temporary depreciation diff: ${depreciationTimingDiff} cents.`,
        evidence_source_ids: [...new Set(fields.slice(0, -1).flatMap(field => sources.get(field) ?? []))],
        authority_citations: ['IRC §274(n) (50% Meals Limitation)', 'IRC §162(f) (Fines & Penalties)', 'IRC §168 (MACRS Depreciation)'],
        recommended_human_action: 'Check evidence for all supplied inputs. Tax professional must verify M-1/M-3 permanent and timing adjustments before return mapping.',
      },
      ...differences,
    ],
    structured_data: {
      reported_taxable_income_cents: reported ?? null,
      reported_income_evidence_source_ids: sources.get('reported_taxable_income_cents') ?? [],
      reported_minus_bridge_cents: variance,
      book_net_income_cents: bookNetIncome,
      book_income_evidence_source_ids: sources.get('book_net_income_cents') ?? [],
      adjustment_bridge: bridge,
      inputs_without_evidence: missing,
      approval_blockers: approvalBlockers,
      permanent_meals_addback_cents: mealsAddback,
      permanent_penalties_addback_cents: nondeductiblePenalties,
      temporary_depreciation_diff_cents: depreciationTimingDiff,
      advisory_taxable_income_cents: estimatedTaxableIncome,
      authoritative_return_updated: false,
    },
    authority_citations: ['IRC §274(n)', 'IRC §162(f)', 'IRC §168'],
  };
}

export function runA16BookToTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  return buildA16Bridge(payload, new Set(ctx.evidence.map(e => e.source_id)));
}

/**
 * Reconstruct the proposed bridge from the persisted input rows and authorized
 * pins. Do not trust legacy permitted decisions or stored approval flags.
 * This gate concerns arithmetic and evidence completeness only: it does not
 * validate tax authority, approve a return, or authorize external submission.
 */
export function a16BridgeApprovalBlockers(
  data: Readonly<Record<string, unknown>>,
  pins: readonly { source_id: string }[],
): string[] {
  const invalid = ['BOOK_TO_TAX_INVALID_STORED_PROPOSAL'];
  try {
    if (!data || data.authoritative_return_updated !== false || !Array.isArray(pins) ||
        pins.some(pin => !pin || typeof pin.source_id !== 'string' || !pin.source_id)) return invalid;
    const authorized = new Set(pins.map(pin => pin.source_id));
    const payload: Record<string, unknown> = {};
    const links: Record<string, string[]> = {};
    const readRefs = (value: unknown): string[] => {
      if (!Array.isArray(value) || Array.from(value).some(id => typeof id !== 'string' || !authorized.has(id)) ||
          new Set(value).size !== value.length) throw new Error('invalid bridge references');
      return value;
    };
    payload.book_net_income_cents = data.book_net_income_cents;
    links.book_net_income_cents = readRefs(data.book_income_evidence_source_ids);
    const reportedRefs = readRefs(data.reported_income_evidence_source_ids);
    if (data.reported_taxable_income_cents !== null) {
      if (!isInt(data.reported_taxable_income_cents)) return invalid;
      payload.reported_taxable_income_cents = data.reported_taxable_income_cents;
      links.reported_taxable_income_cents = reportedRefs;
    } else if (reportedRefs.length) return invalid;

    const groups = [
      { kind: 'PERMANENT', fields: ['business_meals_cents'] },
      { kind: 'PERMANENT', fields: ['penalties_cents'] },
      { kind: 'TEMPORARY', fields: ['book_depreciation_cents', 'tax_depreciation_cents'] },
    ];
    const bridge = data.adjustment_bridge;
    if (!Array.isArray(bridge) || bridge.length !== groups.length) return invalid;
    for (const [index, group] of groups.entries()) {
      const row = bridge[index];
      if (!row || row.kind !== group.kind || !Array.isArray(row.inputs) ||
          row.inputs.length !== group.fields.length) return invalid;
      for (const [j, field] of group.fields.entries()) {
        const input = row.inputs[j];
        if (!input || input.field !== field || typeof input.supplied !== 'boolean' ||
            !isInt(input.amount_cents) || input.amount_cents < 0) return invalid;
        const refs = readRefs(input.evidence_source_ids);
        if (input.supplied) {
          payload[field] = input.amount_cents;
          links[field] = refs;
        } else if (input.amount_cents !== 0 || refs.length) return invalid;
      }
    }
    payload.adjustment_evidence = links;
    const calculated = buildA16Bridge(payload, authorized).structured_data;
    for (const field of ['reported_minus_bridge_cents', 'permanent_meals_addback_cents',
      'permanent_penalties_addback_cents', 'temporary_depreciation_diff_cents', 'advisory_taxable_income_cents']) {
      if (data[field] !== calculated[field]) return invalid;
    }
    const calculatedBridge = calculated.adjustment_bridge;
    if (!Array.isArray(calculatedBridge) || calculatedBridge.some((expected, i) =>
      !expected || typeof expected !== 'object' || Array.isArray(expected) ||
      expected.effect_cents !== bridge[i].effect_cents ||
      expected.running_income_cents !== bridge[i].running_income_cents)) return invalid;
    const blockers = calculated.approval_blockers;
    if (!Array.isArray(blockers) || blockers.some(b => typeof b !== 'string')) return invalid;
    return blockers as string[];
  } catch {
    return invalid;
  }
}

export const BATCH_2_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A12', batch_id: 'BATCH_2_ACCOUNTING', category: 'ACCOUNTING',
    overview_name: 'Bookkeeping Agent', workflow_stages: [4, 5, 6],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'transactions'], authorized_tools: ['database.read'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'ACCOUNTANT', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA12Bookkeeping',
    handler: runA12Bookkeeping,
  },
  {
    agent_id: 'A13', batch_id: 'BATCH_2_ACCOUNTING', category: 'ACCOUNTING',
    overview_name: 'Reconciliation Agent', workflow_stages: [5, 6],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'bank_ending_balance_cents', 'ledger_ending_balance_cents', 'deposits_in_transit_cents', 'outstanding_checks_cents',
      'bank_rows', 'ledger_rows', 'bank_opening_balance_cents', 'ledger_opening_balance_cents'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'FINANCIAL_DATA'],
    output_audience: 'ACCOUNTANT', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA13Reconciliation',
    handler: runA13Reconciliation,
  },
  {
    agent_id: 'A14', batch_id: 'BATCH_2_ACCOUNTING', category: 'ACCOUNTING',
    overview_name: 'Journal Entry Agent', workflow_stages: [5, 6],
    allowed_roles: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'lines'], authorized_tools: ['database.read', 'workflow.propose'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'ACCOUNTANT', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA14JournalEntry',
    handler: runA14JournalEntry,
  },
  {
    agent_id: 'A15', batch_id: 'BATCH_2_ACCOUNTING', category: 'ACCOUNTING',
    overview_name: 'Financial Statement Agent', workflow_stages: [6, 7],
    allowed_roles: ['accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'total_assets_cents', 'total_liabilities_cents', 'total_equity_cents', 'total_revenue_cents', 'total_expenses_cents', 'reported_net_income_cents', 'indirect_cash_flow_starting_net_income_cents', 'beginning_cash_cents', 'net_change_in_cash_cents', 'ending_cash_cents', 'beginning_equity_cents', 'owner_contributions_cents', 'owner_distributions_cents', 'other_equity_adjustments_cents'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'FINANCIAL_DATA'],
    output_audience: 'ACCOUNTANT', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA15FinancialStatement',
    handler: runA15FinancialStatement,
  },
  {
    agent_id: 'A16', batch_id: 'BATCH_2_ACCOUNTING', category: 'ACCOUNTING',
    overview_name: 'Book-to-Tax Agent', workflow_stages: [6, 7, 8],
    allowed_roles: ['accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'CPA_EA', permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'book_net_income_cents', 'business_meals_cents', 'penalties_cents', 'book_depreciation_cents', 'tax_depreciation_cents', 'reported_taxable_income_cents', 'adjustment_evidence'],
    authorized_tools: ['database.read', 'tax_authority.search'], data_classes: ['INTERNAL', 'FINANCIAL_DATA', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA16BookToTax',
    handler: runA16BookToTax,
  },
]);
