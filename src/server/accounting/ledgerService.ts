import type { DbClient } from '../db/postgres';
import { appendAuditLog } from '../audit/auditService';
import { isReviewerRole, newId } from '../security/authSecurity';

const refuse = (message: string, code: string, status: number) => Object.assign(new Error(message), { code, status });

const notMoney = () => refuse('Enter a valid amount in dollars and cents (INVALID_MONETARY_AMOUNT).', 'INVALID_MONETARY_AMOUNT', 400);

export function toCents(amount: string | number): number {
  if (typeof amount !== 'number' && typeof amount !== 'string') {
    throw notMoney();
  }
  const raw = typeof amount === 'number' ? String(amount) : amount.trim();
  if (!raw || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
    throw notMoney();
  }
  if (typeof amount === 'number' && !Number.isFinite(amount)) {
    throw notMoney();
  }
  const sign = raw.startsWith('-') ? -1 : 1;
  const unsigned = raw.replace(/^[+-]/, '');
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const fracPadded = `${fracPart}000`;
  let cents = Number(wholePart) * 100 + Number(fracPadded.slice(0, 2));
  if (Number(fracPadded[2]) >= 5) cents += 1;
  cents *= sign;
  if (!Number.isSafeInteger(cents)) {
    throw notMoney();
  }
  return Object.is(cents, -0) ? 0 : cents;
}

export function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export interface JournalLineInput {
  accountId: string;
  debitAmount: string | number;
  creditAmount: string | number;
  description?: string;
}

export class LedgerService {
  constructor(private readonly db: DbClient) {}

  async listChartOfAccounts(tenantId: string, clientId: string) {
    const res = await this.db.query(
      `SELECT account_id AS "accountId", account_code AS "accountCode", account_name AS "accountName",
              account_type AS "accountType", normal_balance AS "normalBalance", is_active AS "isActive"
       FROM taxguard_coa_accounts
       WHERE tenant_id = $1 AND client_id = $2
       ORDER BY account_code ASC`,
      [tenantId, clientId],
    );
    return res.rows;
  }

