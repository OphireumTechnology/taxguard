import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { CircuitBreaker, circuitFor } from '../server/integrations/circuitBreaker';
import { createAlertDelivery } from '../server/observability/alertDelivery';
import { createAlertTracker } from '../server/observability/operationalAlerts';
import { AuthenticatedMalwareScanner } from '../server/taxguard/documents/authenticatedScanner';
import { withStaffNotice } from '../server/taxguard/communications/destriaMail';

const SECRET = 'synthetic-secret-for-tests-only-0000';
const URL_ = 'https://alerts.example.test/hook';
const fail = async () => { throw new Error('down'); };

describe('circuit breaker', () => {
  const at = { ms: 0 };
  const breaker = () => { at.ms = 0; return new CircuitBreaker('TEST', { failures: 2, openMs: 1000, now: () => at.ms }); };

  it('stops calling after repeated failures and answers at once', async () => {
    const c = breaker(), call = vi.fn(fail);
    for (let i = 0; i < 2; i++) await expect(c.run(call)).rejects.toThrow('down');
    await expect(c.run(call)).rejects.toMatchObject({ code: 'PROVIDER_CIRCUIT_OPEN', status: 503 });
    expect(call).toHaveBeenCalledTimes(2);
  });
  it('lets exactly one trial through, then closes on success or opens again on failure', async () => {
    const c = breaker();
    for (let i = 0; i < 2; i++) await c.run(fail).catch(() => undefined);
    at.ms = 1000;
    let finish!: (v: string) => void;
    const trial = c.run(() => new Promise<string>(r => { finish = r; }));
    await expect(c.run(async () => 'second')).rejects.toMatchObject({ code: 'PROVIDER_CIRCUIT_OPEN' });
    finish('ok');
    expect(await trial).toBe('ok');
    expect(c.state).toBe('CLOSED');
    for (let i = 0; i < 2; i++) await c.run(fail).catch(() => undefined);
    at.ms = 2000;
    await expect(c.run(fail)).rejects.toThrow('down');
    expect(c.state).toBe('OPEN');
  });
  it('counts only consecutive failures of the provider', async () => {
    const c = breaker();
    await c.run(fail).catch(() => undefined);
    await c.run(async () => 1);
    await c.run(fail).catch(() => undefined);
    for (let i = 0; i < 5; i++) await c.run(fail, () => false).catch(() => undefined);
    expect(c.state).toBe('CLOSED');
  });
  it('is shared by one transport and separate for another', () => {
    const a = {}, b = {};
    expect(circuitFor('X', a)).toBe(circuitFor('X', a));
    expect(circuitFor('X', a)).not.toBe(circuitFor('X', b));
  });
});

describe('providers behind the circuit still fail closed', () => {
  it('a scanner that keeps failing is no longer called and no file is ever called clean', async () => {
    const scan = vi.fn(fail);
    const scanner = new AuthenticatedMalwareScanner({ scan } as any, Buffer.alloc(32, 7), 1000);
    for (let i = 0; i < 8; i++) await expect(scanner.scan(Buffer.from('synthetic'))).rejects.toThrow('SCANNER_UNAVAILABLE');
    expect(scan).toHaveBeenCalledTimes(5);
  });
  it('staff mail that keeps failing never affects the saved message', async () => {
    const transport = vi.fn(async () => new Response(null, { status: 503 }));
    const env = { DESTRIA_STAFF_MAIL: 'enabled', DESTRIA_VERIFIED_CONTACTS: JSON.stringify({ t: { c: 'client@example.test' } }), DESTRIA_MAIL_FROM: 'portal@destriataxservices.com', RESEND_API_KEY: 'synthetic' } as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const saved = { senderKind: 'staff', own: true, visibility: 'CLIENT_VISIBLE', replayed: false, messageId: 'm' };
    for (let i = 0; i < 7; i++) expect(await withStaffNotice(Promise.resolve(saved), 't', 'c', true, env, transport as any)).toBe(saved);
    expect(transport).toHaveBeenCalledTimes(5);
    warn.mockRestore();
  });
});

