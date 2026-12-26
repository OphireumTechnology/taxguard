import { shareOfCents, toWholeCents } from '../exactCents';
import { wholeCents } from '../taxguard/bookkeeping/reportMoney';
import type { Request, Router } from 'express';
import { createSafeRouter, sendRouteError, taxYearFrom } from '../middleware/routeSafety';
import type { DbClient } from '../db/postgres';
import { requiredAmount, requiredBoolean, requiredText } from './professionalInput';
import {
  assertClientAccess,
  requireAuth,
  requireReviewer,
  requireStaff,
} from '../middleware/authMiddleware';
import { LedgerService, fromCents, toCents } from '../accounting/ledgerService';
import { appendAuditLog, executeIdempotent } from '../audit/auditService';
import { isReviewerRole, newId, sanitizeText } from '../security/authSecurity';
import { assignedClientFilter, scopeUid } from '../security/clientScope';
import type { DbTransaction } from '../db/postgres';

const OPEN_INVOICE = ['ISSUED', 'PARTIALLY_PAID', 'PAST_DUE'];
const refuse = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

export function createAccountingAndBillingRouter(db: DbClient): Router {
  const router = createSafeRouter();
  const ledger = new LedgerService(db);
  const authGuard = requireAuth(db);
  const staffGuard = requireStaff(db);
  const reviewerGuard = requireReviewer(db);

  // ===========================================================================
  // Double-Entry Accounting Routes (/api/accounting/* & /api/bookkeeping/*)
  // ===========================================================================
  router.get('/accounting/clients/:clientId/coa', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const accounts = await ledger.listChartOfAccounts(req.postgresAuth!.tenantId, req.params.clientId);
    res.json({ items: accounts });
  });

  router.post('/accounting/clients/:clientId/coa', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const created = await ledger.createAccount({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        accountCode: sanitizeText(req.body?.accountCode, 20),
        accountName: sanitizeText(req.body?.accountName, 120),
        accountType: req.body?.accountType,
        actorUid: req.postgresAuth!.identityId,
      });
      res.status(201).json(created);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get('/accounting/clients/:clientId/journal-entries', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const items = await ledger.listJournalEntries(req.postgresAuth!.tenantId, req.params.clientId, taxYear);
    res.json({ items });
  });

  router.post('/accounting/clients/:clientId/journal-entries', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const entry = await ledger.postJournalEntry({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        taxYear: taxYearFrom(req.body?.taxYear),
        entryDate: sanitizeText(req.body?.entryDate || new Date().toISOString().slice(0, 10), 10),
        memo: sanitizeText(req.body?.memo, 500),
        sourceRef: req.body?.sourceRef ? sanitizeText(req.body.sourceRef, 120) : undefined,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        lines: req.body?.lines || [],
      });
      res.status(201).json(entry);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  // A second person posts or discards a draft; reconciliations are finalized the same way.
  const secondPerson = (path: string, run: (req: any) => Promise<unknown>) =>
    router.post(path, authGuard, staffGuard, async (req, res) => {
      if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
      try { res.json(await run(req)); } catch (err: any) { sendRouteError(res, err); }
    });
  const actor = (req: any) => ({ tenantId: req.postgresAuth!.tenantId, clientId: req.params.clientId, actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role });
  secondPerson('/accounting/clients/:clientId/journal-entries/:entryId/approve', (req) => ledger.approveJournalEntry({ ...actor(req), entryId: req.params.entryId }));
  secondPerson('/accounting/clients/:clientId/journal-entries/:entryId/discard', (req) =>
    ledger.discardDraftEntry({ ...actor(req), entryId: req.params.entryId, reason: sanitizeText(req.body?.reason, 500) }));
  secondPerson('/accounting/clients/:clientId/reconciliations/:reconciliationId/finalize', (req) =>
    ledger.finalizeReconciliation({ ...actor(req), reconciliationId: req.params.reconciliationId }));

  router.post('/accounting/clients/:clientId/journal-entries/:entryId/reverse', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const rev = await ledger.reverseJournalEntry({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        entryId: req.params.entryId,
        reason: sanitizeText(req.body?.reason, 500),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(rev);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get('/accounting/clients/:clientId/statements', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const statements = await ledger.getTrialBalanceAndStatements(req.postgresAuth!.tenantId, req.params.clientId, taxYear);
    res.json(statements);
  });

  router.get('/accounting/clients/:clientId/periods', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const items = await ledger.listPeriods(req.postgresAuth!.tenantId, req.params.clientId, taxYear);
    res.json({ items });
  });

  router.post('/accounting/clients/:clientId/periods/:periodKey/status', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const updated = await ledger.setPeriodStatus({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        taxYear: taxYearFrom(req.body?.taxYear),
        periodKey: req.params.periodKey,
        action: req.body?.action,
        reason: req.body?.reason,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.json(updated);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get('/accounting/clients/:clientId/reconciliations', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const rows = await db.query(
      `SELECT reconciliation_id AS "reconciliationId", category, account_id AS "accountId",
              statement_balance::float8 AS "statementBalance", book_balance::float8 AS "bookBalance",
              variance::float8 AS variance, status, notes, finalized_at::text AS "finalizedAt"
       FROM taxguard_reconciliations
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId, taxYear],
    );
    res.json({ items: rows.rows });
  });

  router.post('/accounting/clients/:clientId/reconciliations', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const taxYear = taxYearFrom(req.body?.taxYear);
      const rec = await ledger.createOrFinalizeReconciliation({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        taxYear,
        engagementId: req.body?.engagementId || `eng_${taxYear}_${req.params.clientId}`,
        category: requiredText(req.body?.category, 'category', 100),
        accountId: req.body?.accountId,
        statementBalance: requiredAmount(req.body?.statementBalance, 'statement balance'),
        bookBalance: requiredAmount(req.body?.bookBalance, 'book balance'),
        notes: req.body?.notes,
        finalize: Boolean(req.body?.finalize),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(rec);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.post('/bookkeeping/sync/write-authorize/client', authGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    // Consent to write into the client's books is the client's own; staff record the later steps.
    if (req.postgresAuth!.role !== 'client') return res.status(403).json({ code: 'CLIENT_CONSENT_REQUIRED' });
    const provider = requiredText(req.body?.provider, 'provider', 40).toUpperCase();
    const authorize = requiredBoolean(req.body?.authorize, 'authorization decision');
    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_sync_authorizations (auth_id, tenant_id, client_id, provider, read_connected, write_authorized, authorized_by, authorized_at)
         VALUES ($1, $2, $3, $4, TRUE, $5, $6, NOW())
         ON CONFLICT (tenant_id, client_id, provider)
         DO UPDATE SET write_authorized = $5, authorized_by = $6, authorized_at = NOW(), revoked_at = CASE WHEN $5 = FALSE THEN NOW() ELSE NULL END`,
        [newId('sync'), req.postgresAuth!.tenantId, clientId, provider, authorize, req.postgresAuth!.identityId],
      );
      await appendAuditLog(tx, {
        tenantId: req.postgresAuth!.tenantId,
        category: 'ACCOUNTING',
        action: authorize ? 'BOOKKEEPING_WRITE_AUTHORIZED' : 'BOOKKEEPING_WRITE_REVOKED',
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        clientId,
        details: { provider },
      });
    });
    res.json({ provider, writeAuthorized: authorize });
  });

  // ===========================================================================
  // Billing & Invoicing Routes (/api/billing/*)
  // ===========================================================================
  interface InvoiceKey { tenantId: string; clientId: string | null; invoiceId: string }

  /** Locks the invoice. It is only found through the firm and client it belongs to. */
  async function lockInvoice(tx: DbTransaction, key: InvoiceKey) {
    const found = await tx.query<{ status: string; row_version: number; created_by: string; total: string; amount_paid: string; balance_due: string }>(
      `SELECT status, row_version, created_by, total::text, amount_paid::text, balance_due::text
       FROM taxguard_invoices WHERE invoice_id = $1 AND tenant_id = $2 AND client_id = $3 FOR UPDATE`,
      [key.invoiceId, key.tenantId, key.clientId],
    );
    if (!found.rows.length) throw refuse(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    return found.rows[0];
  }

  const INVOICE_STEPS: Record<string, { from: string[]; to: string }> = {
    submit: { from: ['DRAFT'], to: 'PENDING_APPROVAL' },
    approve: { from: ['PENDING_APPROVAL'], to: 'ISSUED' },
    return: { from: ['PENDING_APPROVAL'], to: 'DRAFT' },
    void: { from: ['DRAFT', 'PENDING_APPROVAL', 'ISSUED'], to: 'VOID' },
  };

  async function transitionInvoice(key: InvoiceKey, actor: { uid: string; role: string }, body: Record<string, unknown>) {
    const action = String(body?.action || '');
    const step = Object.hasOwn(INVOICE_STEPS, action) ? INVOICE_STEPS[action] : undefined;
    if (!step) throw refuse(400, 'INVALID_INVOICE_ACTION', 'Unknown invoice action.');
    const note = body.note ? sanitizeText(body.note, 500) : '';
    if (action === 'return' && note.length < 5) throw refuse(400, 'REASON_REQUIRED', 'Return note required.');
    if (action !== 'submit' && !isReviewerRole(actor.role)) throw refuse(403, 'REVIEWER_ROLE_REQUIRED', 'Reviewer authorization required.');
    await db.withTransaction(async (tx) => {
      const inv = await lockInvoice(tx, key);
      if (body.rowVersion !== undefined && inv.row_version !== Number(body.rowVersion)) {
        throw refuse(409, 'ROW_VERSION_CONFLICT', 'Invoice modified concurrently.');
      }
      if (!step.from.includes(inv.status)) throw refuse(409, 'INVALID_INVOICE_STATE', `Invoice is ${inv.status}.`);
      if (action === 'approve' && inv.created_by === actor.uid) {
        throw refuse(403, 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', 'The author of an invoice cannot approve it.');
      }
      if (action === 'submit' && toCents(inv.total) <= 0) throw refuse(409, 'INVOICE_EMPTY', 'Add at least one charge first.');
      if (action === 'void' && toCents(inv.amount_paid) > 0) throw refuse(409, 'INVOICE_HAS_PAYMENTS', 'Refund payments before voiding.');
      await tx.query(
        `UPDATE taxguard_invoices SET status = $2, review_note = COALESCE($3, review_note), row_version = row_version + 1, updated_at = NOW()
         WHERE invoice_id = $1`, [key.invoiceId, step.to, note || null]);
      await appendAuditLog(tx, { tenantId: key.tenantId, category: 'BILLING', action: `INVOICE_${action}`, actorUid: actor.uid,
        actorRole: actor.role, clientId: key.clientId, targetId: key.invoiceId, details: { from: inv.status, to: step.to } });
    });
    return loadInvoiceFull(key);
  }

  async function settlePayment(key: InvoiceKey, actor: { uid: string; role: string }, amountCents: number, method: string, status: string) {
    await db.withTransaction(async (tx) => {
      const inv = await lockInvoice(tx, key);
      if (!OPEN_INVOICE.includes(inv.status)) throw refuse(409, 'INVOICE_NOT_PAYABLE', `Invoice is ${inv.status}.`);
      const balance = toCents(inv.balance_due);
      if (amountCents > balance) throw refuse(409, 'PAYMENT_EXCEEDS_BALANCE', `Payment exceeds the balance of $${fromCents(balance)}.`);
      const paymentId = newId('pay');
      await tx.query(
        `INSERT INTO taxguard_invoice_payments (payment_id, invoice_id, tenant_id, client_id, amount, method, status, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [paymentId, key.invoiceId, key.tenantId, key.clientId, fromCents(amountCents), method, status, actor.uid]);
      await tx.query(
        `UPDATE taxguard_invoices SET amount_paid = amount_paid + $2::numeric, balance_due = balance_due - $2::numeric,
           status = CASE WHEN balance_due = $2::numeric THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
           row_version = row_version + 1, updated_at = NOW() WHERE invoice_id = $1`,
        [key.invoiceId, fromCents(amountCents)]);
      await appendAuditLog(tx, { tenantId: key.tenantId, category: 'BILLING', action: 'PAYMENT_RECORDED', actorUid: actor.uid,
        actorRole: actor.role, clientId: key.clientId, targetId: paymentId, details: { invoiceId: key.invoiceId, amount: fromCents(amountCents), method, status } });
    });
    return loadInvoiceFull(key);
  }

  async function loadInvoiceFull({ tenantId, clientId, invoiceId }: InvoiceKey) {
    const invRes = await db.query<{
      invoice_id: string;
      invoice_number: string;
      client_id: string;
      issue_date: string;
      due_date: string;
      total: string;
      amount_paid: string;
      balance_due: string;
      currency: string;
      status: string;
      review_note: string | null;
      row_version: number;
    }>(
      `SELECT invoice_id, invoice_number, client_id, issue_date, due_date, total::text,
              amount_paid::text, balance_due::text, currency, status, review_note, row_version
       FROM taxguard_invoices WHERE invoice_id = $1 AND tenant_id = $2 AND ($3::text IS NULL OR client_id = $3) LIMIT 1`,
      [invoiceId, tenantId, clientId],
    );
    if (invRes.rows.length === 0) return null;
    const inv = invRes.rows[0];
    const [lines, credits, payments] = await Promise.all([
      db.query(
        `SELECT line_no AS "lineNo", service_code AS "serviceCode", description,
                quantity::float8 AS quantity, unit_rate::text AS "unitRate", amount::text AS amount,
                rate_override_reason AS "rateOverrideReason"
         FROM taxguard_invoice_lines WHERE invoice_id = $1 ORDER BY line_no ASC`,
        [invoiceId],
      ),
      db.query(
        `SELECT credit_id AS "creditId", amount::text AS amount, requested_by AS "requestedBy",
                reason, status
         FROM taxguard_invoice_credits WHERE invoice_id = $1 ORDER BY created_at DESC`,
        [invoiceId],
      ),
      db.query(
        `SELECT payment_id AS "paymentId", amount::text AS amount, method, status,
                refunded_amount::text AS "refundedAmount"
         FROM taxguard_invoice_payments WHERE invoice_id = $1 ORDER BY created_at DESC`,
        [invoiceId],
      ),
    ]);
    return {
      invoiceId: inv.invoice_id,
      invoiceNumber: inv.invoice_number,
      clientId: inv.client_id,
      issueDate: inv.issue_date,
      dueDate: inv.due_date,
      total: inv.total,
      amountPaid: inv.amount_paid,
      balanceDue: inv.balance_due,
      currency: inv.currency,
      status: inv.status,
      reviewNote: inv.review_note ?? undefined,
      rowVersion: inv.row_version,
      lines: lines.rows,
      credits: credits.rows,
      payments: payments.rows,
    };
  }

  async function createDraft(req: Request, clientId: string) {
    const auth = req.postgresAuth!;
    const dueDate = sanitizeText(req.body?.dueDate || new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10), 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(dueDate))) throw refuse(400, 'INVALID_DUE_DATE', 'Due date must be YYYY-MM-DD.');
    const invoiceId = newId('inv');
    await db.withTransaction(async (tx) => {
      const seq = await tx.query<{ nextval: string }>(`SELECT nextval('taxguard_invoice_seq')::text AS nextval`);
      await tx.query(
        `INSERT INTO taxguard_invoices (invoice_id, invoice_number, tenant_id, client_id, issue_date, due_date, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7)`,
        [invoiceId, `INV-${seq.rows[0].nextval}`, auth.tenantId, clientId, new Date().toISOString().slice(0, 10), dueDate, auth.identityId]);
      await appendAuditLog(tx, { tenantId: auth.tenantId, category: 'BILLING', action: 'INVOICE_DRAFT_CREATED',
        actorUid: auth.identityId, actorRole: auth.role, clientId, targetId: invoiceId });
    });
    return loadInvoiceFull({ tenantId: auth.tenantId, clientId, invoiceId });
  }

  router.get('/billing/catalog', authGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT service_code AS "serviceCode", name, base_fee::text AS "baseFee", is_active AS "isActive"
       FROM taxguard_billing_catalog WHERE tenant_id = $1 ORDER BY service_code ASC`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ items: rows.rows });
  });

  router.get('/billing/aging', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query<{
      client_id: string;
      legal_name: string;
      total_due: string;
      open_invoices: string;
      not_due: string; d30: string; d60: string; d90: string; d90plus: string;
    }>(
      `SELECT i.client_id, c.legal_name, COALESCE(SUM(i.balance_due), 0)::text AS total_due, COUNT(*)::text AS open_invoices,
              COALESCE(SUM(i.balance_due) FILTER (WHERE CURRENT_DATE - i.due_date::date <= 0), 0)::text AS not_due,
              COALESCE(SUM(i.balance_due) FILTER (WHERE CURRENT_DATE - i.due_date::date BETWEEN 1 AND 30), 0)::text AS d30,
              COALESCE(SUM(i.balance_due) FILTER (WHERE CURRENT_DATE - i.due_date::date BETWEEN 31 AND 60), 0)::text AS d60,
              COALESCE(SUM(i.balance_due) FILTER (WHERE CURRENT_DATE - i.due_date::date BETWEEN 61 AND 90), 0)::text AS d90,
              COALESCE(SUM(i.balance_due) FILTER (WHERE CURRENT_DATE - i.due_date::date > 90), 0)::text AS d90plus
       FROM taxguard_invoices i
       JOIN taxguard_clients c ON c.client_id = i.client_id
       WHERE i.tenant_id = $1 AND i.status IN ('ISSUED','PARTIALLY_PAID','PAST_DUE') AND i.balance_due > 0
         AND ${assignedClientFilter('i.client_id', 2)}
       GROUP BY i.client_id, c.legal_name
       ORDER BY SUM(i.balance_due) DESC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    const pendingRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM taxguard_invoices WHERE tenant_id = $1 AND status = 'PENDING_APPROVAL'
         AND ${assignedClientFilter('client_id', 2)}`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    const clients = rows.rows.map((r) => ({
      clientId: r.client_id,
      clientName: r.legal_name,
      totalDue: r.total_due,
      current: r.not_due,
      days1to30: r.d30,
      days31to60: r.d60,
      days61to90: r.d90,
      over90: r.d90plus,
      openInvoices: Number(r.open_invoices),
    }));
    res.json({ clients, rows: clients, pendingApproval: Number(pendingRes.rows[0]?.cnt || 0) });
  });

  router.get('/billing/clients/:clientId/invoices', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const ids = await db.query<{ invoice_id: string }>(
      `SELECT invoice_id FROM taxguard_invoices WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    const items = [];
    for (const row of ids.rows) {
      const full = await loadInvoiceFull({ tenantId: req.postgresAuth!.tenantId, clientId: null, invoiceId: row.invoice_id });
      if (full) items.push(full);
    }
    res.json({ items });
  });

  router.get('/billing/invoices', authGuard, async (req, res) => {
    const isClient = req.postgresAuth!.role === 'client';
    const ids = await db.query<{ invoice_id: string }>(
      isClient
        ? `SELECT invoice_id FROM taxguard_invoices WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`
        : `SELECT invoice_id FROM taxguard_invoices WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} ORDER BY created_at DESC LIMIT 100`,
      [req.postgresAuth!.tenantId, isClient ? req.postgresAuth!.clientId : scopeUid(req.postgresAuth!)],
    );
    const items = [];
    for (const row of ids.rows) {
      const full = await loadInvoiceFull({ tenantId: req.postgresAuth!.tenantId, clientId: null, invoiceId: row.invoice_id });
      if (full) items.push(full);
    }
    res.json({ items });
  });

  router.post('/billing/clients/:clientId/invoices', authGuard, staffGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const idem = req.headers['idempotency-key'] as string | undefined;
    const outcome = await executeIdempotent(db, idem, { tenantId: req.postgresAuth!.tenantId, actorUid: req.postgresAuth!.identityId, scope: `inv:create:${clientId}`, request: req.body },
      async () => ({ status: 201, body: await createDraft(req, clientId) }));
    res.status(outcome.status).json(outcome.body);
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/lines', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const { serviceCode, quantity, unitRate, overrideReason } = req.body || {};
    const cat = await db.query<{ name: string; base_fee: string }>(
      `SELECT name, base_fee::text FROM taxguard_billing_catalog WHERE service_code = $1 AND tenant_id = $2 AND is_active LIMIT 1`,
      [serviceCode ?? null, req.postgresAuth!.tenantId],
    );
    if (cat.rows.length === 0) return res.status(400).json({ error: 'Unknown billing service code.' });
    const qty = quantity === undefined || quantity === null || quantity === '' ? 1 : Number(quantity);
    const rateCents = unitRate !== undefined && unitRate !== '' ? toCents(unitRate) : toCents(cat.rows[0].base_fee);
    if (unitRate !== undefined && unitRate !== '' && (!overrideReason || String(overrideReason).trim().length < 5)) {
      return res.status(400).json({ error: 'Rate override reason (min 5 chars) is required.' });
    }
    if (!Number.isFinite(qty) || qty <= 0 || rateCents < 0) return res.status(400).json({ error: 'Quantity and rate must be positive.', code: 'INVALID_LINE' });
    // The stored quantity has two decimals, so the amount is calculated from exactly that quantity.
    if (wholeCents(qty) === null) return res.status(400).json({ error: 'Quantity has at most two decimals.', code: 'INVALID_LINE' });
    const lineAmountCents = shareOfCents(toWholeCents(qty), rateCents, 100);

    await db.withTransaction(async (tx) => {
      const inv = await lockInvoice(tx, { tenantId: req.postgresAuth!.tenantId, clientId, invoiceId });
      if (inv.status !== 'DRAFT') throw refuse(409, 'INVOICE_NOT_DRAFT', 'Only a draft invoice can be changed.');
      const cntRes = await tx.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM taxguard_invoice_lines WHERE invoice_id = $1`, [invoiceId]);
      const lineNo = Number(cntRes.rows[0]?.cnt || 0) + 1;
      await tx.query(
        `INSERT INTO taxguard_invoice_lines (line_id, invoice_id, line_no, service_code, description, quantity, unit_rate, amount, rate_override_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [newId('invl'), invoiceId, lineNo, serviceCode, cat.rows[0].name, qty.toFixed(2), fromCents(rateCents), fromCents(lineAmountCents), overrideReason || null],
      );
      await tx.query(
        `UPDATE taxguard_invoices
         SET total = (SELECT COALESCE(SUM(amount), 0) FROM taxguard_invoice_lines WHERE invoice_id = $1),
             balance_due = (SELECT COALESCE(SUM(amount), 0) FROM taxguard_invoice_lines WHERE invoice_id = $1) - amount_paid,
             row_version = row_version + 1, updated_at = NOW()
         WHERE invoice_id = $1 AND client_id = $2`,
        [invoiceId, clientId],
      );
    });
    res.json(await loadInvoiceFull({ tenantId: req.postgresAuth!.tenantId, clientId, invoiceId }));
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/transition', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    res.json(await transitionInvoice({ tenantId: req.postgresAuth!.tenantId, clientId, invoiceId }, { uid: req.postgresAuth!.identityId, role: req.postgresAuth!.role }, req.body || {}));
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/payments', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const idem = req.headers['idempotency-key'] as string | undefined;
    const amountCents = toCents(req.body?.amount || 0);
    if (amountCents <= 0) return res.status(400).json({ error: 'Payment amount must be positive.' });
    const method = req.body?.method;
    if (!['ACH', 'CHECK', 'WIRE'].includes(method)) return res.status(400).json({ error: 'State how the payment was received: ACH, CHECK or WIRE.', code: 'PAYMENT_METHOD_REQUIRED' });

    const outcome = await executeIdempotent(db, idem, { tenantId: req.postgresAuth!.tenantId, actorUid: req.postgresAuth!.identityId, scope: `pay:${invoiceId}`, request: req.body },
      async () => ({ status: 201, body: await settlePayment({ tenantId: req.postgresAuth!.tenantId, clientId, invoiceId }, { uid: req.postgresAuth!.identityId, role: req.postgresAuth!.role }, amountCents, method, 'SETTLED') }));
    res.status(outcome.status).json(outcome.body);
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/pay-sandbox', authGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    if (process.env.STRIPE_SECRET_KEY || process.env.NODE_ENV === 'production') {
      return res.status(503).json({ error: 'Live payment processor webhook must settle card charges.', code: 'LIVE_PROCESSOR_REQUIRED' });
    }
    const card = String(req.body?.cardNumber || '').replace(/\s+/g, '');
    if (!card.startsWith('4242')) {
      return res.status(400).json({ error: 'Sandbox mode accepts test card 4242... only. Real card processing is not commissioned.', code: 'SANDBOX_TEST_CARD_ONLY' });
    }
    const amountCents = toCents(req.body?.amount || 0);
    if (amountCents <= 0) return res.status(400).json({ error: 'Positive payment amount required.' });
    res.status(201).json(await settlePayment({ tenantId: req.postgresAuth!.tenantId, clientId, invoiceId }, { uid: req.postgresAuth!.identityId, role: req.postgresAuth!.role }, amountCents, 'SANDBOX_CARD', 'SETTLED_SANDBOX'));
  });

  router.post('/billing/clients/:clientId/payments/:paymentId/refund', authGuard, reviewerGuard, async (req, res) => {
    const { clientId, paymentId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const idem = req.headers['idempotency-key'] as string | undefined;
    const amountCents = toCents(req.body?.amount || 0);
    const reason = sanitizeText(req.body?.reason, 500);
    if (amountCents <= 0 || reason.length < 5) {
      return res.status(400).json({ error: 'Valid refund amount and reason (min 5 chars) are required.' });
    }

    const auth = req.postgresAuth!;
    const outcome = await executeIdempotent(db, idem, { tenantId: auth.tenantId, actorUid: auth.identityId, scope: `ref:${paymentId}`, request: req.body }, async () => {
      await db.withTransaction(async (tx) => {
        const owner = await tx.query<{ invoice_id: string }>(
          `SELECT invoice_id FROM taxguard_invoice_payments WHERE payment_id = $1 AND client_id = $2 AND tenant_id = $3`, [paymentId, clientId, auth.tenantId]);
        if (!owner.rows.length) throw refuse(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
        const invoiceId = owner.rows[0].invoice_id;
        await lockInvoice(tx, { tenantId: auth.tenantId, clientId, invoiceId });
        const p = (await tx.query<{ amount: string; refunded_amount: string }>(
          `SELECT amount::text, refunded_amount::text FROM taxguard_invoice_payments WHERE payment_id = $1 FOR UPDATE`, [paymentId])).rows[0];
        const remainingCents = toCents(p.amount) - toCents(p.refunded_amount);
        if (amountCents > remainingCents) throw refuse(400, 'REFUND_EXCEEDS_PAYMENT', `Refund exceeds remaining refundable balance ($${fromCents(remainingCents)}).`);
        const refundId = newId('ref');
        await tx.query(
          `INSERT INTO taxguard_invoice_refunds (refund_id, payment_id, invoice_id, amount, reason, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6)`, [refundId, paymentId, invoiceId, fromCents(amountCents), reason, auth.identityId]);
        await tx.query(`UPDATE taxguard_invoice_payments SET refunded_amount = refunded_amount + $2::numeric WHERE payment_id = $1`, [paymentId, fromCents(amountCents)]);
        await tx.query(
          `UPDATE taxguard_invoices SET amount_paid = amount_paid - $2::numeric, balance_due = balance_due + $2::numeric,
             status = CASE WHEN amount_paid > $2::numeric THEN 'PARTIALLY_PAID' ELSE 'ISSUED' END,
             row_version = row_version + 1, updated_at = NOW() WHERE invoice_id = $1`, [invoiceId, fromCents(amountCents)]);
        await appendAuditLog(tx, { tenantId: auth.tenantId, category: 'BILLING', action: 'PAYMENT_REFUND_RECORDED', actorUid: auth.identityId,
          actorRole: auth.role, clientId, targetId: refundId, details: { paymentId, amount: fromCents(amountCents), reason } });
      });
      return { status: 201, body: { refunded: true, amount: fromCents(amountCents) } };
    });
    res.status(outcome.status).json(outcome.body);
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/credits', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const amountCents = toCents(req.body?.amount || 0);
    const reason = sanitizeText(req.body?.reason, 500);
    if (amountCents <= 0 || reason.length < 5) return res.status(400).json({ error: 'Valid amount and reason required.' });
    const creditId = newId('crd');
    await db.withTransaction(async (tx) => {
      const inv = await lockInvoice(tx, { tenantId: req.postgresAuth!.tenantId, clientId, invoiceId });
      if (!OPEN_INVOICE.includes(inv.status) || amountCents > toCents(inv.balance_due)) {
        throw refuse(409, 'CREDIT_NOT_ALLOWED', 'A credit needs an issued invoice with a sufficient balance.');
      }
      await tx.query(
        `INSERT INTO taxguard_invoice_credits (credit_id, invoice_id, tenant_id, client_id, amount, requested_by, reason, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'REQUESTED')`,
        [creditId, invoiceId, req.postgresAuth!.tenantId, clientId, fromCents(amountCents), req.postgresAuth!.identityId, reason]);
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'BILLING', action: 'CREDIT_REQUESTED', actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role, clientId, targetId: creditId, details: { invoiceId, amount: fromCents(amountCents), reason } });
    });
    res.status(201).json({ creditId, status: 'REQUESTED' });
  });

  router.post('/billing/clients/:clientId/credits/:creditId/decide', authGuard, reviewerGuard, async (req, res) => {
    const { clientId, creditId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const approved = req.body?.approved;
    if (typeof approved !== 'boolean') return res.status(400).json({ error: 'An explicit decision is required.', code: 'DECISION_REQUIRED' });
    const auth = req.postgresAuth!;
    await db.withTransaction(async (tx) => {
      const owner = await tx.query<{ invoice_id: string }>(
        `SELECT invoice_id FROM taxguard_invoice_credits WHERE credit_id = $1 AND client_id = $2 AND tenant_id = $3`, [creditId, clientId, auth.tenantId]);
      if (!owner.rows.length) throw refuse(404, 'CREDIT_NOT_FOUND', 'Credit not found.');
      const invoiceId = owner.rows[0].invoice_id;
      const inv = await lockInvoice(tx, { tenantId: auth.tenantId, clientId, invoiceId });
      const credit = (await tx.query<{ amount: string; requested_by: string; status: string }>(
        `SELECT amount::text, requested_by, status FROM taxguard_invoice_credits WHERE credit_id = $1 FOR UPDATE`, [creditId])).rows[0];
      if (credit.requested_by === auth.identityId) throw refuse(403, 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', 'The requester cannot decide a credit.');
      if (credit.status !== 'REQUESTED') throw refuse(409, 'CREDIT_ALREADY_DECIDED', 'Credit already decided.');
      if (approved && (!OPEN_INVOICE.includes(inv.status) || toCents(credit.amount) > toCents(inv.balance_due))) {
        throw refuse(409, 'CREDIT_NOT_ALLOWED', 'The invoice balance no longer covers this credit.');
      }
      await tx.query(`UPDATE taxguard_invoice_credits SET status = $2, decided_by = $3, decided_at = NOW() WHERE credit_id = $1`,
        [creditId, approved ? 'APPLIED' : 'REJECTED', auth.identityId]);
      if (approved) {
        await tx.query(
          `UPDATE taxguard_invoices SET balance_due = balance_due - $2::numeric,
             status = CASE WHEN balance_due = $2::numeric THEN 'PAID' ELSE status END,
             row_version = row_version + 1, updated_at = NOW() WHERE invoice_id = $1`, [invoiceId, credit.amount]);
      }
      await appendAuditLog(tx, { tenantId: auth.tenantId, category: 'BILLING', action: approved ? 'CREDIT_APPLIED' : 'CREDIT_REJECTED',
        actorUid: auth.identityId, actorRole: auth.role, clientId, targetId: creditId, details: { invoiceId, amount: credit.amount } });
    });
    res.json({ creditId, status: approved ? 'APPLIED' : 'REJECTED' });
  });

  // Shorthand invoice-scoped endpoints compatible with billingApiService 1-arg forms
  router.post('/billing/invoices', authGuard, staffGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    res.status(201).json(await createDraft(req, clientId));
  });

  router.post('/billing/invoices/:invoiceId/transition', authGuard, staffGuard, async (req, res) => {
    const tenantId = req.postgresAuth!.tenantId;
    const inv = await loadInvoiceFull({ tenantId, clientId: null, invoiceId: req.params.invoiceId });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    if (!(await assertClientAccess(db, req, res, inv.clientId))) return;
    res.json(await transitionInvoice({ tenantId, clientId: inv.clientId, invoiceId: inv.invoiceId }, { uid: req.postgresAuth!.identityId, role: req.postgresAuth!.role }, req.body || {}));
  });

  router.get('/billing/clients/:clientId/invoices/:invoiceId/pdf', authGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const inv = await loadInvoiceFull({ tenantId: req.postgresAuth!.tenantId, clientId, invoiceId });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    const pdfText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[\r\n]/g, ' ');
    const stream = `BT /F1 12 Tf 72 720 Td (DESTRIA TAX SERVICES LLC - INVOICE ${pdfText(inv.invoiceNumber)} TOTAL $${pdfText(inv.total)} BALANCE $${pdfText(inv.balanceDue)}) Tj ET`;
    const objs = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj\n',
      `4 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj\n`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    ];
    let pdfContent = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objs) { offsets.push(Buffer.byteLength(pdfContent, 'utf8')); pdfContent += obj; }
    const xrefOffset = Buffer.byteLength(pdfContent, 'utf8');
    pdfContent += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) pdfContent += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    pdfContent += `trailer << /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${inv.invoiceNumber}.pdf"`);
    res.send(Buffer.from(pdfContent, 'utf8'));
  });

  return router;
}