  async createAccount(input: {
    tenantId: string;
    clientId: string;
    accountCode: string;
    accountName: string;
    accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
    actorUid: string;
  }) {
    const normalBalance = ['ASSET', 'EXPENSE'].includes(input.accountType) ? 'DEBIT' : 'CREDIT';
    const accountId = newId('coa');
    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_coa_accounts (account_id, tenant_id, client_id, account_code, account_name, account_type, normal_balance)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [accountId, input.tenantId, input.clientId, input.accountCode.trim(), input.accountName.trim(), input.accountType, normalBalance],
      );
      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'ACCOUNTING',
        action: 'COA_ACCOUNT_CREATED',
        actorUid: input.actorUid,
        clientId: input.clientId,
        targetId: accountId,
        details: { accountCode: input.accountCode, accountType: input.accountType },
      });
    });
    return { accountId, accountCode: input.accountCode, accountName: input.accountName, accountType: input.accountType, normalBalance };
  }

  async postJournalEntry(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    entryDate: string;
    memo: string;
    sourceRef?: string;
    actorUid: string;
    actorRole: string;
    lines: JournalLineInput[];
  }) {
    if (!Array.isArray(input.lines) || input.lines.length < 2) {
      throw Object.assign(new Error('Journal entries require at least two balancing lines.'), { code: 'JOURNAL_LINES_REQUIRED', status: 400 });
    }
    if (!input.memo || input.memo.trim().length < 3) {
      throw Object.assign(new Error('Journal entry memo is required.'), { code: 'JOURNAL_MEMO_REQUIRED', status: 400 });
    }

    let totalDebitCents = 0;
    let totalCreditCents = 0;
    const normalizedLines = input.lines.map((line, index) => {
      const debitCents = toCents(line.debitAmount || 0);
      const creditCents = toCents(line.creditAmount || 0);
      if (debitCents < 0 || creditCents < 0) {
        throw Object.assign(new Error('Journal line amounts cannot be negative.'), { code: 'NEGATIVE_AMOUNT_PROHIBITED', status: 400 });
      }
      if ((debitCents > 0 && creditCents > 0) || (debitCents === 0 && creditCents === 0)) {
        throw Object.assign(new Error(`Line ${index + 1} must carry either a positive debit OR a positive credit.`), { code: 'INVALID_JOURNAL_LINE', status: 400 });
      }
      totalDebitCents += debitCents;
      totalCreditCents += creditCents;
      return {
        lineNo: index + 1,
        accountId: line.accountId,
        debitCents,
        creditCents,
        description: (line.description || '').trim(),
      };
    });

    if (totalDebitCents === 0 || totalDebitCents !== totalCreditCents) {
      throw Object.assign(
        new Error(`Double-entry imbalance: debits (${fromCents(totalDebitCents)}) must equal credits (${fromCents(totalCreditCents)}).`),
        { code: 'UNBALANCED_JOURNAL_ENTRY', status: 400 },
      );
    }

    const periodKey = input.entryDate.slice(0, 7); // YYYY-MM

    return this.db.withTransaction(async (tx) => {
      // The first booking opens the month. Two of them at once must meet the same row, and so must a person who closes it.
      await tx.query(
        `INSERT INTO taxguard_accounting_periods (period_id, tenant_id, client_id, tax_year, period_key, status)
         VALUES ($1, $2, $3, $4, $5, 'OPEN') ON CONFLICT (tenant_id, client_id, tax_year, period_key) DO NOTHING`,
        [newId('per'), input.tenantId, input.clientId, input.taxYear, periodKey],
      );
      // Check period status
      const periodRes = await tx.query<{ status: string }>(
        `SELECT status FROM taxguard_accounting_periods
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND period_key = $4 FOR SHARE`,
        [input.tenantId, input.clientId, input.taxYear, periodKey],
      );
      if (periodRes.rows[0] && ['CLOSED', 'LOCKED'].includes(periodRes.rows[0].status)) {
        throw Object.assign(
          new Error(`Accounting period ${periodKey} is ${periodRes.rows[0].status}. Reopen the period before posting.`),
          { code: 'ACCOUNTING_PERIOD_CLOSED', status: 409 },
        );
      }
      // Verify all account IDs belong to client & tenant
      const accountIds = [...new Set(normalizedLines.map((l) => l.accountId))];
      const acctRes = await tx.query<{ account_id: string }>(
        `SELECT account_id FROM taxguard_coa_accounts
         WHERE tenant_id = $1 AND client_id = $2 AND account_id = ANY($3::text[])`,
        [input.tenantId, input.clientId, accountIds],
      );
      if (acctRes.rows.length !== accountIds.length) {
        throw Object.assign(new Error('One or more Chart of Accounts references do not exist for this client.'), { code: 'INVALID_ACCOUNT_REF', status: 400 });
      }

      const entryId = newId('je');
      await tx.query(
        `INSERT INTO taxguard_journal_entries (
           entry_id, tenant_id, client_id, tax_year, period_key, entry_date, memo, source_ref, status,
           total_debits, total_credits, posted_by, prepared_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'DRAFT', $9, $10, $11, $11)`,
        [
          entryId,
          input.tenantId,
          input.clientId,
          input.taxYear,
          periodKey,
          input.entryDate,
          input.memo.trim(),
          input.sourceRef ?? null,
          fromCents(totalDebitCents),
          fromCents(totalCreditCents),
          input.actorUid,
        ],
      );

      for (const line of normalizedLines) {
        await tx.query(
          `INSERT INTO taxguard_journal_lines (line_id, entry_id, line_no, account_id, debit_amount, credit_amount, description)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            newId('jel'),
            entryId,
            line.lineNo,
            line.accountId,
            fromCents(line.debitCents),
            fromCents(line.creditCents),
            line.description || null,
          ],
        );
      }

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'ACCOUNTING',
        action: 'JOURNAL_ENTRY_DRAFTED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: entryId,
        details: { taxYear: input.taxYear, periodKey, total: fromCents(totalDebitCents), lineCount: normalizedLines.length },
      });

      return {
        entryId,
        periodKey,
        entryDate: input.entryDate,
        memo: input.memo.trim(),
        status: 'DRAFT',
        preparedBy: input.actorUid,
        totalDebits: fromCents(totalDebitCents),
        totalCredits: fromCents(totalCreditCents),
        lines: normalizedLines.map((l) => ({
          lineNo: l.lineNo,
          accountId: l.accountId,
          debitAmount: fromCents(l.debitCents),
          creditAmount: fromCents(l.creditCents),
          description: l.description,
        })),
      };
    });
  }

  async reverseJournalEntry(input: {
    tenantId: string;
    clientId: string;
    entryId: string;
    reason: string;
    actorUid: string;
    actorRole: string;
  }) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw Object.assign(new Error('Reversal reason of at least 5 characters is required.'), { code: 'REASON_REQUIRED', status: 400 });
    }
    if (!isReviewerRole(input.actorRole)) throw refuse('Only a reviewer can reverse a posted entry.', 'REVIEWER_REQUIRED', 403);
    return this.db.withTransaction(async (tx) => {
      const origRes = await tx.query<{
        entry_id: string;
        tax_year: number;
        period_key: string;
        entry_date: string;
        memo: string;
        status: string;
        total_debits: string;
      }>(
        `SELECT entry_id, tax_year, period_key, entry_date, memo, status, total_debits
         FROM taxguard_journal_entries
         WHERE tenant_id = $1 AND client_id = $2 AND entry_id = $3
         FOR UPDATE`,
        [input.tenantId, input.clientId, input.entryId],
      );
      if (origRes.rows.length === 0) {
        throw Object.assign(new Error('Journal entry not found.'), { code: 'ENTRY_NOT_FOUND', status: 404 });
      }
      const orig = origRes.rows[0];
      if (orig.status === 'REVERSED') {
        throw Object.assign(new Error('Journal entry has already been reversed.'), { code: 'ALREADY_REVERSED', status: 409 });
      }
      if (orig.status !== 'POSTED') throw refuse('Only a posted entry can be reversed; discard a draft instead.', 'ENTRY_NOT_POSTED', 409);
      const period = await tx.query<{ status: string }>(
        `SELECT status FROM taxguard_accounting_periods
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND period_key = $4 FOR SHARE`,
        [input.tenantId, input.clientId, orig.tax_year, orig.period_key],
      );
      if (period.rows[0] && period.rows[0].status !== 'OPEN') {
        throw Object.assign(new Error(`Accounting period ${orig.period_key} is ${period.rows[0].status}. Reopen the period before reversing.`),
          { code: 'ACCOUNTING_PERIOD_CLOSED', status: 409 });
      }

      const linesRes = await tx.query<{
        account_id: string;
        debit_amount: string;
        credit_amount: string;
        description: string | null;
      }>(
        `SELECT account_id, debit_amount, credit_amount, description
         FROM taxguard_journal_lines WHERE entry_id = $1 ORDER BY line_no ASC`,
        [input.entryId],
      );

      const reversalId = newId('je');
      await tx.query(
        `INSERT INTO taxguard_journal_entries (
           entry_id, tenant_id, client_id, tax_year, period_key, entry_date, memo, source_ref, status,
           total_debits, total_credits, posted_by, prepared_by, reversed_entry_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'POSTED', $9, $9, $10, $10, $11)`,
        [
          reversalId,
          input.tenantId,
          input.clientId,
          orig.tax_year,
          orig.period_key,
          new Date().toISOString().slice(0, 10),
          `REVERSAL of ${orig.entry_id}: ${input.reason.trim()}`,
          `REV:${orig.entry_id}`,
          orig.total_debits,
          input.actorUid,
          orig.entry_id,
        ],
      );

      for (let i = 0; i < linesRes.rows.length; i++) {
        const line = linesRes.rows[i];
        await tx.query(
          `INSERT INTO taxguard_journal_lines (line_id, entry_id, line_no, account_id, debit_amount, credit_amount, description)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            newId('jel'),
            reversalId,
            i + 1,
            line.account_id,
            line.credit_amount,
            line.debit_amount,
            `Reversal: ${line.description || ''}`.trim(),
          ],
        );
      }

      await tx.query(
        `UPDATE taxguard_journal_entries SET status = 'REVERSED', row_version = row_version + 1 WHERE entry_id = $1`,
        [input.entryId],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'ACCOUNTING',
        action: 'JOURNAL_ENTRY_REVERSED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: input.entryId,
        details: { reversalId, reason: input.reason.trim() },
      });

      return { reversedEntryId: input.entryId, reversalEntryId: reversalId, status: 'REVERSED' };
    });
  }

  async getTrialBalanceAndStatements(tenantId: string, clientId: string, taxYear: number) {
    const res = await this.db.query<{
      account_id: string;
      account_code: string;
      account_name: string;
      account_type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
      normal_balance: 'DEBIT' | 'CREDIT';
      total_debit: string;
      total_credit: string;
    }>(
      `SELECT a.account_id, a.account_code, a.account_name, a.account_type, a.normal_balance,
              COALESCE(SUM(CASE WHEN e.status IN ('POSTED','REVERSED') THEN l.debit_amount ELSE 0 END), 0)::text AS total_debit,
              COALESCE(SUM(CASE WHEN e.status IN ('POSTED','REVERSED') THEN l.credit_amount ELSE 0 END), 0)::text AS total_credit
       FROM taxguard_coa_accounts a
       LEFT JOIN taxguard_journal_lines l ON l.account_id = a.account_id
       LEFT JOIN taxguard_journal_entries e ON e.entry_id = l.entry_id AND e.tax_year = $3
       WHERE a.tenant_id = $1 AND a.client_id = $2
       GROUP BY a.account_id, a.account_code, a.account_name, a.account_type, a.normal_balance
       ORDER BY a.account_code ASC`,
      [tenantId, clientId, taxYear],
    );

    let tbDebitsCents = 0;
    let tbCreditsCents = 0;
    let revenueCents = 0;
    let expenseCents = 0;
    let assetCents = 0;
    let liabilityCents = 0;
    let equityCents = 0;

    const rows = res.rows.map((r) => {
      const debCents = toCents(r.total_debit);
      const credCents = toCents(r.total_credit);
      tbDebitsCents += debCents;
      tbCreditsCents += credCents;
      const netDebitCents = debCents - credCents;
      const netCreditCents = credCents - debCents;
      const balanceCents = r.normal_balance === 'DEBIT' ? netDebitCents : netCreditCents;

      if (r.account_type === 'REVENUE') revenueCents += netCreditCents;
      if (r.account_type === 'EXPENSE') expenseCents += netDebitCents;
      if (r.account_type === 'ASSET') assetCents += netDebitCents;
      if (r.account_type === 'LIABILITY') liabilityCents += netCreditCents;
      if (r.account_type === 'EQUITY') equityCents += netCreditCents;

      return {
        accountId: r.account_id,
        accountCode: r.account_code,
        accountName: r.account_name,
        accountType: r.account_type,
        normalBalance: r.normal_balance,
        debitTotal: fromCents(debCents),
        creditTotal: fromCents(credCents),
        balance: fromCents(balanceCents),
      };
    });

    const netIncomeCents = revenueCents - expenseCents;
    const totalEquityWithNetIncome = equityCents + netIncomeCents;

    return {
      taxYear,
      balanced: tbDebitsCents === tbCreditsCents,
      trialBalance: {
        totalDebits: fromCents(tbDebitsCents),
        totalCredits: fromCents(tbCreditsCents),
        accounts: rows,
      },
      profitAndLoss: {
        totalRevenue: fromCents(revenueCents),
        totalExpenses: fromCents(expenseCents),
        netIncome: fromCents(netIncomeCents),
      },
      balanceSheet: {
        totalAssets: fromCents(assetCents),
        totalLiabilities: fromCents(liabilityCents),
        totalEquity: fromCents(totalEquityWithNetIncome),
        balanced: assetCents === liabilityCents + totalEquityWithNetIncome,
      },
    };
  }

  async listJournalEntries(tenantId: string, clientId: string, taxYear: number) {
    const entries = await this.db.query(
      `SELECT entry_id AS "entryId", tax_year AS "taxYear", period_key AS "periodKey",
              entry_date AS "entryDate", memo, source_ref AS "sourceRef", status,
              total_debits::text AS "totalDebits", total_credits::text AS "totalCredits",
              prepared_by AS "preparedBy", posted_by AS "postedBy", posted_at AS "postedAt", reversed_entry_id AS "reversedEntryId"
       FROM taxguard_journal_entries
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY entry_date DESC, created_at DESC`,
      [tenantId, clientId, taxYear],
    );
    return entries.rows;
  }

  async listPeriods(tenantId: string, clientId: string, taxYear: number) {
    const res = await this.db.query(
      `SELECT period_id AS "periodId", tax_year AS "taxYear", period_key AS "periodKey",
              status, closed_by AS "closedBy", closed_at AS "closedAt", reopen_reason AS "reopenReason",
              row_version AS "rowVersion"
       FROM taxguard_accounting_periods
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY period_key ASC`,
      [tenantId, clientId, taxYear],
    );
    return res.rows;
  }

  async setPeriodStatus(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    periodKey: string;
    action: 'close' | 'lock' | 'reopen';
    reason?: string;
    actorUid: string;
    actorRole: string;
  }) {
    if (input.action === 'reopen' && (!input.reason || input.reason.trim().length < 5)) {
      throw Object.assign(new Error('Reopening a closed period requires a reason of at least 5 characters.'), { code: 'REASON_REQUIRED', status: 400 });
    }
    if (!['close', 'lock', 'reopen'].includes(input.action) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.periodKey)) {
      throw Object.assign(new Error('Unknown period action.'), { code: 'INVALID_PERIOD_ACTION', status: 400 });
    }
    const nextStatus = input.action === 'close' ? 'CLOSED' : input.action === 'lock' ? 'LOCKED' : 'OPEN';
    return this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_accounting_periods (period_id, tenant_id, client_id, tax_year, period_key, status)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, client_id, tax_year, period_key)
         DO UPDATE SET
           status = $6,
           closed_by = CASE WHEN $6 IN ('CLOSED','LOCKED') THEN $7 ELSE NULL END,
           closed_at = CASE WHEN $6 IN ('CLOSED','LOCKED') THEN NOW() ELSE NULL END,
           reopen_reason = CASE WHEN $6 = 'OPEN' THEN $8 ELSE taxguard_accounting_periods.reopen_reason END,
           row_version = taxguard_accounting_periods.row_version + 1`,
        [newId('per'), input.tenantId, input.clientId, input.taxYear, input.periodKey, nextStatus, input.actorUid, input.reason?.trim() || null],
      );
      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'ACCOUNTING',
        action: `PERIOD_${nextStatus}`,
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        details: { taxYear: input.taxYear, periodKey: input.periodKey, reason: input.reason ?? null },
      });
      return { periodKey: input.periodKey, taxYear: input.taxYear, status: nextStatus };
    });
  }

  async createOrFinalizeReconciliation(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    engagementId?: string;
    category: string;
    accountId?: string;
    statementBalance: number;
    bookBalance: number;
    notes?: string;
    finalize?: boolean;
    actorUid: string;
    actorRole: string;
  }) {
    const stmtCents = toCents(input.statementBalance);
    const bookCents = toCents(input.bookBalance);
    const varianceCents = bookCents - stmtCents;
    const isBalanced = varianceCents === 0;
    if (input.finalize) {
      throw refuse('A second person finalizes a reconciliation after it is recorded.', 'SECOND_PERSON_REQUIRED', 409);
    }
    const status = isBalanced ? 'BALANCED' : 'VARIANCE_DETECTED';

    if (input.finalize && !isBalanced) {
      throw Object.assign(
        new Error(`Cannot finalize reconciliation with non-zero variance ($${fromCents(varianceCents)}).`),
        { code: 'RECONCILIATION_VARIANCE_OPEN', status: 409 },
      );
    }

    const reconciliationId = newId('rec');
    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_reconciliations (
           reconciliation_id, tenant_id, client_id, engagement_id, tax_year, category, account_id,
           source_total, recorded_total, statement_balance, book_balance, variance, status,
           notes, reconciled_by, finalized_by, finalized_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          reconciliationId,
          input.tenantId,
          input.clientId,
          input.engagementId ?? `eng_${input.taxYear}_${input.clientId}`,
          input.taxYear,
          input.category.trim(),
          input.accountId ?? null,
          fromCents(stmtCents),
          fromCents(bookCents),
          fromCents(varianceCents),
          status,
          input.notes?.trim() || null,
          input.actorUid,
          null,
          null,
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'RECONCILIATION',
        action: 'RECONCILIATION_RECORDED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: reconciliationId,
        details: { category: input.category, variance: fromCents(varianceCents), status },
      });
    });

    return {
      reconciliationId,
      category: input.category,
      sourceTotal: Number(fromCents(stmtCents)),
      recordedTotal: Number(fromCents(bookCents)),
      statementBalance: Number(fromCents(stmtCents)),
      bookBalance: Number(fromCents(bookCents)),
      variance: Number(fromCents(varianceCents)),
      status,
      notes: input.notes?.trim() || undefined,
    };
  }

  /** A second person, with a reviewer role, posts a draft entry into the books. */
  async approveJournalEntry(input: { tenantId: string; clientId: string; entryId: string; actorUid: string; actorRole: string }) {
    if (!isReviewerRole(input.actorRole)) throw refuse('Only a reviewer can post a journal entry.', 'REVIEWER_REQUIRED', 403);
    return this.db.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ status: string; prepared_by: string | null; posted_by: string; tax_year: number; period_key: string; total_debits: string }>(
        `SELECT status, prepared_by, posted_by, tax_year, period_key, total_debits::text FROM taxguard_journal_entries
         WHERE tenant_id = $1 AND client_id = $2 AND entry_id = $3 FOR UPDATE`, [input.tenantId, input.clientId, input.entryId]);
      const entry = rows[0];
      if (!entry) throw refuse('Journal entry not found.', 'ENTRY_NOT_FOUND', 404);
      if (entry.status !== 'DRAFT') throw refuse('Only a draft entry can be approved.', 'ENTRY_NOT_DRAFT', 409);
      if ((entry.prepared_by ?? entry.posted_by) === input.actorUid) {
        throw refuse('The person who entered the entry cannot post it.', 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', 403);
      }
      const period = await tx.query<{ status: string }>(
        `SELECT status FROM taxguard_accounting_periods WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND period_key = $4 FOR SHARE`,
        [input.tenantId, input.clientId, entry.tax_year, entry.period_key]);
      if (period.rows[0] && period.rows[0].status !== 'OPEN') {
        throw refuse(`Accounting period ${entry.period_key} is ${period.rows[0].status}.`, 'ACCOUNTING_PERIOD_CLOSED', 409);
      }
      await tx.query(
        `UPDATE taxguard_journal_entries SET status = 'POSTED', prepared_by = COALESCE(prepared_by, posted_by), posted_by = $2,
           posted_at = NOW(), row_version = row_version + 1 WHERE entry_id = $1`, [input.entryId, input.actorUid]);
      await appendAuditLog(tx, { tenantId: input.tenantId, category: 'ACCOUNTING', action: 'JOURNAL_ENTRY_POSTED', actorUid: input.actorUid,
        actorRole: input.actorRole, clientId: input.clientId, targetId: input.entryId,
        details: { preparedBy: entry.prepared_by ?? entry.posted_by, total: entry.total_debits } });
      return { entryId: input.entryId, status: 'POSTED', preparedBy: entry.prepared_by ?? entry.posted_by, postedBy: input.actorUid };
    });
  }

  /** Removes a draft that never reached the books; its content stays in the audit log. */
  async discardDraftEntry(input: { tenantId: string; clientId: string; entryId: string; reason: string; actorUid: string; actorRole: string }) {
    if (!input.reason || input.reason.trim().length < 5) throw refuse('A reason of at least 5 characters is required.', 'REASON_REQUIRED', 400);
    return this.db.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ status: string; prepared_by: string | null; memo: string; entry_date: string; total_debits: string }>(
        `SELECT status, prepared_by, memo, entry_date, total_debits::text FROM taxguard_journal_entries
         WHERE tenant_id = $1 AND client_id = $2 AND entry_id = $3 FOR UPDATE`, [input.tenantId, input.clientId, input.entryId]);
      const entry = rows[0];
      if (!entry) throw refuse('Journal entry not found.', 'ENTRY_NOT_FOUND', 404);
      if (entry.status !== 'DRAFT') throw refuse('Only a draft entry can be discarded.', 'ENTRY_NOT_DRAFT', 409);
      if (entry.prepared_by !== input.actorUid && !isReviewerRole(input.actorRole)) {
        throw refuse('Only the person who entered the draft or a reviewer can discard it.', 'REVIEWER_REQUIRED', 403);
      }
      const lines = await tx.query('SELECT account_id, debit_amount::text, credit_amount::text FROM taxguard_journal_lines WHERE entry_id = $1 ORDER BY line_no', [input.entryId]);
      await tx.query('DELETE FROM taxguard_journal_entries WHERE entry_id = $1', [input.entryId]);
      await appendAuditLog(tx, { tenantId: input.tenantId, category: 'ACCOUNTING', action: 'JOURNAL_DRAFT_DISCARDED', actorUid: input.actorUid,
        actorRole: input.actorRole, clientId: input.clientId, targetId: input.entryId,
        details: { reason: input.reason.trim(), memo: entry.memo, entryDate: entry.entry_date, total: entry.total_debits, preparedBy: entry.prepared_by, lines: lines.rows } });
      return { entryId: input.entryId, status: 'DISCARDED' };
    });
  }

  /** A second person finalizes a balanced reconciliation. */
  async finalizeReconciliation(input: { tenantId: string; clientId: string; reconciliationId: string; actorUid: string; actorRole: string }) {
    return this.db.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ status: string; reconciled_by: string | null; variance: string }>(
        `SELECT status, reconciled_by, variance::text FROM taxguard_reconciliations
         WHERE tenant_id = $1 AND client_id = $2 AND reconciliation_id = $3 FOR UPDATE`, [input.tenantId, input.clientId, input.reconciliationId]);
      const rec = rows[0];
      if (!rec) throw refuse('Reconciliation not found.', 'RECONCILIATION_NOT_FOUND', 404);
      if (rec.status === 'FINALIZED') throw refuse('The reconciliation is already finalized.', 'RECONCILIATION_FINALIZED', 409);
      if (toCents(rec.variance) !== 0) throw refuse('Cannot finalize a reconciliation with a variance.', 'RECONCILIATION_VARIANCE_OPEN', 409);
      if (!rec.reconciled_by || rec.reconciled_by === input.actorUid) {
        throw refuse('The person who recorded the reconciliation cannot finalize it.', 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', 403);
      }
      await tx.query(
        `UPDATE taxguard_reconciliations SET status = 'FINALIZED', finalized_by = $2, finalized_at = NOW(), row_version = row_version + 1
         WHERE reconciliation_id = $1`, [input.reconciliationId, input.actorUid]);
      await appendAuditLog(tx, { tenantId: input.tenantId, category: 'RECONCILIATION', action: 'RECONCILIATION_FINALIZED', actorUid: input.actorUid,
        actorRole: input.actorRole, clientId: input.clientId, targetId: input.reconciliationId, details: { reconciledBy: rec.reconciled_by } });
      return { reconciliationId: input.reconciliationId, status: 'FINALIZED', finalizedBy: input.actorUid };
    });
  }
}
