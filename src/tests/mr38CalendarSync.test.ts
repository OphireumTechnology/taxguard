import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CalendarSync, GoogleCalendarProvider, MemoryConnectionStore, eventIdFor, openTokens, readCalendarConfig, sealTokens, type CalendarConfig } from '../server/integrations/calendarSync';

/** MR38.3: the calendar foundation against an emulated provider over real HTTP. No Google account or service is involved. */
const KEY = 'ab'.repeat(32), T = 'practice', U = 'staff-1';
const EVENT = { appointmentId: 'apt-1', startUtc: '2031-03-04T15:00:00Z', endUtc: '2031-03-04T15:45:00Z' };
const env = { TAXGUARD_GOOGLE_CALENDAR_CLIENT_ID: 'synthetic-client', TAXGUARD_GOOGLE_CALENDAR_CLIENT_SECRET: 'synthetic-secret', TAXGUARD_GOOGLE_CALENDAR_REDIRECT_URI: 'https://portal.example.test/callback', TAXGUARD_CALENDAR_TOKEN_KEY: KEY };

let server: Server, base = '';
const events = new Map<string, any>();
let calls: { path: string; method: string; body: string }[] = [], fail: (number | 'hang' | 'garbage' | 'other-event')[] = [], tokenAnswer: { status: number; body: any }, validToken = 'access-1';
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const path = req.url!, method = req.method!; calls.push({ path, method, body });
    const send = (status: number, value?: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(value === undefined ? undefined : JSON.stringify(value)); };
    if (path === '/token') return send(tokenAnswer.status, tokenAnswer.body);
    if (req.headers.authorization !== `Bearer ${validToken}`) return send(401, { error: 'provider-internal-text' });
    const next = fail.shift();
    if (next === 'hang') return req.socket.destroy();
    if (next === 'garbage') { res.writeHead(200); return res.end('<html>'); }
    if (typeof next === 'number') return send(next, { error: { message: 'provider-internal-text' } });
    const id = path.split('/')[2];
    if (method === 'POST') {
      const e = JSON.parse(body);
      if (next === 'other-event') return send(200, { ...e, id: 'somethingelse', status: 'confirmed' });
      if (events.has(e.id)) return send(409, {});
      events.set(e.id, { ...e, status: 'confirmed' }); return send(200, events.get(e.id));
    }
    if (method === 'PATCH') { if (!events.has(id)) return send(404, {}); events.set(id, { ...events.get(id), ...JSON.parse(body) }); return send(200, events.get(id)); }
    if (!events.delete(id)) return send(410, {});
    return send(204);
  }).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); });

let clock = 0, store: MemoryConnectionStore, sync: CalendarSync, config: CalendarConfig;
beforeEach(() => {
  events.clear(); calls = []; fail = []; validToken = 'access-1'; clock = Date.parse('2031-01-01T00:00:00Z');
  tokenAnswer = { status: 200, body: { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 } };
  const read = readCalendarConfig(env); if (read.state !== 'CONFIGURED') throw new Error('config'); config = read.config;
  // A fresh transport per test keeps each test's circuit apart.
  const provider = new GoogleCalendarProvider(config, (url, init) => fetch(url, init), () => clock, { auth: base + '/auth', token: base + '/token', events: base + '/events' });
  store = new MemoryConnectionStore(); sync = new CalendarSync(provider, store, config.tokenKey, () => clock, async () => undefined);
});
const start = async (uid = U) => new URL((await sync.begin(T, uid)).url).searchParams;
const connect = async () => { const q = await start(); return sync.complete(T, U, { code: 'code-1', state: q.get('state') }); };

