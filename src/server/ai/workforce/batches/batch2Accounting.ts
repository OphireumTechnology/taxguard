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
    account_code: string; account_name: string; category: string; classification_reason: string; matched_word?: string;
  } => {
    const words = new Set(desc.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? []);
    const has = (...terms: string[]) => terms.some(term => words.has(term));
    // The word as the statement writes it, so that the accountant sees why an account was proposed.
    const word = (...terms: string[]) => desc.match(/[\p{L}\p{N}]+/gu)?.find(w => terms.includes(w.toUpperCase()));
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
      expenseCandidates.push({ account_code: '6100', account_name: 'Payroll & Wages Expense', category: 'EXPENSE', matched_word: word('PAYROLL', 'ADP', 'GUSTO') });
    if (has('RENT', 'RENTAL', 'LEASE'))
      expenseCandidates.push({ account_code: '6200', account_name: 'Rent Expense', category: 'EXPENSE', matched_word: word('RENT', 'RENTAL', 'LEASE') });
    if (has('MEAL', 'MEALS', 'RESTAURANT', 'CAFE'))
      expenseCandidates.push({ account_code: '6410', account_name: 'Business Meals (50% Limit Review)', category: 'EXPENSE', matched_word: word('MEAL', 'MEALS', 'RESTAURANT', 'CAFE') });
    if (has('SOFTWARE', 'SAAS', 'CLOUD'))
      expenseCandidates.push({ account_code: '6300', account_name: 'Software & Subscriptions', category: 'EXPENSE', matched_word: word('SOFTWARE', 'SAAS', 'CLOUD') });
    if (expenseCandidates.length > 1) return suspense('AMBIGUOUS_DESCRIPTOR');
    if (amountCents > 0) {
      if (expenseCandidates.length) return suspense('DIRECTION_CONFLICT');
      // Client and deposit labels alone do not establish earned revenue.
      if (has('INVOICE', 'REVENUE') || (has('CLIENT') && has('PAYMENT'))) {
        return { account_code: '4000', account_name: 'Service Revenue', category: 'INCOME',
          classification_reason: 'INFLOW_REVENUE_DESCRIPTOR', matched_word: word('INVOICE', 'REVENUE', 'CLIENT') };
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
    const { matched_word: matchedWord, ...suggestion } = classifyAccount(desc, amountCents);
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
          ? `Matched ${matchedWord}. Positive amount with a revenue-related descriptor. Confirm source before posting.`
          : `Matched ${matchedWord}. Negative amount fits ${suggestion.account_name}. Confirm business purpose before posting.`,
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
  const adjustment = (value: unknown = 0) => {
    if (!isInt(value) || value < 0) throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
    return value;
  };
  const depositsInTransit = adjustment(payload.deposits_in_transit_cents);
  const outstandingChecks = adjustment(payload.outstanding_checks_cents);
  const adjusted = BigInt(bankEnding) + BigInt(depositsInTransit) - BigInt(outstandingChecks);
  const adjustedBank = Number(adjusted);
  const varianceCents = Number(adjusted - BigInt(ledgerEnding));
  if (!isInt(adjustedBank) || !isInt(varianceCents)) throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);

  // Only unambiguous one-to-one matches are candidates. Never consume duplicate rows by order.
  const groups = new Map<string, { bank: string[]; ledger: string[]; amount: number }>();
  const unmatched = { bank: [] as string[], ledger: [] as string[] };
  for (const side of ['bank', 'ledger'] as const) {
    const rows = payload[side + '_rows'];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new WorkforceError('WORKFORCE_INVALID_REQUEST', 400);
    const seen = new Set<string>();
    for (const row of rows) {
      if (typeof row?.transaction_id !== 'string' || !row.transaction_id.trim() ||
          seen.has(row.transaction_id.trim()) || !isInt(row.amount_cents) ||
          (row.match_key != null && typeof row.match_key !== 'string')) {
        throw new WorkforceError('WORKFORCE_INVALID_REQUEST', 400);
      }
      for (const field of ['tenant_id', 'client_id', 'tax_case_id', 'tax_year'] as const) {
        if (row[field] !== undefined && row[field] !== ctx.scope[field]) {
          throw new WorkforceError('WORKFORCE_CASE_SCOPE_MISMATCH', 403);
        }
      }
      const id = row.transaction_id.trim();
      seen.add(id);
      const key = row.match_key?.trim();
      if (!key) {
        unmatched[side].push(id);
        continue;
      }
      const signature = JSON.stringify([key, row.amount_cents]);
      const group = groups.get(signature) ?? { bank: [], ledger: [], amount: row.amount_cents };
      group[side].push(id);
      groups.set(signature, group);
    }
  }
  const candidates: Json[] = [];
  for (const { bank, ledger, amount } of groups.values()) {
    if (bank.length === 1 && ledger.length === 1) {
      candidates.push({ bank_transaction_id: bank[0], ledger_transaction_id: ledger[0], amount_cents: amount });
    } else {
      unmatched.bank.push(...bank);
      unmatched.ledger.push(...ledger);
    }
  }
  const exceptions = unmatched.bank.length + unmatched.ledger.length;
  // Equal closing balances alone do not show that the supplied rows are complete. If opening balances are given, each side
  // is rolled forward by itself, before the bank adjustments. Without them the result says nothing about the period.
  const bankOpening = payload.bank_opening_balance_cents, ledgerOpening = payload.ledger_opening_balance_cents;
  const rollForward = (opening: number, ending: number, rows: ReadonlyArray<{ amount_cents: number }>) => {
    const movement = rows.reduce((sum, row) => sum + BigInt(row.amount_cents), 0n), expected = BigInt(opening) + movement;
    const [movementCents, expectedCents, differenceCents] = [movement, expected, BigInt(ending) - expected].map(Number);
    if (![movementCents, expectedCents, differenceCents].every(Number.isSafeInteger)) throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
    return { opening_balance_cents: opening, movement_cents: movementCents, expected_ending_balance_cents: expectedCents,
      reported_ending_balance_cents: ending, difference_cents: differenceCents };
  };
  let periodRollforward: { bank: ReturnType<typeof rollForward>; ledger: ReturnType<typeof rollForward> } | undefined;
  if (bankOpening !== undefined || ledgerOpening !== undefined) {
    if (!isInt(bankOpening) || !isInt(ledgerOpening)) throw new WorkforceError('RECONCILIATION_INVALID_OPENING_BALANCES', 400);
    if (!Array.isArray(payload.bank_rows) || !Array.isArray(payload.ledger_rows)) throw new WorkforceError('RECONCILIATION_INVALID_ROWS', 400);
    periodRollforward = { bank: rollForward(bankOpening, bankEnding, payload.bank_rows), ledger: rollForward(ledgerOpening, ledgerEnding, payload.ledger_rows) };
  }
  const rollforwardFindings = (['bank', 'ledger'] as const).filter(side => periodRollforward && periodRollforward[side].difference_cents !== 0).map(side => ({
    code: side === 'bank' ? 'RECONCILIATION_BANK_ROLLFORWARD_MISMATCH' : 'RECONCILIATION_LEDGER_ROLLFORWARD_MISMATCH', severity: 'HIGH' as const,
    summary: `The ${side} opening balance plus supplied signed movements differs from the reported ending balance by ${periodRollforward![side].difference_cents} cents (reported minus expected).`,
    evidence_source_ids: ctx.evidence.map(e => e.source_id),
    recommended_human_action: 'Verify opening balance, period cutoff and completeness of transaction rows against the authoritative statement or ledger before closing.',
  }));
  const review = varianceCents !== 0 || exceptions > 0 || rollforwardFindings.length > 0;
  const summary = `Adjusted bank balance ${adjustedBank} cents. Variance ${varianceCents} cents. ` +
    (exceptions || candidates.length ? `${candidates.length} candidate matches and ${exceptions} unmatched rows. ` : 'Balances only. ') +
    (rollforwardFindings.length ? `${rollforwardFindings.length} period roll-forward discrepancies. ` : '') +
    'Accountant sign-off required.';
  return {
    status: review ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: varianceCents !== 0 ? 'RECONCILIATION_VARIANCE_DETECTED' :
        exceptions ? 'RECONCILIATION_UNMATCHED_ROWS' : rollforwardFindings.length ? 'RECONCILIATION_PERIOD_ROLLFORWARD_MISMATCH' : 'RECONCILIATION_BALANCED_ADVISORY',
      severity: review ? 'HIGH' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: 'Verify candidates and investigate exceptions before period close.',
    }, ...rollforwardFindings],
    structured_data: {
      bank_ending_balance_cents: bankEnding,
      ledger_ending_balance_cents: ledgerEnding,
      deposits_in_transit_cents: depositsInTransit,
      outstanding_checks_cents: outstandingChecks,
      adjusted_bank_cents: adjustedBank,
      variance_cents: varianceCents,
      candidate_matches: candidates,
      unmatched_bank_ids: unmatched.bank,
      unmatched_ledger_ids: unmatched.ledger,
      ...(periodRollforward ? { period_rollforward: periodRollforward } : {}),
      period_closed: false,
    },
  };
}

