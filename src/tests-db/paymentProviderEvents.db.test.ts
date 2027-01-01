import express from 'express';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPaymentEventsRouter } from '../server/routes/paymentEvents.routes';
import { createBillingRouter } from '../server/routes/billing.routes';
import { BillingStore } from '../server/taxguard/billing/billingStore';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// Signed provider events over HTTP into a real PostgreSQL server (proposal 20261224100000). Synthetic events signed
// with a test secret; no provider is contacted and nothing is charged.
const SECRET = 'whsec_synthetic_payment_events';
let db: TestDatabase, server: Server, origin: string, seq = 0;
const bill = () => new BillingStore(pgRpc(db.pool));
const env = { NODE_ENV: 'test', STRIPE_WEBHOOK_SECRET: SECRET } as NodeJS.ProcessEnv;

async function invoice(amount = '100.00') {
  const n = ++seq;
  const inv = await bill().createInvoice('pay-a', 'client-a', 'mgr', `pay-invoice-${n}`, { dueDate: '2027-01-31' });
  const lined = await bill().addLine('pay-a', 'client-a', 'mgr', inv.invoiceId, { serviceCode: 'SYN', quantity: '1', unitRate: amount, overrideReason: 'Synthetic price' }, `pay-line-${n}`) as any;
  const sent = await bill().transition('pay-a', 'client-a', 'mgr', inv.invoiceId, 'submit', lined.rowVersion) as any;
  await bill().transition('pay-a', 'client-a', 'mgr2', inv.invoiceId, 'approve', sent.rowVersion);
  return inv.invoiceId;
}
const state = async (id: string) => (await db.pool.query(`SELECT status, amount_paid::text paid, balance_due::text due,
  (SELECT count(*)::int FROM taxguard_invoice_payments p WHERE p.invoice_id = i.id) payments FROM taxguard_invoices i WHERE id = $1`, [id])).rows[0];
const event = (type: string, object: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ id: `evt_${++seq}`, type, livemode: false, created: Math.floor(Date.now() / 1000), data: { object }, ...over });
const paid = (invoiceId: string, pi: string, cents: number, over = {}) => event('payment_intent.succeeded', { id: pi, amount_received: cents, currency: 'usd', metadata: { invoiceId } }, over);
const refund = (pi: string, id: string, cents: number, status = 'succeeded', type = 'refund.updated') => event(type, { id, payment_intent: pi, amount: cents, currency: 'usd', status });
const dispute = (pi: string, id: string, cents: number, status: string, type = 'charge.dispute.updated') => event(type, { id, payment_intent: pi, amount: cents, currency: 'usd', status });
async function send(body: unknown, o: { secret?: string; at?: number; tamper?: boolean; path?: string } = {}) {
  const text = JSON.stringify(body), t = o.at ?? Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', o.secret ?? SECRET).update(`${t}.${text}`).digest('hex');
  const r = await fetch(origin + (o.path ?? '/hook'), { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${sig}` }, body: o.tamper ? text.replace('"usd"', '"eur"') : text });
  return { status: r.status, body: await r.json() as any };
}
const report = (actor = 'mgr', tenant = 'pay-a') => bill().providerReconciliation(tenant, actor) as Promise<any>;
const item = async (pi: string) => (await report()).items.find((x: any) => x.providerPaymentId === pi);

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id,name) VALUES('pay-a','Synthetic A'),('pay-b','Synthetic B');
    INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name) VALUES('pay-a','client-a','owner-a','Synthetic client');
    INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES('pay-a','mgr','admin','active',NULL),('pay-a','mgr2','admin','active',NULL),
      ('pay-a','acct','accountant','active',NULL),('pay-a','owner-a','client','active','client-a'),('pay-b','mgr-b','admin','active',NULL);`);
  await bill().upsertService('pay-a', 'mgr', { serviceCode: 'SYN', name: 'Synthetic service', category: 'ADVISORY', billingMethod: 'FLAT_FEE', baseFee: '100.00' });
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
  app.use('/hook', createPaymentEventsRouter({ store: bill, env }));
  app.use('/production', createPaymentEventsRouter({ store: bill, env: { ...env, NODE_ENV: 'production' } }));
  app.use('/closed', createPaymentEventsRouter({ store: bill, env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv }));
  app.use('/billing', createBillingRouter({ store: bill, authenticate: (req: any, _res, next) => { req.user = { id: req.get('x-uid'), tenantId: 'pay-a', role: req.get('x-role'), status: 'active', clientId: 'client-a' }; next(); } }));
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => server ? server.close(() => r()) : r()); await db?.stop(); });