describe('alert delivery', () => {
  const env = (extra = {}) => ({ NODE_ENV: 'production', TAXGUARD_ALERT_WEBHOOK_URL: URL_, TAXGUARD_ALERT_WEBHOOK_SECRET: SECRET, ...extra });
  const setup = (respond: (n: number) => Response | Promise<Response>) => {
    const requests: Array<{ url: string; init: any }> = [], logs: string[] = [];
    const transport = vi.fn(async (url: any, init: any) => { requests.push({ url, init }); return respond(requests.length); });
    const delivery = createAlertDelivery(env(), { transport: transport as any, wait: async () => undefined, now: () => new Date('2026-12-23T00:00:00Z'), log: l => logs.push(l) });
    return { delivery, requests, logs };
  };

  it('stays off without settings and refuses unsafe ones', () => {
    const state = (e: Record<string, string | undefined>) => createAlertDelivery(e).state;
    expect(state({})).toBe('NOT_CONFIGURED');
    expect(state(env())).toBe('CONFIGURED');
    for (const extra of [{ TAXGUARD_ALERT_WEBHOOK_SECRET: 'short' }, { TAXGUARD_ALERT_WEBHOOK_SECRET: undefined }, { TAXGUARD_ALERT_WEBHOOK_URL: undefined }, { TAXGUARD_ALERT_WEBHOOK_URL: 'http://alerts.example.test' },
      { TAXGUARD_ALERT_WEBHOOK_URL: 'http://127.0.0.1:1' }, { TAXGUARD_ALERT_WEBHOOK_URL: 'https://user:pw@alerts.example.test' }, { TAXGUARD_ALERT_WEBHOOK_URL: 'nonsense' }]) expect(state(env(extra)), JSON.stringify(extra)).toBe('MISCONFIGURED');
  });
  it('signs each change and sends no identifier', async () => {
    const { delivery, requests } = setup(() => new Response('ok'));
    const tracker = createAlertTracker({ write: () => undefined, delivery });
    tracker.update([{ condition: 'SCANS_FAILED', blocksReadiness: false, counts: { failed24h: 2 } }]);
    tracker.update([{ condition: 'SCANS_FAILED', blocksReadiness: false, counts: { failed24h: 3 } }]);
    tracker.update([]);
    await delivery.idle();
    expect(requests.map(r => JSON.parse(r.init.body).state)).toEqual(['RAISED', 'CLEARED']);
    const { url, init } = requests[0];
    expect(url).toBe(URL_);
    expect(init.redirect).toBe('error');
    expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(['at', 'blocksReadiness', 'condition', 'counts', 'state', 'type']);
    expect(init.headers['X-TaxGuard-Signature']).toBe('sha256=' + createHmac('sha256', SECRET).update(`${init.headers['X-TaxGuard-Timestamp']}.${init.body}`).digest('hex'));
    expect(JSON.stringify(requests)).not.toContain(SECRET);
  });
  it('repeats a temporary failure with the same key', async () => {
    const { delivery, requests } = setup(n => new Response(null, { status: n < 3 ? 503 : 200 }));
    delivery.send('{}'); await delivery.idle();
    expect(delivery.counts()).toEqual({ delivered: 1, failed: 0, dropped: 0 });
    expect(new Set(requests.map(r => r.init.headers['Idempotency-Key'])).size).toBe(1);
  });
  it('gives up on a refusal, says so in the log, and bounds the queue', async () => {
    const refused = setup(() => new Response(null, { status: 401 }));
    refused.delivery.send('{}'); await refused.delivery.idle();
    expect(refused.requests).toHaveLength(1);
    expect(JSON.parse(refused.logs[0])).toMatchObject({ type: 'taxguard.alert_delivery_failed', failed: 1 });
    let release!: () => void; const gate = new Promise<void>(r => { release = r; });
    const slow = setup(async () => { await gate; return new Response('ok'); });
    for (let i = 0; i < 150; i++) slow.delivery.send('{}');
    release(); await slow.delivery.idle();
    expect(slow.delivery.counts()).toEqual({ delivered: 101, failed: 0, dropped: 49 });
  });
});
