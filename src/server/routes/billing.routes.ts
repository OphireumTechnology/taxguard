/**
 * Billing API (/api/billing). Development-only until proposal 028 is reviewed and applied:
 * answers only with an injected store or TAXGUARD_PRACTICE_STORE=durable against a
 * non-production project; not mounted in createProductionApp. Card payments use the sandbox
 * provider only (never in production); no real payment is processed.
 */
import express, { Router, type RequestHandler, type Response } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { BillingError, BillingStore, SandboxPaymentProvider } from '../taxguard/billing/billingStore';
import { clientBillingView, clientInvoiceView } from '../taxguard/billing/clientBillingView';
import { renderInvoicePdf, type InvoiceDocumentView } from '../taxguard/billing/invoiceDocument';
import { practiceStoreConfigured } from './practice.routes';

export function createBillingRouter(deps: { store?: () => BillingStore; authenticate?: RequestHandler } = {}) {
  const router = Router();
  router.use(express.json({ limit: '64kb' }));
  let cached: BillingStore | null = null;
  const store = () => deps.store?.() ?? (cached ??= new BillingStore(getSupabaseAdmin() as any, process.env.NODE_ENV === 'production' ? undefined : new SandboxPaymentProvider()));
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.store && !practiceStoreConfigured()) return res.status(503).json({ code: 'BILLING_UNAVAILABLE' });
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    const user = req.user;
    if (!user?.tenantId || user.status !== 'active' || user.role === 'recruiter') return res.status(403).json({ code: 'BILLING_ACCESS_DENIED' });
    next();
  });
  const run = (handler: (req: AuthenticatedRequest) => Promise<unknown>, status = 200): RequestHandler => async (req, res: Response) => {
    try {
      const value = await handler(req as AuthenticatedRequest);
      // Clients receive the allow-listed client projection only (no staff-only financial details).
      return res.status(status).json(['client', 'prospective_client'].includes((req as AuthenticatedRequest).user!.role) ? clientBillingView(value) : value);
    }
    catch (error) {
      if (error instanceof BillingError) return res.status(error.status).json({ code: error.code });
      return res.status(503).json({ code: 'BILLING_STORE_UNAVAILABLE' });
    }
  };
  const t = (req: AuthenticatedRequest) => req.user!.tenantId!, u = (req: AuthenticatedRequest) => req.user!.id;
  const isClient = (req: AuthenticatedRequest) => ['client', 'prospective_client'].includes(req.user!.role);
  const client = (req: AuthenticatedRequest) => {
    if (isClient(req) && req.user!.clientId !== req.params.clientId) throw new BillingError('INVOICE_NOT_FOUND', 404);
    return req.params.clientId;
  };
  const staffOnly = (req: AuthenticatedRequest) => { if (isClient(req)) throw new BillingError('BILLING_STAFF_REQUIRED', 403); };
  const int = (v: unknown) => typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : NaN;
  const idem = (req: AuthenticatedRequest) => req.get('idempotency-key');

  router.get('/catalog', run(async req => { staffOnly(req); return { items: await store().catalog(t(req), u(req)) }; }));
  router.post('/catalog', run(async req => store().upsertService(t(req), u(req), req.body ?? {})));
  router.get('/ar-aging', run(async req => { staffOnly(req); return store().arAging(t(req), u(req), typeof req.query.asOf === 'string' ? req.query.asOf : undefined); }));
  router.get('/provider-reconciliation', run(async req => { staffOnly(req); return store().providerReconciliation(t(req), u(req)); }));
  router.get('/clients/:clientId/invoices', run(async req => ({ items: await store().list(t(req), client(req), u(req)) })));
  // Invoice document (PDF) for an issued invoice, built from the client allow-list for every caller. It is
  // returned to the requester only; nothing is stored, e-mailed or delivered.
  router.get('/clients/:clientId/invoices/:invoiceId/document', async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.invoiceId)) throw new BillingError('INVOICE_NOT_FOUND', 404);
      const items = await store().list(t(req), client(req), u(req));
      const invoice = Array.isArray(items) ? items.find((i: any) => i?.invoiceId === req.params.invoiceId) : undefined;
      if (!invoice) throw new BillingError('INVOICE_NOT_FOUND', 404);
      const pdf = renderInvoicePdf(clientInvoiceView(invoice) as InvoiceDocumentView);
      const name = String((invoice as any).invoiceNumber || req.params.invoiceId).replace(/[^A-Za-z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="invoice-${name}.pdf"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(pdf);
    } catch (error) {
      if (error instanceof BillingError) return res.status(error.status).json({ code: error.code });
      return res.status(503).json({ code: 'BILLING_STORE_UNAVAILABLE' });
    }
  });
  router.get('/clients/:clientId/invoice-pages', run(async req => {
    let after: {at:string;id:string}|undefined;
    if (req.query.cursor !== undefined) {
      if (typeof req.query.cursor !== 'string' || req.query.cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(req.query.cursor)) throw new BillingError('BILLING_PAGE_INVALID',400);
      try { const value=JSON.parse(Buffer.from(req.query.cursor,'base64url').toString('utf8'));
        if (!value || Object.keys(value).sort().join(',')!=='at,id' || typeof value.at!=='string' || !Number.isFinite(Date.parse(value.at)) || typeof value.id!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value.id)) throw new Error();
        after=value;
      } catch { throw new BillingError('BILLING_PAGE_INVALID',400); }
    }
    const page=await store().page(t(req),client(req),u(req),after,req.query.limit===undefined?50:int(req.query.limit));
    return {items:page.items,summary:page.summary,nextCursor:page.next?Buffer.from(JSON.stringify(page.next)).toString('base64url'):null};
  }));
  router.post('/clients/:clientId/invoices', run(async req => store().createInvoice(t(req), client(req), u(req), idem(req), req.body ?? {}), 201));
  router.post('/clients/:clientId/invoices/:invoiceId/lines', run(async req => store().addLine(t(req), client(req), u(req), req.params.invoiceId, req.body ?? {}, idem(req))));
  router.post('/clients/:clientId/invoices/:invoiceId/lines/:lineNo/remove', run(async req => store().removeLine(t(req), client(req), u(req), req.params.invoiceId, int(req.params.lineNo), idem(req))));
  router.post('/clients/:clientId/invoices/:invoiceId/:action(submit|approve|return|void)', run(async req => store().transition(t(req), client(req), u(req), req.params.invoiceId,
    req.params.action, int(req.body?.rowVersion), typeof req.body?.note === 'string' ? req.body.note : undefined)));
  router.post('/clients/:clientId/invoices/:invoiceId/payments', run(async req => store().recordManualPayment(t(req), client(req), u(req), req.params.invoiceId,
    { amount: req.body?.amount, method: req.body?.method, idempotencyKey: idem(req) }), 201));
  router.post('/clients/:clientId/invoices/:invoiceId/pay-sandbox', run(async req => store().paySandbox(t(req), client(req), u(req), req.params.invoiceId,
    { amount: req.body?.amount, idempotencyKey: idem(req), testCard: String(req.body?.testCard ?? '') }), 201));
  router.post('/clients/:clientId/payments/:paymentId/refund', run(async req => store().refund(t(req), client(req), u(req), req.params.paymentId, req.body?.amount, req.body?.reason, idem(req))));
  router.post('/clients/:clientId/invoices/:invoiceId/credits', run(async req => store().requestCredit(t(req), client(req), u(req), req.params.invoiceId, req.body?.amount, req.body?.reason, idem(req)), 201));
  router.post('/clients/:clientId/credits/:creditId/:decision(apply|reject)', run(async req => store().decideCredit(t(req), client(req), u(req), req.params.creditId, req.params.decision === 'apply')));
  return router;
}