describe('settlement', () => {
  it('two partial payments settle an invoice, each counted once whatever event announces it', async () => {
    const id = await invoice();
    const first = paid(id, 'pi_part_1', 4000);
    expect((await send(first)).body).toMatchObject({ outcome: 'APPLIED', replayed: false });
    expect(await state(id)).toEqual({ status: 'PARTIALLY_PAID', paid: '40.00', due: '60.00', payments: 1 });
    expect((await send(first)).body).toMatchObject({ outcome: 'APPLIED', replayed: true });
    expect((await send(event('checkout.session.completed', { id: 'cs_1', payment_status: 'paid', amount_total: 4000, payment_intent: 'pi_part_1', currency: 'usd', metadata: { invoiceId: id } }))).body.outcome).toBe('DUPLICATE');
    expect((await send(paid(id, 'pi_part_2', 6000))).body.outcome).toBe('APPLIED');
    expect(await state(id)).toEqual({ status: 'PAID', paid: '100.00', due: '0.00', payments: 2 });
  });

  it('simultaneous events about one payment, and simultaneous payments of one balance, never pay too much', async () => {
    const one = await invoice(), two = await invoice();
    const same = await Promise.all(Array.from({ length: 6 }, () => send(paid(one, 'pi_race', 10000))));
    expect(same.map(r => r.body.outcome).sort()).toEqual(['APPLIED', ...Array(5).fill('DUPLICATE')]);
    expect(await state(one)).toMatchObject({ status: 'PAID', payments: 1 });
    const rivals = await Promise.all(['a', 'b', 'c'].map(x => send(paid(two, `pi_rival_${x}`, 10000))));
    expect(rivals.map(r => r.body.outcome).sort()).toEqual(['APPLIED', 'REVIEW_REQUIRED', 'REVIEW_REQUIRED']);
    expect(await state(two)).toMatchObject({ status: 'PAID', paid: '100.00', payments: 1 });
  });

  it('money that does not fit the invoice is kept for a person and changes nothing', async () => {
    const id = await invoice(), draft = (await bill().createInvoice('pay-a', 'client-a', 'mgr', 'pay-draft-1', { dueDate: '2027-01-31' })).invoiceId;
    for (const [e, reason] of [[paid(id, 'pi_more', 10001), 'EXCEEDS_BALANCE'], [paid(draft, 'pi_draft', 100), 'INVOICE_NOT_PAYABLE'],
      [event('payment_intent.succeeded', { id: 'pi_eur', amount_received: 10000, currency: 'eur', metadata: { invoiceId: id } }), 'CURRENCY_MISMATCH']] as const) {
      expect((await send(e)).body.outcome, reason).toBe('REVIEW_REQUIRED');
      expect(await item((e.data.object as any).id)).toMatchObject({ issues: ['MONEY_NOT_APPLIED'], reviewReason: reason, paymentId: null });
    }
    expect(await state(id)).toEqual({ status: 'ISSUED', paid: '0.00', due: '100.00', payments: 0 });
    // Returned at the provider: nothing is left to do.
    expect((await send(refund('pi_more', 're_more', 10001))).body.outcome).toBe('RECORDED');
    expect(await item('pi_more')).toBeUndefined();
  });
});

describe('what is refused', () => {
  it('forged, altered, old, unknown, incomplete, contradictory and wrong-mode events change nothing', async () => {
    const id = await invoice(), rows = async () => (await db.pool.query('SELECT count(*)::int n FROM taxguard_payment_provider_events')).rows[0].n;
    const before = await rows();
    const good = () => paid(id, 'pi_bad', 10000);
    expect(await send(good(), { secret: 'whsec_other' })).toMatchObject({ status: 400, body: { code: 'WEBHOOK_SIGNATURE_INVALID' } });
    expect(await send(good(), { tamper: true })).toMatchObject({ status: 400 });
    expect(await send(good(), { at: Math.floor(Date.now() / 1000) - 3600 })).toMatchObject({ status: 400 });
    expect(await send(paid('inv-unknown', 'pi_bad', 100))).toMatchObject({ status: 404, body: { code: 'PAYMENT_INVOICE_UNKNOWN' } });
    expect(await send(event('payment_intent.succeeded', { id: 'pi_bad', amount_received: 100, currency: 'usd' }))).toMatchObject({ status: 400, body: { code: 'PAYMENT_EVIDENCE_INCOMPLETE' } });
    expect(await send({ ...good(), livemode: undefined })).toMatchObject({ status: 400 });
    // Test money never pays a production invoice, and the reverse.
    expect(await send(good(), { path: '/production' })).toMatchObject({ status: 409, body: { code: 'PAYMENT_MODE_MISMATCH' } });
    expect(await send({ ...good(), livemode: true })).toMatchObject({ status: 409, body: { code: 'PAYMENT_MODE_MISMATCH' } });
    expect(await send(good(), { path: '/closed' })).toMatchObject({ status: 503, body: { code: 'PAYMENT_EVENTS_UNAVAILABLE' } });
    expect((await send(event('checkout.session.completed', { id: 'cs_u', payment_status: 'unpaid' }))).body.outcome).toBe('IGNORED');
    expect(await rows()).toBe(before);
    expect(await state(id)).toMatchObject({ status: 'ISSUED', payments: 0 });
    // The same event id or payment with different facts is a contradiction, not a repeat.
    const e = paid(id, 'pi_twist', 3000); await send(e);
    expect(await send({ ...e, data: { object: { ...e.data.object, amount_received: 2000 } } })).toMatchObject({ status: 409, body: { code: 'PAYMENT_EVENT_CONFLICT' } });
    expect(await send(paid(id, 'pi_twist', 2000))).toMatchObject({ status: 409 });
    expect(await state(id)).toMatchObject({ paid: '30.00', payments: 1 });
  });
});

