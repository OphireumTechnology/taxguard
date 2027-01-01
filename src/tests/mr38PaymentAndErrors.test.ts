import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import type { Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EngagementBillingService } from '../server/taxguard/operations/engagementBilling.service';
import { domainRefusal, sendDomainError } from '../server/middleware/routeSafety';

const SECRET = 'whsec_synthetic';
let service: EngagementBillingService, invoiceId = '', n = 0;
const send = (type: string, object: Record<string, unknown>) => {
  const payload = JSON.stringify({ id: `evt_38_${++n}_${Date.now()}`, type, data: { object } }), t = Math.floor(Date.now() / 1000);
  return service.handleStripeWebhook(payload, `t=${t},v1=${createHmac('sha256', SECRET).update(`${t}.${payload}`).digest('hex')}`, SECRET);
};
beforeEach(async () => {
  service = new EngagementBillingService();
  const draft = await service.createDraftInvoice({ tenantId: 'syn', clientId: 'CL-1', dueDate: '2031-01-01', createdBy: 'staff', lines: [{ serviceCode: 'S', description: 'Synthetic', quantity: 1, unitRate: 100 }] });
  invoiceId = draft.id;
});
const invoice = () => service.getInvoice(invoiceId)!;

describe('billing service payments (D55)', () => {
  it('records one payment once, whichever of its events arrive', async () => {
    await service.issueInvoice(invoiceId, 'staff');
    await send('payment_intent.succeeded', { id: 'pi_1', amount: 4000, amount_received: 4000, currency: 'usd', metadata: { invoiceId } });
    await send('checkout.session.completed', { id: 'cs_1', payment_intent: 'pi_1', payment_status: 'paid', amount_total: 4000, currency: 'usd', metadata: { invoiceId } });
    expect(invoice()).toMatchObject({ status: 'PARTIALLY_PAID', amountPaid: 40, balanceDue: 60 });
    await send('checkout.session.completed', { id: 'cs_2', payment_intent: 'pi_2', payment_status: 'paid', amount_total: 6000, currency: 'usd', metadata: { invoiceId } });
    expect(invoice()).toMatchObject({ status: 'PAID', amountPaid: 100, balanceDue: 0 });
  });
  it('a finished but unpaid checkout pays nothing', async () => {
    await service.issueInvoice(invoiceId, 'staff');
    await send('checkout.session.completed', { id: 'cs', payment_intent: null, payment_status: 'unpaid', amount_total: 10000, currency: 'usd', metadata: { invoiceId } });
    expect(invoice()).toMatchObject({ status: 'ISSUED', amountPaid: 0 });
  });
  it('refuses the wrong currency, too much money, an unknown invoice and a draft', async () => {
    const intent = (over: object) => send('payment_intent.succeeded', { id: 'pi_x', amount: 1000, currency: 'usd', metadata: { invoiceId }, ...over });
    await expect(intent({})).rejects.toThrow('INVOICE_NOT_PAYABLE');
    await service.issueInvoice(invoiceId, 'staff');
    await expect(intent({ currency: 'eur' })).rejects.toThrow('PAYMENT_CURRENCY_MISMATCH');
    await expect(intent({ amount: 10001 })).rejects.toThrow('PAYMENT_EXCEEDS_BALANCE');
    await expect(intent({ metadata: { invoiceId: 'nowhere' } })).rejects.toThrow('INVOICE_NOT_FOUND');
    await expect(service.recordPayment({ tenantId: 'syn', clientId: 'CL-1', invoiceId, amount: Number.NaN, paymentMethod: 'CHECK', recordedBy: 'staff' })).rejects.toThrow('INVALID_PAYMENT_AMOUNT');
    expect(invoice()).toMatchObject({ status: 'ISSUED', amountPaid: 0, balanceDue: 100 });
  });
});

describe('failure answers (D54)', () => {
  const answer = (error: unknown) => {
    const res = { headersSent: false, status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sendDomainError(res as unknown as Response, error, 'FALLBACK');
    const logged = log.mock.calls.flat().join(' '); log.mockRestore();
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0], logged };
  };
  it('passes a refusal of ours through', () => {
    expect(answer(new Error('PERIOD_INVALID: Tax year is invalid.'))).toMatchObject({ status: 400, body: { error: 'PERIOD_INVALID: Tax year is invalid.', code: 'PERIOD_INVALID' } });
    expect(domainRefusal(new Error('TASK_NOT_FOUND'))).toEqual({ code: 'TASK_NOT_FOUND', message: 'TASK_NOT_FOUND' });
  });
  it.each([
    'relation "taxguard_clients" does not exist', "ENOENT: no such file or directory, open 'D:\\private\\file'", 'connect ECONNREFUSED 10.0.0.5:5432',
    'SELECT ssn FROM taxguard_clients', "Cannot read properties of undefined (reading 'x')", 'postgres://user:synthetic-password@host/db',
  ])('answers an unexpected failure with a reference only: %s', message => {
    const { status, body, logged } = answer(new Error(message));
    expect(status).toBe(500);
    expect(body).toEqual({ error: 'FALLBACK', code: 'INTERNAL_SERVER_ERROR', correlationId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(logged).toContain(body.correlationId);
    expect(logged).not.toContain(message);
  });
  it('keeps the names of settings, paths and addresses out of a refusal', () => {
    for (const text of ['PROVIDER_FAILED: Missing STRIPE_WEBHOOK_SECRET', 'PROVIDER_FAILED: see /srv/app/x', 'PROVIDER_FAILED: https://internal']) expect(answer(new Error(text)).body.error).toBe('PROVIDER_FAILED');
  });
  it('no server file puts a raw error message into an answer', () => {
    const all = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []);
    const raw = [...all('src/server'), 'server.ts'].filter(f => /\b(json|send)\([^;\n]*\b(err|error|e|cause)\??\.(message|stack|detail|hint)/.test(fs.readFileSync(f, 'utf8')));
    // taxEngine answers with TaxEngineStoreError.detail, a list the store builds itself.
    expect(raw).toEqual(['src/server/routes/taxEngine.routes.ts']);
  });
});
