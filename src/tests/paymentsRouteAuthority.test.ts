import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHmac, randomUUID } from 'crypto';
import { paymentsRouter, requireLiveStripeProcessor } from '../server/routes/payments.routes';
import { db } from '../server/db';
import { createSession } from '../server/auth';
import type { Invoice } from '../types';

let server: Server;
let origin: string;
const testSecret = 'whsec_test_secret_for_payments_unit_testing';
/** The provider's documented format: a timestamp and an HMAC over "<timestamp>.<exact body>". */
const sign = (payload: string, secret = testSecret, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}`;
const paid = (invoiceId: string, amount: number, over: Record<string, unknown> = {}) => ({ id: `evt_${randomUUID()}`, type: 'payment_intent.succeeded',
  data: { object: { id: 'pi_synthetic', amount, amount_received: amount, currency: 'usd', metadata: { invoiceId }, ...over } } });

let tokenClient1: string;
let tokenClient2: string;
let tokenAdmin: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
  app.use('/api/payments', paymentsRouter);

  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.unstubAllEnvs();
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;

  db.sessions.clear();
  db.invoices.clear();

  // Seed client user 1
  const clientUser1 = {
    id: 'user_client_test_1',
    email: 'client1@artaxservices.com',
    name: 'Alice Client',
    role: 'client' as const,
    clientId: 'CL-001',
    tenantId: 'tenantA',
    status: 'active' as const,
    isVerified: true,
    createdAt: new Date().toISOString()
  };
  db.users.set(clientUser1.id, clientUser1);
  tokenClient1 = createSession(clientUser1.id, clientUser1.role);

  // Seed client user 2
  const clientUser2 = {
    id: 'user_client_test_2',
    email: 'client2@artaxservices.com',
    name: 'Bob Client',
    role: 'client' as const,
    clientId: 'CL-002',
    tenantId: 'tenantB',
    status: 'active' as const,
    isVerified: true,
    createdAt: new Date().toISOString()
  };
  db.users.set(clientUser2.id, clientUser2);
  tokenClient2 = createSession(clientUser2.id, clientUser2.role);

  // Seed admin user
  const adminUser = {
    id: 'user_admin_test',
    email: 'admin@artaxservices.com',
    name: 'Victoria Reynolds',
    role: 'admin' as const,
    tenantId: 'tenantA',
    status: 'active' as const,
    isVerified: true,
    createdAt: new Date().toISOString()
  };
  db.users.set(adminUser.id, adminUser);
  tokenAdmin = createSession(adminUser.id, adminUser.role);

  // Seed invoices
  const inv1: Invoice = {
    id: 'inv_client1_1040',
    invoiceNumber: 'INV-100001',
    clientId: 'user_client_test_1',
    clientName: 'Alice Client',
    description: 'Individual 1040 Tax Preparation',
    amount: 850.00,
    currency: 'USD',
    status: 'pending',
    issuedDate: '2026-09-01',
    dueDate: '2026-10-01'
  };
  db.invoices.set(inv1.id, inv1);

  const inv2: Invoice = {
    id: 'inv_client2_1120s',
    invoiceNumber: 'INV-100002',
    clientId: 'user_client_test_2',
    clientName: 'Bob Client',
    description: 'S-Corporation 1120-S Advisory',
    amount: 1500.00,
    currency: 'USD',
    status: 'pending',
    issuedDate: '2026-09-01',
    dueDate: '2026-10-01'
  };
  db.invoices.set(inv2.id, inv2);
});

describe('Payments Route Authority and Security Gate', () => {
  it('requires authentication for charge endpoint (401)', async () => {
    const res = await fetch(`${origin}/api/payments/charge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100 })
    });
    expect(res.status).toBe(401);
  });

  it('blocks simulated production settlement even when Stripe credentials are present', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('STRIPE_SECRET_KEY', 'test-configured-key');
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as any;
    const next = vi.fn();
    try {
      requireLiveStripeProcessor({} as any, res, next);
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        code: 'PAYMENT_PROCESSOR_UNAVAILABLE'
      }));
      expect(next).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects missing or non-positive amount when no invoice referenced (400)', async () => {
    const res = await fetch(`${origin}/api/payments/charge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenClient1}`
      },
      body: JSON.stringify({ amount: 0 })
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/valid payment amount is required/i);
  });

  it('rejects referenced invoice that does not exist (404)', async () => {
    const res = await fetch(`${origin}/api/payments/charge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenClient1}`
      },
      body: JSON.stringify({ invoiceId: 'inv_nonexistent_9999' })
    });

    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/referenced invoice not found/i);
  });

  it('enforces IDOR / BOLA authorization: client 1 cannot pay client 2 invoice (403)', async () => {
    const res = await fetch(`${origin}/api/payments/charge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenClient1}`
      },
      body: JSON.stringify({ invoiceId: 'inv_client2_1120s' })
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toMatch(/forbidden/i);
  });

  it('enforces server amount authority: client cannot underpay target invoice', async () => {
    // Client 1 attempts to pass amount: 1.00 for $850.00 invoice
    const res = await fetch(`${origin}/api/payments/charge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenClient1}`
      },
      body: JSON.stringify({
        invoiceId: 'inv_client1_1040',
        amount: 1.00 // Client tampering attempt
      })
    });

    // MR38.3 (D53): this asserted an invented settlement. The amount is still the server's, and nothing is charged.
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ code: 'PAYMENT_PROVIDER_NOT_COMMISSIONED', status: 'NOT_CHARGED', amountDue: 850 });
    expect(JSON.stringify(body)).not.toMatch(/receipt|ch_test_|settled|success/i);
    expect(db.invoices.get('inv_client1_1040')!.status).toBe('pending');
  });

  it('rejects duplicate payment on already settled invoice (400)', async () => {
    // Settle first
    const inv = db.invoices.get('inv_client1_1040')!;
    inv.status = 'paid';
    db.invoices.set(inv.id, inv);

    const res = await fetch(`${origin}/api/payments/charge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenClient1}`
      },
      body: JSON.stringify({ invoiceId: 'inv_client1_1040' })
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/already been paid/i);
  });

  it('repeated charge requests create no payment, invoice, event or audit entry', async () => {
    const before = [db.webhooks.size, db.invoices.size, db.auditLogs.length];
    for (const body of [{ invoiceId: 'inv_client1_1040', idempotencyKey: 'same' }, { invoiceId: 'inv_client1_1040', idempotencyKey: 'same' }, { amount: 25 }]) {
      const res = await fetch(`${origin}/api/payments/charge`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenClient1}` }, body: JSON.stringify(body) });
      expect(res.status).toBe(503);
    }
    expect([db.webhooks.size, db.invoices.size, db.auditLogs.length]).toEqual(before);
  });

  const deliver = (event: unknown, header?: string) => {
    const payload = JSON.stringify(event);
    return fetch(`${origin}/api/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': header ?? sign(payload) }, body: payload });
  };
  it('a signed event that proves the full amount settles the invoice once', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', testSecret);
    const event = paid('inv_client2_1120s', 150000);
    expect((await deliver(event)).status).toBe(200);
    expect(db.invoices.get('inv_client2_1120s')?.status).toBe('paid');
    expect(await (await deliver(event)).json()).toMatchObject({ status: 'duplicate_ignored' });
  });
  it.each([
    ['a smaller amount', paid('inv_client2_1120s', 100), 409, 'PAYMENT_AMOUNT_MISMATCH'],
    ['another currency', paid('inv_client2_1120s', 150000, { currency: 'jpy' }), 409, 'PAYMENT_AMOUNT_MISMATCH'],
    ['no amount', paid('inv_client2_1120s', 150000, { amount: undefined, amount_received: undefined }), 400, 'PAYMENT_EVIDENCE_INCOMPLETE'],
    ['an unknown invoice', paid('inv_nowhere', 150000), 404, 'INVOICE_NOT_FOUND'],
  ])('a signed event with %s settles nothing and may be sent again', async (_name, event, status, code) => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', testSecret);
    for (let i = 0; i < 2; i++) {
      const res = await deliver(event);
      expect(res.status).toBe(status);
      expect((await res.json()).code).toBe(code);
    }
    expect(db.invoices.get('inv_client2_1120s')?.status).toBe('pending');
  });
  it('refuses an old signed event', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', testSecret);
    const event = paid('inv_client2_1120s', 150000), payload = JSON.stringify(event);
    expect((await deliver(event, sign(payload, testSecret, Math.floor(Date.now() / 1000) - 3600))).status).toBe(400);
    expect(db.invoices.get('inv_client2_1120s')?.status).toBe('pending');
  });

  it('rejects invalid signature on Stripe webhook (400)', async () => {
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', testSecret);

    const eventPayload = {
      id: `evt_${Date.now()}`,
      type: 'payment_intent.succeeded'
    };

    const res = await fetch(`${origin}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 'invalid_signature_hex_digest'
      },
      body: JSON.stringify(eventPayload)
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/signature verification failed/i);
    vi.unstubAllEnvs();
  });

  it('fails closed in production if webhook secret is missing (503)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const res = await fetch(`${origin}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 'sig'
      },
      body: JSON.stringify({ id: 'evt_1' })
    });

    expect(res.status).toBe(503);
    vi.unstubAllEnvs();
  });

  describe('webhook fails closed outside production too', () => {
    const forged = { id: 'evt_forged_1', type: 'payment_intent.succeeded', data: { invoiceId: 'inv_client1_1040' } };
    const send = (body: unknown, headers: Record<string, string> = {}) => fetch(`${origin}/api/payments/webhook`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

    it('rejects an unsigned settlement attempt even when a secret is configured (previously accepted outside production)', async () => {
      vi.stubEnv('NODE_ENV', 'development'); vi.stubEnv('STRIPE_WEBHOOK_SECRET', testSecret);
      const before = db.invoices.get('inv_client1_1040')?.status;
      const res = await send(forged);
      expect(res.status).toBe(400);
      expect(db.invoices.get('inv_client1_1040')?.status).toBe(before);
      vi.unstubAllEnvs();
    });
    it('returns 503 when no secret is configured, and never accepts the old hard-coded fallback secret', async () => {
      vi.stubEnv('NODE_ENV', 'development'); vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
      const before = db.invoices.get('inv_client1_1040')?.status;
      const payload = JSON.stringify(forged);
      const fallbackSig = createHmac('sha256', 'whsec_artax_sandbox_test_secret').update(payload).digest('hex');
      const res = await fetch(`${origin}/api/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': fallbackSig }, body: payload });
      expect(res.status).toBe(503);
      expect(db.invoices.get('inv_client1_1040')?.status).toBe(before);
      vi.unstubAllEnvs();
    });
    it('requires a provider event id so replays cannot bypass deduplication', async () => {
      vi.stubEnv('STRIPE_WEBHOOK_SECRET', testSecret);
      const payload = JSON.stringify({ type: 'payment_intent.succeeded', data: { invoiceId: 'inv_client1_1040' } });
      const sig = sign(payload);
      const res = await fetch(`${origin}/api/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': sig }, body: payload });
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('WEBHOOK_EVENT_ID_REQUIRED');
      vi.unstubAllEnvs();
    });
  });

  it('isolates invoice listings by client (client 1 only sees their invoice)', async () => {
    const res = await fetch(`${origin}/api/payments/invoices`, {
      headers: {
        Authorization: `Bearer ${tokenClient1}`
      }
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invoices.length).toBe(1);
    expect(body.invoices[0].id).toBe('inv_client1_1040');
  });

  it('restricts admin invoice listings to the authenticated tenant', async () => {
    const res = await fetch(`${origin}/api/payments/invoices`, {
      headers: {
        Authorization: `Bearer ${tokenAdmin}`
      }
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invoices.map((invoice: Invoice) => invoice.id)).toEqual(['inv_client1_1040']);
  });
});
