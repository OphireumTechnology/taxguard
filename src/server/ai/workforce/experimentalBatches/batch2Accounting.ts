/**
 * TaxGuard AI Workforce — Batch 2: Accounting & Book-to-Tax (A12–A16)
 *
 * Strictly integer-cent deterministic accounting analysis. Never posts ledger entries
 * or modifies authoritative books without independent accountant review.
 */

import type { SpecializedAgentContext, SpecializedAgentFinding, SpecializedAgentOutput } from '../types';

export function runA12Bookkeeping(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const txns: Array<{ id: string; description: string; amount_cents: number }> = Array.isArray(ctx.payload.transactions)
    ? ctx.payload.transactions
    : [];
  const proposals = txns.map((t) => {
    const desc = String(t.description || '').toLowerCase();
    let suggestedAccount = '6990 Uncategorized Expense (Review)';
    if (desc.includes('stripe') || desc.includes('deposit') || desc.includes('invoice')) suggestedAccount = '4000 Service Revenue';
    else if (desc.includes('payroll') || desc.includes('gusto') || desc.includes('adp')) suggestedAccount = '6100 Payroll Expense';
    else if (desc.includes('rent') || desc.includes('lease')) suggestedAccount = '6200 Rent & Occupancy';
    else if (desc.includes('aws') || desc.includes('software') || desc.includes('saas')) suggestedAccount = '6300 Software & Cloud';
    else if (desc.includes('meal') || desc.includes('restaurant')) suggestedAccount = '6450 Business Meals (50% Limit)';
    return { id: t.id, amountCents: Math.trunc(Number(t.amount_cents || 0)), suggestedAccount };
  });

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Prepared ${proposals.length} bookkeeping classification proposal(s); accountant posting authority preserved.`,
    findings: [{ code: 'A12_CLASSIFICATION_PROPOSALS', severity: 'MATERIAL', message: `${proposals.length} transaction(s) categorized for accountant review.` }],
    authorityCitations: ['GAAP Chart of Accounts Classification Standards'],
    structuredResult: { proposals, ledgerPosted: false },
  };
}

export function runA13Reconciliation(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const bankEnding = Math.trunc(Number(ctx.payload.bank_ending_cents ?? 0));
  const ledgerEnding = Math.trunc(Number(ctx.payload.ledger_ending_cents ?? 0));
  const depositsInTransit = Math.trunc(Number(ctx.payload.deposits_in_transit_cents ?? 0));
  const outstandingChecks = Math.trunc(Number(ctx.payload.outstanding_checks_cents ?? 0));
  const adjustedBank = bankEnding + depositsInTransit - outstandingChecks;
  const varianceCents = adjustedBank - ledgerEnding;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: varianceCents !== 0 ? 'HIGH' : 'LOW',
    summary:
      varianceCents === 0
        ? 'Bank-to-ledger reconciliation ties out to $0.00 variance in integer cents.'
        : `Bank-to-ledger reconciliation shows variance of ${varianceCents} cents requiring accountant investigation.`,
    findings: [
      {
        code: varianceCents === 0 ? 'A13_RECONCILED_ZERO_VARIANCE' : 'A13_RECONCILIATION_VARIANCE',
        severity: varianceCents === 0 ? 'LOW' : 'HIGH',
        message: `Adjusted bank (${adjustedBank}¢) vs ledger (${ledgerEnding}¢): variance ${varianceCents}¢.`,
        metrics: { bankEnding, ledgerEnding, adjustedBank, varianceCents },
      },
    ],
    authorityCitations: ['TaxGuard Stage 05 Reconciliation Control'],
    structuredResult: { adjustedBankCents: adjustedBank, ledgerEndingCents: ledgerEnding, varianceCents },
  };
}

export function runA14JournalEntry(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const lines: Array<{ account: string; debit_cents?: number; credit_cents?: number }> = Array.isArray(ctx.payload.lines)
    ? ctx.payload.lines
    : [];
  const totalDebit = lines.reduce((s, l) => s + Math.trunc(Number(l.debit_cents || 0)), 0);
  const totalCredit = lines.reduce((s, l) => s + Math.trunc(Number(l.credit_cents || 0)), 0);
  const balanced = lines.length >= 2 && totalDebit === totalCredit && totalDebit > 0;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: balanced ? 'MATERIAL' : 'CRITICAL',
    summary: balanced
      ? `Balanced adjusting journal proposal prepared (${totalDebit}¢ debits = ${totalCredit}¢ credits); not posted.`
      : `Proposed adjusting journal entry is UNBALANCED (${totalDebit}¢ debits vs ${totalCredit}¢ credits) and rejected from posting queue.`,
    findings: [
      {
        code: balanced ? 'A14_BALANCED_PROPOSAL' : 'A14_UNBALANCED_REJECTED',
        severity: balanced ? 'MATERIAL' : 'CRITICAL',
        message: balanced ? 'Double-entry invariant verified.' : 'Debits do not equal credits or fewer than 2 lines provided.',
        metrics: { totalDebit, totalCredit, lineCount: lines.length },
      },
    ],
    authorityCitations: ['Double-Entry Accounting Invariant', 'TaxGuard Ledger Proposal Policy'],
    structuredResult: { balanced, totalDebitCents: totalDebit, totalCreditCents: totalCredit, posted: false },
  };
}

export function runA15FinancialStatement(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const assets = Math.trunc(Number(ctx.payload.assets_cents ?? 0));
  const liabilities = Math.trunc(Number(ctx.payload.liabilities_cents ?? 0));
  const equity = Math.trunc(Number(ctx.payload.equity_cents ?? 0));
  const revenue = Math.trunc(Number(ctx.payload.revenue_cents ?? 0));
  const expenses = Math.trunc(Number(ctx.payload.expenses_cents ?? 0));
  const balanceSheetDiff = assets - (liabilities + equity);
  const netIncome = revenue - expenses;
  const marginBps = revenue > 0 ? Math.round((netIncome / revenue) * 10_000) : 0;

  const findings: SpecializedAgentFinding[] = [
    {
      code: balanceSheetDiff === 0 ? 'A15_BALANCE_SHEET_TIED' : 'A15_BALANCE_SHEET_OUT_OF_BALANCE',
      severity: balanceSheetDiff === 0 ? 'LOW' : 'CRITICAL',
      message: balanceSheetDiff === 0 ? 'A = L + E balance sheet equation ties exactly.' : `Balance sheet out of balance by ${balanceSheetDiff}¢.`,
      metrics: { assets, liabilities, equity, balanceSheetDiff, netIncome, marginBps },
    },
  ];

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: balanceSheetDiff !== 0 ? 'CRITICAL' : 'LOW',
    summary: `Financial statement tie-out: Net income ${netIncome}¢ (${(marginBps / 100).toFixed(2)}% margin); Balance sheet diff ${balanceSheetDiff}¢.`,
    findings,
    authorityCitations: ['GAAP Financial Statement Tie-Out Standards'],
    structuredResult: { balanceSheetTied: balanceSheetDiff === 0, balanceSheetDiffCents: balanceSheetDiff, netIncomeCents: netIncome, marginBps },
  };
}

export function runA16BookToTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const bookIncome = Math.trunc(Number(ctx.payload.book_income_cents ?? 0));
  const meals = Math.trunc(Number(ctx.payload.meals_cents ?? 0));
  const penalties = Math.trunc(Number(ctx.payload.penalties_cents ?? 0));
  const bookDep = Math.trunc(Number(ctx.payload.book_depreciation_cents ?? 0));
  const taxDep = Math.trunc(Number(ctx.payload.tax_depreciation_cents ?? 0));

  const mealsAddback = Math.round(meals * 0.5);
  const penaltiesAddback = penalties;
  const depreciationTempDiff = bookDep - taxDep;
  const taxableIncome = bookIncome + mealsAddback + penaltiesAddback + depreciationTempDiff;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Schedule M-1/M-3 bridge computed: Book ${bookIncome}¢ → Taxable ${taxableIncome}¢ (Permanent +${mealsAddback + penaltiesAddback}¢, Temporary ${depreciationTempDiff}¢).`,
    findings: [
      {
        code: 'A16_M1_BRIDGE_COMPUTED',
        severity: 'MATERIAL',
        message: `Meals 50% disallowance (${mealsAddback}¢), Penalties 100% (${penaltiesAddback}¢), Book-vs-Tax Depreciation (${depreciationTempDiff}¢).`,
        metrics: { bookIncome, mealsAddback, penaltiesAddback, depreciationTempDiff, taxableIncome },
      },
    ],
    authorityCitations: ['IRC §274(n) Meals Limitation', 'IRC §162(f) Fines & Penalties', 'IRS Schedule M-1 / M-3'],
    structuredResult: { bookIncomeCents: bookIncome, permanentAddbacksCents: mealsAddback + penaltiesAddback, temporaryDiffCents: depreciationTempDiff, taxableIncomeCents: taxableIncome },
  };
}