describe('refunds, disputes and reconciliation', () => {
  it('a provider refund waits for a manager to record it, and the reverse is shown too', async () => {
    const id = await invoice();
    expect(await send(refund('pi_ref', 're_1', 2500))).toMatchObject({ status: 409, body: { code: 'PAYMENT_NOT_YET_KNOWN' } });
    await send(paid(id, 'pi_ref', 10000));
    expect((await send(refund('pi_ref', 're_1', 2500, 'pending'))).body.outcome).toBe('IGNORED');
    await send(refund('pi_ref', 're_1', 2500, 'succeeded', 'refund.created')); await send(refund('pi_ref', 're_1', 2500));
    expect(await state(id)).toMatchObject({ status: 'PAID', paid: '100.00' });
    const open = await item('pi_ref');
    expect(open).toMatchObject({ issues: ['REFUND_NOT_RECORDED'], returnedMinor: 2500, recordedRefundMinor: 0 });
    await bill().refund('pay-a', 'client-a', 'mgr', open.paymentId, '25.00', 'Synthetic refund', 'pay-refund-key-1');
    expect(await item('pi_ref')).toBeUndefined();
    expect(await state(id)).toMatchObject({ status: 'PARTIALLY_PAID', due: '25.00' });
    await send(refund('pi_ref', 're_1', 2500, 'failed', 'refund.failed'));
    expect(await item('pi_ref')).toMatchObject({ issues: ['REFUND_NOT_CONFIRMED'], returnedMinor: 0, recordedRefundMinor: 2500 });
    expect(await send(refund('pi_ref', 're_big', 10001))).toMatchObject({ status: 409 });
  });

  it('a dispute stays open until decided, a late open event does not reopen it, and a lost one is money returned', async () => {
    const id = await invoice();
    await send(paid(id, 'pi_dis', 10000)); await send(dispute('pi_dis', 'dp_1', 10000, 'needs_response', 'charge.dispute.created'));
    expect(await item('pi_dis')).toMatchObject({ issues: ['DISPUTE_OPEN'] });
    expect(await state(id)).toMatchObject({ status: 'PAID' });
    await send(dispute('pi_dis', 'dp_1', 10000, 'lost', 'charge.dispute.closed')); await send(dispute('pi_dis', 'dp_1', 10000, 'under_review'));
    expect(await item('pi_dis')).toMatchObject({ issues: ['REFUND_NOT_RECORDED'], returnedMinor: 10000 });
    const won = await invoice();
    await send(paid(won, 'pi_won', 10000)); await send(dispute('pi_won', 'dp_2', 10000, 'needs_response')); await send(dispute('pi_won', 'dp_2', 10000, 'won'));
    expect(await item('pi_won')).toBeUndefined();
  });

  it('only a manager of the practice reads the reconciliation; events are immutable and audited', async () => {
    for (const [actor, tenant] of [['acct', 'pay-a'], ['owner-a', 'pay-a'], ['mgr-b', 'pay-a'], ['nobody', 'pay-a']]) await expect(report(actor, tenant), actor).rejects.toThrow(/REQUIRED|DENIED/);
    expect(await report('mgr-b', 'pay-b')).toEqual({ payments: 0, openItems: 0, items: [] });
    const http = async (uid: string, role: string) => (await fetch(origin + '/billing/provider-reconciliation', { headers: { 'x-uid': uid, 'x-role': role } })).status;
    expect([await http('mgr', 'admin'), await http('acct', 'accountant'), await http('owner-a', 'client')]).toEqual([200, 403, 403]);
    for (const sql of ['UPDATE taxguard_payment_provider_events SET outcome = outcome', 'DELETE FROM taxguard_payment_provider_events', 'TRUNCATE taxguard_payment_provider_events'])
      await expect(db.pool.query(sql), sql).rejects.toThrow('PAYMENT_EVENT_IMMUTABLE');
    const n = (await db.pool.query(`SELECT (SELECT count(*)::int FROM taxguard_payment_provider_events) events, (SELECT count(*)::int FROM taxguard_audit_log WHERE action='PAYMENT_PROVIDER_EVENT') audits`)).rows[0];
    expect(n.audits).toBe(n.events);
  });

  it('events in any order, repeated and at the same time always end in the same settled state', async () => {
    // As a provider delivers: every event at least once, in no fixed order, again after any answer that is not 2xx.
    let seed = 7; const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let run = 0; run < 12; run++) {
      const id = await invoice(), a = `pi_any_${run}_a`, b = `pi_any_${run}_b`;
      const all = [paid(id, a, 4000), paid(id, a, 4000), paid(id, b, 6000), refund(b, `re_any_${run}`, 1500, 'succeeded', 'refund.created'), refund(b, `re_any_${run}`, 1500),
        dispute(a, `dp_any_${run}`, 4000, 'needs_response', 'charge.dispute.created'), dispute(a, `dp_any_${run}`, 4000, 'lost', 'charge.dispute.closed')];
      let waiting = [...all, ...all.filter(() => random() < 0.4)].sort(() => random() - 0.5), rounds = 0;
      while (waiting.length && rounds++ < 12) {
        const now = waiting.splice(0, 1 + Math.floor(random() * 5)), answers = await Promise.all(now.map(e => send(e)));
        answers.forEach((r, i) => { if (r.status >= 300) { expect([409, 503], r.body.code).toContain(r.status); waiting.push(now[i]); } });
      }
      expect(waiting, `run ${run}`).toEqual([]);
      expect(await state(id), `run ${run}`).toEqual({ status: 'PAID', paid: '100.00', due: '0.00', payments: 2 });
      expect(await item(a), `run ${run}`).toMatchObject({ issues: ['REFUND_NOT_RECORDED'], returnedMinor: 4000 });
      expect(await item(b), `run ${run}`).toMatchObject({ issues: ['REFUND_NOT_RECORDED'], returnedMinor: 1500 });
    }
  });

  it('a full refund and further refunds at the same time never return more than was paid', async () => {
    const id = await invoice(); await send(paid(id, 'pi_full', 10000));
    await send(refund('pi_full', 're_full', 10000));
    const { paymentId } = await item('pi_full');
    const tries = await Promise.allSettled(['100.00', '100.00', '60.00', '60.00'].map((amount, i) => bill().refund('pay-a', 'client-a', 'mgr', paymentId, amount, 'Synthetic refund', `pay-full-key-${i}`)));
    expect(tries.some(t => t.status === 'fulfilled')).toBe(true);
    const returned = (await db.pool.query('SELECT coalesce(sum(amount), 0)::float AS n FROM taxguard_invoice_refunds WHERE payment_id::text = $1', [paymentId])).rows[0].n;
    expect(returned).toBeLessThanOrEqual(100); expect(returned).toBeGreaterThan(0);
    expect(Number((await state(id)).due)).toBe(returned);
  });

  it('an event whose answer was lost, or that met a busy database, is applied once when it is sent again', async () => {
    const lost = await invoice(), busy = await invoice(), e = paid(lost, 'pi_lost', 10000), f = paid(busy, 'pi_busy', 10000);
    await send(e); // committed, but suppose the provider never saw the answer
    expect((await send(e)).body).toMatchObject({ outcome: 'APPLIED', replayed: true });
    const holder = await db.pool.connect();
    try {
      await holder.query('BEGIN'); await holder.query('SELECT 1 FROM taxguard_invoices WHERE id = $1 FOR UPDATE', [busy]);
      const held = send(f); await new Promise(r => setTimeout(r, 300));
      await holder.query('COMMIT');
      if ((await held).status >= 300) expect((await send(f)).body.outcome).toBe('APPLIED');
    } finally { holder.release(); }
    for (const id of [lost, busy]) expect(await state(id)).toEqual({ status: 'PAID', paid: '100.00', due: '0.00', payments: 1 });
  });

  it('a failed audit entry undoes the payment, and the repeated event then applies', async () => {
    const id = await invoice(), e = paid(id, 'pi_audit', 10000);
    await db.pool.query(`CREATE FUNCTION pay_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$;
      CREATE TRIGGER pay_audit_fail BEFORE INSERT ON taxguard_audit_log FOR EACH ROW WHEN (NEW.action = 'PAYMENT_PROVIDER_EVENT') EXECUTE FUNCTION pay_audit_fail();`);
    try { expect((await send(e)).status).toBe(503); } finally { await db.pool.query('DROP TRIGGER pay_audit_fail ON taxguard_audit_log; DROP FUNCTION pay_audit_fail();'); }
    expect(await state(id)).toMatchObject({ status: 'ISSUED', payments: 0 });
    expect((await send(e)).body.outcome).toBe('APPLIED');
  });
});
