import { Router } from 'express';
import type { DbClient } from '../db/postgres';
import {
  assertClientAccess,
  requireAuth,
  requireReviewer,
  requireStaff,
} from '../middleware/authMiddleware';
import { LedgerService, fromCents, toCents } from '../accounting/ledgerService';
import { appendAuditLog, executeIdempotent } from '../audit/auditService';
import { newId, sanitizeText } from '../security/authSecurity';

export function createAccountingAndBillingRouter(db: DbClient): Router {
  const router = Router();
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
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/accounting/clients/:clientId/journal-entries', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = Number(req.query.taxYear || 2025);
    const items = await ledger.listJournalEntries(req.postgresAuth!.tenantId, req.params.clientId, taxYear);
    res.json({ items });
  });

  router.post('/accounting/clients/:clientId/journal-entries', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const entry = await ledger.postJournalEntry({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        taxYear: Number(req.body?.taxYear || 2025),
        entryDate: sanitizeText(req.body?.entryDate || new Date().toISOString().slice(0, 10), 10),
        memo: sanitizeText(req.body?.memo, 500),
        sourceRef: req.body?.sourceRef ? sanitizeText(req.body.sourceRef, 120) : undefined,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        lines: req.body?.lines || [],
      });
      res.status(201).json(entry);
    } catch (err: any) {
      res.status(err.status || 400).json({ error: err.message, code: err.code });
    }
  });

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
      res.status(err.status || 400).json({ error: err.message, code: err.code });
    }
  });

  router.get('/accounting/clients/:clientId/statements', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = Number(req.query.taxYear || 2025);
    const statements = await ledger.getTrialBalanceAndStatements(req.postgresAuth!.tenantId, req.params.clientId, taxYear);
    res.json(statements);
  });

  router.get('/accounting/clients/:clientId/periods', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = Number(req.query.taxYear || 2025);
    const items = await ledger.listPeriods(req.postgresAuth!.tenantId, req.params.clientId, taxYear);
    res.json({ items });
  });

  router.post('/accounting/clients/:clientId/periods/:periodKey/status', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    try {
      const updated = await ledger.setPeriodStatus({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        taxYear: Number(req.body?.taxYear || 2025),
        periodKey: req.params.periodKey,
        action: req.body?.action || 'close',
        reason: req.body?.reason,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.json(updated);
    } catch (err: any) {
      res.status(err.status || 400).json({ error: err.message, code: err.code });
    }
  });

  router.get('/accounting/clients/:clientId/reconciliations', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const taxYear = Number(req.query.taxYear || 2025);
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
      const taxYear = Number(req.body?.taxYear || 2025);
      const rec = await ledger.createOrFinalizeReconciliation({
        tenantId: req.postgresAuth!.tenantId,
        clientId: req.params.clientId,
        taxYear,
        engagementId: req.body?.engagementId || `eng_${taxYear}_${req.params.clientId}`,
        category: sanitizeText(req.body?.category || 'Operating Bank Account', 100),
        accountId: req.body?.accountId,
        statementBalance: Number(req.body?.statementBalance ?? 0),
        bookBalance: Number(req.body?.bookBalance ?? 0),
        notes: req.body?.notes,
        finalize: Boolean(req.body?.finalize),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(rec);
    } catch (err: any) {
      res.status(err.status || 400).json({ error: err.message, code: err.code });
    }
  });

  router.post('/bookkeeping/sync/write-authorize/client', authGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const provider = sanitizeText(req.body?.provider || 'QUICKBOOKS', 40).toUpperCase();
    const authorize = req.body?.authorize !== false;
    await db.query(
      `INSERT INTO taxguard_sync_authorizations (auth_id, tenant_id, client_id, provider, read_connected, write_authorized, authorized_by, authorized_at)
       VALUES ($1, $2, $3, $4, TRUE, $5, $6, NOW())
       ON CONFLICT (tenant_id, client_id, provider)
       DO UPDATE SET write_authorized = $5, authorized_by = $6, authorized_at = NOW(), revoked_at = CASE WHEN $5 = FALSE THEN NOW() ELSE NULL END`,
      [newId('sync'), req.postgresAuth!.tenantId, clientId, provider, authorize, req.postgresAuth!.identityId],
    );
    await appendAuditLog(db, {
      tenantId: req.postgresAuth!.tenantId,
      category: 'ACCOUNTING',
      action: authorize ? 'BOOKKEEPING_WRITE_AUTHORIZED' : 'BOOKKEEPING_WRITE_REVOKED',
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
      clientId,
      details: { provider },
    });
    res.json({ provider, writeAuthorized: authorize });
  });

  // ===========================================================================
  // Billing & Invoicing Routes (/api/billing/*)
  // ===========================================================================
  async function loadInvoiceFull(invoiceId: string) {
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
       FROM taxguard_invoices WHERE invoice_id = $1 LIMIT 1`,
      [invoiceId],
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
    }>(
      `SELECT i.client_id, c.legal_name, COALESCE(SUM(i.balance_due), 0)::text AS total_due, COUNT(*)::text AS open_invoices
       FROM taxguard_invoices i
       JOIN taxguard_clients c ON c.client_id = i.client_id
       WHERE i.tenant_id = $1 AND i.status IN ('ISSUED','PARTIALLY_PAID','PAST_DUE') AND i.balance_due > 0
       GROUP BY i.client_id, c.legal_name
       ORDER BY SUM(i.balance_due) DESC`,
      [req.postgresAuth!.tenantId],
    );
    const pendingRes = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM taxguard_invoices WHERE tenant_id = $1 AND status = 'PENDING_APPROVAL'`,
      [req.postgresAuth!.tenantId],
    );
    const clients = rows.rows.map((r) => ({
      clientId: r.client_id,
      clientName: r.legal_name,
      totalDue: r.total_due,
      current: r.total_due,
      days1to30: '0.00',
      days31to60: '0.00',
      days61to90: '0.00',
      over90: '0.00',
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
      const full = await loadInvoiceFull(row.invoice_id);
      if (full) items.push(full);
    }
    res.json({ items });
  });

  router.get('/billing/invoices', authGuard, async (req, res) => {
    const isClient = req.postgresAuth!.role === 'client';
    const ids = await db.query<{ invoice_id: string }>(
      isClient
        ? `SELECT invoice_id FROM taxguard_invoices WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`
        : `SELECT invoice_id FROM taxguard_invoices WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      isClient ? [req.postgresAuth!.tenantId, req.postgresAuth!.clientId] : [req.postgresAuth!.tenantId],
    );
    const items = [];
    for (const row of ids.rows) {
      const full = await loadInvoiceFull(row.invoice_id);
      if (full) items.push(full);
    }
    res.json({ items });
  });

  router.post('/billing/clients/:clientId/invoices', authGuard, staffGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const idem = req.headers['idempotency-key'] as string | undefined;
    const outcome = await executeIdempotent(db, idem, `inv:create:${clientId}`, async () => {
      const seqRes = await db.query<{ nextval: string }>(`SELECT nextval('taxguard_invoice_seq')::text AS nextval`);
      const invoiceId = newId('inv');
      const invoiceNumber = `INV-${seqRes.rows[0].nextval}`;
      const issueDate = new Date().toISOString().slice(0, 10);
      const dueDate = sanitizeText(req.body?.dueDate || new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10), 10);

      await db.query(
        `INSERT INTO taxguard_invoices (invoice_id, invoice_number, tenant_id, client_id, issue_date, due_date, status, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7)`,
        [invoiceId, invoiceNumber, req.postgresAuth!.tenantId, clientId, issueDate, dueDate, req.postgresAuth!.identityId],
      );
      await appendAuditLog(db, {
        tenantId: req.postgresAuth!.tenantId, category: 'BILLING', action: 'INVOICE_DRAFT_CREATED',
        actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, targetId: invoiceId,
      });
      return { status: 201, body: await loadInvoiceFull(invoiceId) };
    });
    res.status(outcome.status).json(outcome.body);
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/lines', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const { serviceCode, quantity, unitRate, overrideReason } = req.body || {};
    const cat = await db.query<{ name: string; base_fee: string }>(
      `SELECT name, base_fee::text FROM taxguard_billing_catalog WHERE service_code = $1 LIMIT 1`,
      [serviceCode],
    );
    if (cat.rows.length === 0) return res.status(400).json({ error: 'Unknown billing service code.' });
    const qty = Number(quantity || 1);
    const rateCents = unitRate !== undefined && unitRate !== '' ? toCents(unitRate) : toCents(cat.rows[0].base_fee);
    if (unitRate !== undefined && unitRate !== '' && (!overrideReason || String(overrideReason).trim().length < 5)) {
      return res.status(400).json({ error: 'Rate override reason (min 5 chars) is required.' });
    }
    const lineAmountCents = Math.round(qty * rateCents);

    await db.withTransaction(async (tx) => {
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
    res.json(await loadInvoiceFull(invoiceId));
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/transition', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const { action, rowVersion, note } = req.body || {};

    const cur = await db.query<{ status: string; row_version: number; created_by: string }>(
      `SELECT status, row_version, created_by FROM taxguard_invoices WHERE invoice_id = $1 AND client_id = $2 LIMIT 1`,
      [invoiceId, clientId],
    );
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Invoice not found.' });
    if (rowVersion !== undefined && cur.rows[0].row_version !== Number(rowVersion)) {
      return res.status(409).json({ error: 'Invoice modified concurrently.', code: 'ROW_VERSION_CONFLICT' });
    }

    let nextStatus = cur.rows[0].status;
    if (action === 'submit') nextStatus = 'PENDING_APPROVAL';
    else if (action === 'approve') nextStatus = 'ISSUED';
    else if (action === 'return') {
      if (!note || String(note).trim().length < 5) return res.status(400).json({ error: 'Return note required.' });
      nextStatus = 'DRAFT';
    } else if (action === 'void') nextStatus = 'VOID';

    await db.query(
      `UPDATE taxguard_invoices SET status = $2, review_note = COALESCE($3, review_note), row_version = row_version + 1, updated_at = NOW()
       WHERE invoice_id = $1`,
      [invoiceId, nextStatus, note ? sanitizeText(note, 500) : null],
    );
    res.json(await loadInvoiceFull(invoiceId));
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/payments', authGuard, staffGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const idem = req.headers['idempotency-key'] as string | undefined;
    const amountCents = toCents(req.body?.amount || 0);
    if (amountCents <= 0) return res.status(400).json({ error: 'Payment amount must be positive.' });

    const outcome = await executeIdempotent(db, idem, `pay:${invoiceId}`, async () => {
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_invoice_payments (payment_id, invoice_id, tenant_id, client_id, amount, method, status, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6, 'SETTLED', $7)`,
          [newId('pay'), invoiceId, req.postgresAuth!.tenantId, clientId, fromCents(amountCents), sanitizeText(req.body?.method || 'ACH', 20), req.postgresAuth!.identityId],
        );
        await tx.query(
          `UPDATE taxguard_invoices
           SET amount_paid = amount_paid + $2::numeric,
               balance_due = GREATEST(0, total - (amount_paid + $2::numeric)),
               status = CASE WHEN total <= (amount_paid + $2::numeric) THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
               row_version = row_version + 1, updated_at = NOW()
           WHERE invoice_id = $1`,
          [invoiceId, fromCents(amountCents)],
        );
      });
      return { status: 201, body: await loadInvoiceFull(invoiceId) };
    });
    res.status(outcome.status).json(outcome.body);
  });

  router.post('/billing/clients/:clientId/invoices/:invoiceId/pay-sandbox', authGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    if (process.env.STRIPE_SECRET_KEY) {
      return res.status(503).json({ error: 'Live payment processor webhook must settle card charges.', code: 'LIVE_PROCESSOR_REQUIRED' });
    }
    const card = String(req.body?.cardNumber || '').replace(/\s+/g, '');
    if (!card.startsWith('4242')) {
      return res.status(400).json({ error: 'Sandbox mode accepts test card 4242... only. Real card processing is not commissioned.', code: 'SANDBOX_TEST_CARD_ONLY' });
    }
    const amountCents = toCents(req.body?.amount || 0);
    if (amountCents <= 0) return res.status(400).json({ error: 'Positive payment amount required.' });
    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_invoice_payments (payment_id, invoice_id, tenant_id, client_id, amount, method, status, recorded_by)
         VALUES ($1, $2, $3, $4, $5, 'SANDBOX_CARD', 'SETTLED_SANDBOX', $6)`,
        [newId('pay'), invoiceId, req.postgresAuth!.tenantId, clientId, fromCents(amountCents), req.postgresAuth!.identityId],
      );
      await tx.query(
        `UPDATE taxguard_invoices
         SET amount_paid = amount_paid + $2::numeric,
             balance_due = GREATEST(0, total - (amount_paid + $2::numeric)),
             status = CASE WHEN total <= (amount_paid + $2::numeric) THEN 'PAID' ELSE 'PARTIALLY_PAID' END,
             row_version = row_version + 1, updated_at = NOW()
         WHERE invoice_id = $1`,
        [invoiceId, fromCents(amountCents)],
      );
    });
    res.status(201).json(await loadInvoiceFull(invoiceId));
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

    const outcome = await executeIdempotent<Record<string, unknown>>(db, idem, `ref:${paymentId}`, async () => {
      const payRes = await db.query<{ invoice_id: string; amount: string; refunded_amount: string }>(
        `SELECT invoice_id, amount::text, refunded_amount::text FROM taxguard_invoice_payments WHERE payment_id = $1 AND client_id = $2 LIMIT 1`,
        [paymentId, clientId],
      );
      if (payRes.rows.length === 0) return { status: 404, body: { error: 'Payment not found.' } };
      const p = payRes.rows[0];
      const remainingCents = toCents(p.amount) - toCents(p.refunded_amount);
      if (amountCents > remainingCents) {
        return { status: 400, body: { error: `Refund exceeds remaining refundable balance ($${fromCents(remainingCents)}).` } };
      }
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_invoice_refunds (refund_id, payment_id, invoice_id, amount, reason, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [newId('ref'), paymentId, p.invoice_id, fromCents(amountCents), reason, req.postgresAuth!.identityId],
        );
        await tx.query(`UPDATE taxguard_invoice_payments SET refunded_amount = refunded_amount + $2::numeric WHERE payment_id = $1`, [paymentId, fromCents(amountCents)]);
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
    await db.query(
      `INSERT INTO taxguard_invoice_credits (credit_id, invoice_id, tenant_id, client_id, amount, requested_by, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'REQUESTED')`,
      [creditId, invoiceId, req.postgresAuth!.tenantId, clientId, fromCents(amountCents), req.postgresAuth!.identityId, reason],
    );
    res.status(201).json({ creditId, status: 'REQUESTED' });
  });

  router.post('/billing/clients/:clientId/credits/:creditId/decide', authGuard, reviewerGuard, async (req, res) => {
    const { clientId, creditId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const approved = Boolean(req.body?.approved);
    try {
      await db.withTransaction(async (tx) => {
        const cr = await tx.query<{ invoice_id: string; amount: string }>(
          `SELECT invoice_id, amount::text FROM taxguard_invoice_credits WHERE credit_id = $1 AND client_id = $2 LIMIT 1`,
          [creditId, clientId],
        );
        if (cr.rows.length === 0) throw Object.assign(new Error('Credit not found.'), { status: 404 });
        await tx.query(
          `UPDATE taxguard_invoice_credits SET status = $2, decided_by = $3, decided_at = NOW() WHERE credit_id = $1`,
          [creditId, approved ? 'APPLIED' : 'REJECTED', req.postgresAuth!.identityId],
        );
        if (approved) {
          await tx.query(
            `UPDATE taxguard_invoices
             SET balance_due = GREATEST(0, balance_due - $2::numeric),
                 status = CASE WHEN balance_due - $2::numeric <= 0 THEN 'PAID' ELSE status END,
                 row_version = row_version + 1
             WHERE invoice_id = $1`,
            [cr.rows[0].invoice_id, cr.rows[0].amount],
          );
        }
      });
      res.json({ creditId, status: approved ? 'APPLIED' : 'REJECTED' });
    } catch (err: any) {
      res.status(err.status || 400).json({ error: err.message, code: err.code });
    }
  });

  // Shorthand invoice-scoped endpoints compatible with billingApiService 1-arg forms
  router.post('/billing/invoices', authGuard, staffGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const seqRes = await db.query<{ nextval: string }>(`SELECT nextval('taxguard_invoice_seq')::text AS nextval`);
    const invoiceId = newId('inv');
    const invoiceNumber = `INV-${seqRes.rows[0].nextval}`;
    const issueDate = new Date().toISOString().slice(0, 10);
    const dueDate = sanitizeText(req.body?.dueDate || new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10), 10);
    await db.query(
      `INSERT INTO taxguard_invoices (invoice_id, invoice_number, tenant_id, client_id, issue_date, due_date, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7)`,
      [invoiceId, invoiceNumber, req.postgresAuth!.tenantId, clientId, issueDate, dueDate, req.postgresAuth!.identityId],
    );
    res.status(201).json(await loadInvoiceFull(invoiceId));
  });

  router.post('/billing/invoices/:invoiceId/transition', authGuard, staffGuard, async (req, res) => {
    const inv = await loadInvoiceFull(req.params.invoiceId);
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    if (!(await assertClientAccess(db, req, res, inv.clientId))) return;
    const action = String(req.body?.action || '');
    const nextStatus =
      action === 'submit' ? 'PENDING_APPROVAL' : action === 'approve' ? 'ISSUED' : action === 'return' ? 'DRAFT' : action === 'void' ? 'VOID' : inv.status;
    await db.query(`UPDATE taxguard_invoices SET status = $2, row_version = row_version + 1, updated_at = NOW() WHERE invoice_id = $1`, [inv.invoiceId, nextStatus]);
    res.json(await loadInvoiceFull(inv.invoiceId));
  });

  router.get('/billing/clients/:clientId/invoices/:invoiceId/pdf', authGuard, async (req, res) => {
    const { clientId, invoiceId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const inv = await loadInvoiceFull(invoiceId);
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    const pdfContent = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n4 0 obj << /Length 120 >> stream\nBT /F1 12 Tf 72 720 Td (DESTRIA TAX SERVICES LLC - INVOICE ${inv.invoiceNumber} TOTAL $${inv.total} BALANCE $${inv.balanceDue}) Tj ET\nendstream endobj\ntrailer << /Root 1 0 R >>\n%%EOF`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${inv.invoiceNumber}.pdf"`);
    res.send(Buffer.from(pdfContent, 'utf8'));
  });

  return router;
}