/** What stands against approving a journal draft: lines without a reference, or lines that cancel each other out. */
function journalEffects(lines: ReadonlyArray<{ account_code: string; debit_cents: number; credit_cents: number }>, unsupported: number) {
  const net = new Map<string, bigint>();
  for (const line of lines) net.set(line.account_code, (net.get(line.account_code) ?? 0n) + BigInt(line.debit_cents) - BigInt(line.credit_cents));
  const effects = Array.from(net, ([account_code, cents]) => ({ account_code, net_debit_cents: Number(cents) }));
  const noNetChange = effects.every(effect => effect.net_debit_cents === 0);
  return { effects, noNetChange, blockers: [...(unsupported ? ['JOURNAL_LINE_SUPPORT_REQUIRED'] : []), ...(noNetChange ? ['JOURNAL_NO_NET_CHANGE'] : [])] };
}

/**
 * Whether a stored journal draft may be approved, calculated again from its lines and its evidence, never from the flags it
 * carries. Approval is the opinion of a reviewer; it never posts to the ledger. Anything that does not add up is refused.
 */
export function a14JournalApprovalBlockers(
  data: Readonly<Record<string, unknown>>,
  pins: ReadonlyArray<{ source_id: string; document_record_id?: string | null; document_version: number; source_hash: string }>,
): string[] {
  const invalid = ['JOURNAL_INVALID_STORED_PROPOSAL'];
  if (!data || !Array.isArray(pins) || !Array.isArray(data.lines) || data.lines.length < 2) return invalid;
  let debits = 0n, credits = 0n; const missing: number[] = [];
  for (const [index, line] of data.lines.entries()) {
    if (!line || typeof line.account_code !== 'string' || !line.account_code.trim() || !isInt(line.debit_cents) || !isInt(line.credit_cents) ||
        line.debit_cents < 0 || line.credit_cents < 0 || (line.debit_cents === 0) === (line.credit_cents === 0)) return invalid;
    debits += BigInt(line.debit_cents); credits += BigInt(line.credit_cents);
    if (line.source_id === undefined) missing.push(index + 1);
    else if (!pins.some(pin => pin?.source_id === line.source_id && pin.document_record_id === line.document_record_id &&
      pin.document_version === line.document_version && pin.source_hash === line.source_hash)) return invalid;
  }
  const { effects, noNetChange, blockers } = journalEffects(data.lines, missing.length), stored = data.account_effects;
  if (debits !== credits || data.balanced !== true || data.posting_allowed !== false || data.posted_to_ledger !== false || data.account_catalog_verified !== false ||
      data.total_debits_cents !== Number(debits) || data.total_credits_cents !== Number(credits) || data.no_net_change !== noNetChange ||
      JSON.stringify(data.unsupported_line_numbers) !== JSON.stringify(missing) || !Array.isArray(stored) || stored.length !== effects.length ||
      effects.some((effect, n) => stored[n]?.account_code !== effect.account_code || stored[n]?.net_debit_cents !== effect.net_debit_cents)) return invalid;
  return blockers;
}