describe('configuration', () => {
  it('is off without settings and never half on', () => {
    expect(readCalendarConfig({}).state).toBe('NOT_CONFIGURED');
    for (const bad of [{ TAXGUARD_GOOGLE_CALENDAR_CLIENT_SECRET: '' }, { TAXGUARD_CALENDAR_TOKEN_KEY: 'short' }, { TAXGUARD_GOOGLE_CALENDAR_REDIRECT_URI: 'http://portal.example.test/callback' },
      { TAXGUARD_GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost/callback', NODE_ENV: 'production' }]) expect(readCalendarConfig({ ...env, ...bad }).state).toBe('MISCONFIGURED');
  });
});

describe('connection', () => {
  it('a request is pending, and only a completed exchange connects it', async () => {
    const q = await start();
    expect(await sync.status(T, U)).toBe('AUTHORIZATION_PENDING');
    expect(await sync.sync(T, U, 'create', EVENT)).toEqual({ state: 'NOT_CONFIGURED', code: 'CALENDAR_NOT_CONNECTED' });
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(await sync.complete(T, U, { code: 'code-1', state: q.get('state') })).toBe('CONNECTED');
    const sealed = store.rows.get(`${T}:${U}`)!.sealed!;
    expect(sealed).not.toMatch(/access-1|refresh-1/);
  });
  it('refuses a forged, foreign, expired or repeated return, and a declined one stays disconnected', async () => {
    const q = await start(), state = q.get('state')!;
    await expect(sync.complete(T, U, { code: 'c', state: state.slice(0, -4) + 'AAAA' })).rejects.toThrow('CALENDAR_STATE_INVALID');
    await expect(sync.complete(T, 'staff-2', { code: 'c', state })).rejects.toThrow('CALENDAR_STATE_INVALID');
    await expect(sync.complete('other', U, { code: 'c', state })).rejects.toThrow('CALENDAR_STATE_INVALID');
    expect(calls).toEqual([]);
    await sync.complete(T, U, { code: 'c', state });
    await expect(sync.complete(T, U, { code: 'c', state })).rejects.toThrow('CALENDAR_STATE_USED');
    const late = (await start()).get('state'); clock += 11 * 60_000;
    await expect(sync.complete(T, U, { code: 'c', state: late })).rejects.toThrow('CALENDAR_STATE_INVALID');
    expect(await sync.complete(T, U, { error: 'access_denied', state: (await start()).get('state') })).toBe('DISCONNECTED');
  });
  it('an incomplete token answer connects nothing', async () => {
    for (const body of [{}, { access_token: 'a', expires_in: 1 }, { access_token: 'a', refresh_token: 'r' }, { access_token: 'a', refresh_token: 'r', expires_in: 1, scope: 'other' }]) {
      tokenAnswer = { status: 200, body };
      await expect(connect()).rejects.toThrow('CALENDAR_ANSWER_INVALID');
      expect(await sync.status(T, U)).toBe('DISCONNECTED');
    }
  });
  it('stored tokens cannot be read with another key or moved to another connection', () => {
    const tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 1 }, sealed = sealTokens(tokens, 'x', config.tokenKey);
    expect(openTokens(sealed, 'x', config.tokenKey)).toEqual(tokens);
    expect(() => openTokens(sealed, 'y', config.tokenKey)).toThrow('CALENDAR_TOKEN_UNREADABLE');
    expect(() => openTokens(sealed, 'x', Buffer.alloc(32))).toThrow('CALENDAR_TOKEN_UNREADABLE');
  });
});

describe('events', () => {
  const eventId = eventIdFor(T, 'apt-1');
  it('creates, moves and cancels one event, and sends no client details', async () => {
    await connect();
    expect(await sync.sync(T, U, 'create', EVENT)).toEqual({ state: 'SYNCED', eventId });
    expect(await sync.sync(T, U, 'create', EVENT)).toEqual({ state: 'SYNCED', eventId });
    expect(events.size).toBe(1);
    await sync.sync(T, U, 'update', { ...EVENT, startUtc: '2031-03-05T15:00:00Z' });
    expect(events.get(eventId).start.dateTime).toBe('2031-03-05T15:00:00Z');
    expect(Object.keys(events.get(eventId)).sort()).toEqual(['end', 'id', 'start', 'status', 'summary', 'visibility']);
    expect((await sync.sync(T, U, 'cancel', EVENT)).state).toBe('SYNCED');
    expect((await sync.sync(T, U, 'cancel', EVENT)).state).toBe('SYNCED');
    expect(events.size).toBe(0);
  });
  it('retries a failing provider at most three times and then reports pending, never synced', async () => {
    await connect(); calls = []; fail = [503, 'hang'];
    expect((await sync.sync(T, U, 'create', EVENT)).state).toBe('SYNCED');
    expect(calls).toHaveLength(3);
    calls = []; fail = [500, 500, 500];
    expect(await sync.sync(T, U, 'update', EVENT)).toEqual({ state: 'SYNC_PENDING', code: 'CALENDAR_UNAVAILABLE' });
    expect(calls).toHaveLength(3);
  });
  it.each([['garbage', 'CALENDAR_ANSWER_INVALID'], ['other-event', 'CALENDAR_ANSWER_INVALID'], [403, 'CALENDAR_REQUEST_REFUSED']] as const)('an answer of %s is a failure, not a synchronization', async (answer, code) => {
    await connect(); fail = [answer];
    const result = await sync.sync(T, U, 'create', EVENT);
    expect(result).toEqual({ state: 'SYNC_FAILED', code });
    expect(JSON.stringify(result)).not.toContain('provider-internal-text');
  });
  it('refreshes an expired token once for simultaneous requests', async () => {
    await connect(); clock += 3_590_000; validToken = 'access-2'; calls = [];
    tokenAnswer = { status: 200, body: { access_token: 'access-2', expires_in: 3600 } };
    const both = await Promise.all([sync.sync(T, U, 'create', EVENT), sync.sync(T, U, 'create', { ...EVENT, appointmentId: 'apt-2' })]);
    expect(both.map(r => r.state)).toEqual(['SYNCED', 'SYNCED']);
    expect(calls.filter(c => c.path === '/token')).toHaveLength(1);
  });
  it('a withdrawn permission asks for a new authorization', async () => {
    await connect(); validToken = 'none'; tokenAnswer = { status: 400, body: { error: 'invalid_grant' } };
    expect(await sync.sync(T, U, 'create', EVENT)).toEqual({ state: 'SYNC_FAILED', code: 'CALENDAR_REAUTHORIZATION_REQUIRED' });
    expect(await sync.status(T, U)).toBe('REAUTHORIZATION_REQUIRED');
  });
  it('stops calling a provider that keeps failing', async () => {
    await connect(); calls = []; fail = Array(20).fill(500);
    await sync.sync(T, U, 'create', EVENT);
    expect((await sync.sync(T, U, 'create', EVENT)).state).toBe('SYNC_PENDING');
    expect(await sync.sync(T, U, 'create', EVENT)).toEqual({ state: 'SYNC_PENDING', code: 'PROVIDER_CIRCUIT_OPEN' });
    expect(calls).toHaveLength(5);
  });
});