/** A14: Journal Entry Agent — proposes strictly balanced debit=credit entries in integer cents; never posts. */
export function runA14JournalEntry(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const rawLines = Array.isArray(payload.lines) ? payload.lines : [];
  if (rawLines.length < 2) {
    throw new WorkforceError('JOURNAL_ENTRY_MINIMUM_TWO_LINES_REQUIRED', 400);
  }

  let totalDebits = 0;
  let totalCredits = 0;
  const normalizedLines: Array<{ account_code: string; debit_cents: number; credit_cents: number; memo: string; source_id?: string; document_version?: number; document_record_id?: string; source_hash?: string }> = [];
  const sources = new Map(ctx.evidence.map(source => [source.source_id, source]));
  const unsupported: number[] = [];

  for (const line of rawLines) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) throw new WorkforceError('JOURNAL_ENTRY_INVALID_LINE', 400);
    const l = line as Record<string, unknown>;
    const accountCode = typeof l.account_code === 'string' && l.account_code.trim() ? l.account_code.trim() : null;
    const debit = isInt(l.debit_cents) && l.debit_cents >= 0 ? l.debit_cents : null;
    const credit = isInt(l.credit_cents) && l.credit_cents >= 0 ? l.credit_cents : null;
    if (!accountCode || debit === null || credit === null || (debit === 0 && credit === 0) || (debit > 0 && credit > 0)) {
      throw new WorkforceError('JOURNAL_ENTRY_INVALID_LINE', 400);
    }
    for (const field of ['tenant_id', 'client_id', 'tax_case_id', 'tax_year'] as const) {
      if (l[field] !== undefined && l[field] !== ctx.scope[field]) {
        throw new WorkforceError('WORKFORCE_CASE_SCOPE_MISMATCH', 403);
      }
    }
    if (l.source_id !== undefined && (typeof l.source_id !== 'string' || !l.source_id.trim())) {
      throw new WorkforceError('JOURNAL_ENTRY_INVALID_LINE', 400);
    }
    const source = typeof l.source_id === 'string' ? sources.get(l.source_id.trim()) : undefined;
    if (l.source_id !== undefined && !source) throw new WorkforceError('WORKFORCE_INVALID_EVIDENCE_SELECTION', 400);
    if (l.document_version !== undefined && (!source || l.document_version !== source.document_version)) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }
    if (!source) unsupported.push(normalizedLines.length + 1);
    totalDebits += debit;
    totalCredits += credit;
    if (!isInt(totalDebits) || !isInt(totalCredits)) {
      throw new WorkforceError('ACCOUNTING_INVALID_CENT_AMOUNTS', 400);
    }
    normalizedLines.push({
      account_code: accountCode, debit_cents: debit, credit_cents: credit,
      memo: typeof l.memo === 'string' ? l.memo.slice(0, 200) : '',
      ...(source ? { source_id: source.source_id, document_version: source.document_version,
        document_record_id: source.document_record_id, source_hash: source.source_hash } : {}),
    });
  }

  if (totalDebits !== totalCredits) {
    throw new WorkforceError('JOURNAL_ENTRY_UNBALANCED', 400, {
      total_debits_cents: totalDebits,
      total_credits_cents: totalCredits,
      out_of_balance_cents: totalDebits - totalCredits,
    });
  }

  const { effects, noNetChange, blockers } = journalEffects(normalizedLines, unsupported.length);
  // Only the documents that a line names support the entry; the others were merely selected.
  const cited = [...new Set(normalizedLines.flatMap(line => line.source_id ? [line.source_id] : []))];
  const findings: WorkforceDomainHandlerResult['findings'][number][] = [];
  if (unsupported.length) findings.push({
    code: 'JOURNAL_LINE_SUPPORT_REQUIRED', severity: 'WARNING', evidence_source_ids: cited,
    summary: `${unsupported.length} journal lines name no supporting document. The proposal cannot be approved until this is corrected.`,
    recommended_human_action: 'Name the supporting workpaper of each line and create a new proposal.',
  });
  if (noNetChange) findings.push({
    code: 'JOURNAL_NO_NET_CHANGE', severity: 'WARNING', evidence_source_ids: cited,
    summary: 'The lines cancel each other out: no account changes. The proposal cannot be approved.',
    recommended_human_action: 'Look for opposite lines and correct the intended adjustment against the workpapers.',
  });
  if (!findings.length) findings.push({
    code: 'BALANCED_JOURNAL_PROPOSAL_READY', severity: 'INFO', evidence_source_ids: cited,
    summary: `Debits (${totalDebits} cents) equal Credits (${totalCredits} cents). Entry is NOT posted to the general ledger.`,
    recommended_human_action: 'Accountant must review supporting workpapers and post via the authoritative ledger workflow.',
  });
  return {
    status: 'REVIEW_REQUIRED',
    summary: `Draft adjusting journal entry balanced at ${totalDebits} cents across ${normalizedLines.length} lines. Line references missing on ${unsupported.length} lines. ${noNetChange ? 'No account balance changes. ' : ''}Accountant review required.`,
    findings,
    structured_data: {
      balanced: true,
      total_debits_cents: totalDebits,
      total_credits_cents: totalCredits,
      lines: normalizedLines,
      unsupported_line_numbers: unsupported,
      account_effects: effects,
      no_net_change: noNetChange,
      approval_blockers: blockers,
      account_catalog_verified: false,
      posting_allowed: false,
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

  const cents = (value: bigint) => {
    const result = Number(value);
    if (!isInt(result)) throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_TOTALS', 400);
    return result;
  };
  const balanceSheetDiff = cents(BigInt(assets) - BigInt(liabilities) - BigInt(equity));
  const netIncome = cents(BigInt(revenue) - BigInt(expenses));
  const marginPct = revenue > 0 ? Number(((netIncome / revenue) * 100).toFixed(2)) : null;
  const checks: Array<{ code: string; line_ids: string[]; difference_cents: number }> = [{
    code: 'BALANCE_SHEET_OUT_OF_BALANCE',
    line_ids: ['total_assets_cents', 'total_liabilities_cents', 'total_equity_cents'],
    difference_cents: balanceSheetDiff,
  }];
  const reported = payload.reported_net_income_cents;
  if (reported !== undefined) {
    if (!isInt(reported)) throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_TOTALS', 400);
    checks.push({
      code: 'NET_INCOME_MISMATCH',
      line_ids: ['reported_net_income_cents', 'total_revenue_cents', 'total_expenses_cents'],
      difference_cents: cents(BigInt(reported) - BigInt(netIncome)),
    });
  }
  const opening = payload.opening_cash_cents;
  const movement = payload.net_cash_flow_cents;
  const closing = payload.closing_cash_cents;
  if (opening !== undefined || movement !== undefined || closing !== undefined) {
    if (!isInt(opening) || !isInt(movement) || !isInt(closing)) {
      throw new WorkforceError('FINANCIAL_STATEMENT_INVALID_TOTALS', 400);
    }
    checks.push({
      code: 'CASH_FLOW_MISMATCH',
      line_ids: ['closing_cash_cents', 'opening_cash_cents', 'net_cash_flow_cents'],
      difference_cents: cents(BigInt(closing) - BigInt(opening) - BigInt(movement)),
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
    checks.push({
      code: 'ENDING_EQUITY_MISMATCH',
      line_ids: ['total_equity_cents', 'beginning_equity_cents', 'net income', 'owner_contributions_cents', 'owner_distributions_cents', 'other_equity_adjustments_cents'],
      difference_cents: difference,
    });
  }
  const differences = checks.filter(check => check.difference_cents !== 0);
  const summary = `${differences.length} discrepancies in ${checks.length} statement checks. Net income ${netIncome} cents. ` +
    (marginPct === null ? 'Margin unavailable for nonpositive revenue.' : `Net margin ${marginPct}%.`);
  const review = {
    evidence_source_ids: ctx.evidence.map(e => e.source_id),
    recommended_human_action: 'Accountant must verify statement lines against the reviewed trial balance.',
  };
  return {
    status: differences.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: differences.length ? differences.map(check => ({
      ...review, code: check.code, severity: 'CRITICAL' as const,
      summary: `${check.line_ids[0]} differs from the calculation using ${check.line_ids.slice(1).join(' and ')} by ${check.difference_cents} cents.`,
    })) : [{ ...review, code: 'FINANCIAL_STATEMENTS_TIED_ADVISORY', severity: 'INFO', summary }],
    structured_data: {
      statement_checks: checks,
      equity_rollforward: equityRollforward,
      total_revenue_cents: revenue,
      total_expenses_cents: expenses,
      ...(isInt(reported) ? { reported_net_income_cents: reported } : {}),
      ...(isInt(opening) && isInt(movement) && isInt(closing) ? {
        opening_cash_cents: opening, net_cash_flow_cents: movement, closing_cash_cents: closing,
      } : {}),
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
    if (!isInt(estimatedTaxableIncome)) throw new WorkforceError('BOOK_TO_TAX_INVALID_ADJUSTMENT', 400);
    bridge.push({
      kind, effect_cents: effect, running_income_cents: estimatedTaxableIncome,
      inputs: inputs.map(field => ({
        field, amount_cents: amount(field), supplied: payload[field] !== undefined,
        evidence_source_ids: sources.get(field) ?? [],
      })),
    });
  }
  const adjustmentLines = [
    { kind: 'PERMANENT', input_fields: ['business_meals_cents'], adjustment_cents: mealsAddback },
    { kind: 'PERMANENT', input_fields: ['penalties_cents'], adjustment_cents: nondeductiblePenalties },
    { kind: 'TEMPORARY', input_fields: ['book_depreciation_cents', 'tax_depreciation_cents'], adjustment_cents: depreciationTimingDiff },
  ].filter(line => line.input_fields.some(field => payload[field] !== undefined));
  adjust('PERMANENT', mealsAddback, ['business_meals_cents']);
  adjust('PERMANENT', nondeductiblePenalties, ['penalties_cents']);
  adjust('TEMPORARY', depreciationTimingDiff, ['book_depreciation_cents', 'tax_depreciation_cents']);

  const reported = payload.reported_taxable_income_cents;
  let variance: number | null = null;
  if (reported !== undefined) {
    if (!isInt(reported)) throw new WorkforceError('BOOK_TO_TAX_INVALID_INCOME', 400);
    variance = reported - estimatedTaxableIncome;
    if (!isInt(variance)) throw new WorkforceError('BOOK_TO_TAX_INVALID_ADJUSTMENT', 400);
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
      reported_taxable_income_cents: isInt(reported) ? reported : null,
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
      // Short form for the summary in the case page; the bridge above is what an approval is checked against.
      adjustment_lines: adjustmentLines,
      total_permanent_adjustments_cents: mealsAddback + nondeductiblePenalties,
      net_adjustment_cents: estimatedTaxableIncome - bookNetIncome,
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
    authorized_inputs: ['scope', 'bank_ending_balance_cents', 'ledger_ending_balance_cents', 'deposits_in_transit_cents', 'outstanding_checks_cents', 'bank_rows', 'ledger_rows',
      'bank_opening_balance_cents', 'ledger_opening_balance_cents'],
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
    authorized_inputs: ['scope', 'lines', 'evidence_source_ids'], authorized_tools: ['database.read', 'workflow.propose'],
    data_classes: ['INTERNAL', 'FINANCIAL_DATA'], output_audience: 'ACCOUNTANT', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA14JournalEntry',
    handler: runA14JournalEntry,
  },
  {
    agent_id: 'A15', batch_id: 'BATCH_2_ACCOUNTING', category: 'ACCOUNTING',
    overview_name: 'Financial Statement Agent', workflow_stages: [6, 7],
    allowed_roles: ['accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'total_assets_cents', 'total_liabilities_cents', 'total_equity_cents', 'total_revenue_cents', 'total_expenses_cents',
      'reported_net_income_cents', 'opening_cash_cents', 'net_cash_flow_cents', 'closing_cash_cents',
      'beginning_equity_cents', 'owner_contributions_cents', 'owner_distributions_cents', 'other_equity_adjustments_cents'],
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
    authorized_inputs: ['scope', 'book_net_income_cents', 'business_meals_cents', 'penalties_cents', 'book_depreciation_cents', 'tax_depreciation_cents',
      'reported_taxable_income_cents', 'adjustment_evidence'],
    authorized_tools: ['database.read', 'tax_authority.search'], data_classes: ['INTERNAL', 'FINANCIAL_DATA', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA16BookToTax',
    handler: runA16BookToTax,
  },
]);
