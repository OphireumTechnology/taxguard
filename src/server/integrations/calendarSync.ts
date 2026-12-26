import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { circuitFor } from './circuitBreaker';

/**
 * External calendar foundation (E04). NOT COMMISSIONED: no route or screen uses it, and no real account was ever tried.
 *
 * What it guarantees once it is connected:
 * - A staff member's request is AUTHORIZATION_PENDING until the provider returns through a signed, single-use, expiring
 *   state bound to that person. Only a successful code exchange makes it CONNECTED.
 * - An appointment is SYNCED only after the provider's own answer names the same event with the expected status.
 *   Every other result is SYNC_PENDING (try again) or SYNC_FAILED, with a code and never the provider's text.
 * - The event identifier is derived from the appointment, so a repeated or uncertain request cannot create two events.
 * - Tokens are stored only encrypted (AES-256-GCM), bound to their connection.
 * - The provider sees a neutral title and the times. No client name, service, note or meeting link leaves the system.
 */
export type ConnectionState = 'NOT_CONFIGURED' | 'AUTHORIZATION_PENDING' | 'CONNECTED' | 'REAUTHORIZATION_REQUIRED' | 'DISCONNECTED';
export type SyncState = 'NOT_CONFIGURED' | 'SYNC_PENDING' | 'SYNCED' | 'SYNC_FAILED';
export interface CalendarEvent { appointmentId: string; startUtc: string; endUtc: string }
export interface SyncResult { state: SyncState; eventId?: string; code?: string }
export interface Tokens { accessToken: string; refreshToken: string; expiresAt: number }

export interface CalendarConfig { clientId: string; clientSecret: string; redirectUri: string; tokenKey: Buffer }
/** The settings are all present and valid, or the integration is off. A partial or bad value never half-enables it. */
export function readCalendarConfig(env: Record<string, string | undefined>): { state: 'NOT_CONFIGURED' | 'MISCONFIGURED' } | { state: 'CONFIGURED'; config: CalendarConfig } {
  const raw = [env.TAXGUARD_GOOGLE_CALENDAR_CLIENT_ID, env.TAXGUARD_GOOGLE_CALENDAR_CLIENT_SECRET, env.TAXGUARD_GOOGLE_CALENDAR_REDIRECT_URI, env.TAXGUARD_CALENDAR_TOKEN_KEY].map(v => v?.trim() ?? '');
  if (raw.every(v => !v)) return { state: 'NOT_CONFIGURED' };
  const [clientId, clientSecret, redirectUri, key] = raw;
  let url: URL | null = null;
  try { url = new URL(redirectUri); } catch { /* reported below */ }
  const local = env.NODE_ENV !== 'production' && url?.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (!clientId || !clientSecret || !url || !(url.protocol === 'https:' || local) || url.username || url.search || url.hash || !/^[0-9a-f]{64}$/i.test(key)) return { state: 'MISCONFIGURED' };
  return { state: 'CONFIGURED', config: { clientId, clientSecret, redirectUri: url.href, tokenKey: Buffer.from(key, 'hex') } };
}

export class CalendarError extends Error {
  constructor(readonly code: string, readonly retryable = false) { super(code); }
}

/** Encrypts tokens for storage; the connection id is authenticated, so a stored value cannot be moved to another one. */
export function sealTokens(tokens: Tokens, connectionId: string, key: Buffer): string {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(connectionId));
  const body = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}
export function openTokens(sealed: string, connectionId: string, key: Buffer): Tokens {
  try {
    const [version, iv, tag, body] = sealed.split('.');
    if (version !== 'v1') throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), { authTagLength: 16 }).setAAD(Buffer.from(connectionId)).setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8'));
  } catch { throw new CalendarError('CALENDAR_TOKEN_UNREADABLE'); }
}

/** Provider adapter. Every method resolves only on an answer it has validated. */
export interface CalendarProvider {
  authorizationUrl(state: string, challenge: string): string;
  exchangeCode(code: string, verifier: string): Promise<Tokens>;
  refresh(tokens: Tokens): Promise<Tokens>;
  create(tokens: Tokens, eventId: string, event: CalendarEvent): Promise<void>;
  update(tokens: Tokens, eventId: string, event: CalendarEvent): Promise<void>;
  cancel(tokens: Tokens, eventId: string): Promise<void>;
}

const GOOGLE = { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', events: 'https://www.googleapis.com/calendar/v3/calendars/primary/events' };
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export class GoogleCalendarProvider implements CalendarProvider {
  constructor(private readonly config: CalendarConfig, private readonly transport: typeof fetch = fetch, private readonly now: () => number = Date.now, private readonly urls = GOOGLE) {}

  authorizationUrl(state: string, challenge: string) {
    return `${this.urls.auth}?${new URLSearchParams({ client_id: this.config.clientId, redirect_uri: this.config.redirectUri, response_type: 'code', scope: SCOPE,
      access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256' })}`;
  }
  exchangeCode(code: string, verifier: string) {
    return this.token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: this.config.redirectUri });
  }
  refresh(tokens: Tokens) { return this.token({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken }, tokens.refreshToken); }

  async create(tokens: Tokens, eventId: string, event: CalendarEvent) {
    try { this.confirm(await this.api('POST', '', tokens, { id: eventId, ...this.body(event) }), eventId); } catch (error) {
      // The event of an earlier request whose answer was lost already exists: bring it to the wanted state instead.
      if ((error as CalendarError).code !== 'CALENDAR_EVENT_EXISTS') throw error;
      await this.update(tokens, eventId, event);
    }
  }
  async update(tokens: Tokens, eventId: string, event: CalendarEvent) {
    this.confirm(await this.api('PATCH', `/${eventId}`, tokens, { ...this.body(event), status: 'confirmed' }), eventId);
  }
  async cancel(tokens: Tokens, eventId: string) { await this.api('DELETE', `/${eventId}`, tokens); }

  private body(event: CalendarEvent) {
    return { summary: 'Appointment', start: { dateTime: event.startUtc }, end: { dateTime: event.endUtc }, visibility: 'private' };
  }
  private confirm(answer: any, eventId: string) {
    if (answer?.id !== eventId || answer?.status !== 'confirmed') throw new CalendarError('CALENDAR_ANSWER_INVALID');
  }
  private async token(fields: Record<string, string>, knownRefresh?: string): Promise<Tokens> {
    const { status, json } = await this.send(this.urls.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret, ...fields }).toString() });
    if (status === 400 || status === 401) throw new CalendarError('CALENDAR_REAUTHORIZATION_REQUIRED');
    const refreshToken = json?.refresh_token ?? knownRefresh;
    if (status !== 200 || typeof json?.access_token !== 'string' || !json.access_token || typeof refreshToken !== 'string' || !refreshToken ||
      !Number.isFinite(json.expires_in) || !String(json.scope ?? SCOPE).split(' ').includes(SCOPE)) throw new CalendarError('CALENDAR_ANSWER_INVALID');
    return { accessToken: json.access_token, refreshToken, expiresAt: this.now() + json.expires_in * 1000 };
  }
  private async api(method: string, path: string, tokens: Tokens, body?: object) {
    const { status, json } = await this.send(this.urls.events + path, { method, headers: { Authorization: `Bearer ${tokens.accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    if (status === 401) throw new CalendarError('CALENDAR_TOKEN_REJECTED');
    if (method === 'POST' && status === 409) throw new CalendarError('CALENDAR_EVENT_EXISTS');
    if (method === 'DELETE' && [204, 404, 410].includes(status)) return null;
    if (status !== 200) throw new CalendarError('CALENDAR_REQUEST_REFUSED');
    return json;
  }
  /** One bounded call. Timeouts, network errors, 429 and 5xx are the provider's failures and may be tried again. */
  private async send(url: string, init: RequestInit): Promise<{ status: number; json: any }> {
    return circuitFor('GOOGLE_CALENDAR', this.transport).run(async () => {
      let response: Response;
      try { response = await this.transport(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) }); } catch { throw new CalendarError('CALENDAR_UNAVAILABLE', true); }
      if (response.status === 429 || response.status >= 500) { await response.body?.cancel().catch(() => undefined); throw new CalendarError('CALENDAR_UNAVAILABLE', true); }
      let json: any = null;
      if (response.status !== 204) try { json = await response.json(); } catch { if (response.ok) throw new CalendarError('CALENDAR_ANSWER_INVALID'); }
      return { status: response.status, json };
    }, error => (error as CalendarError).retryable === true);
  }
}

/** Where connections live. Only the encrypted form is ever handed over. A durable store needs an approved schema (D13). */
export interface ConnectionStore {
  load(connectionId: string): Promise<{ state: ConnectionState; sealed?: string } | null>;
  save(connectionId: string, value: { state: ConnectionState; sealed?: string }): Promise<void>;
  /** True only the first time a value is presented. */
  useOnce(nonce: string): Promise<boolean>;
}
export class MemoryConnectionStore implements ConnectionStore {
  readonly rows = new Map<string, { state: ConnectionState; sealed?: string }>();
  private readonly used = new Set<string>();
  async load(id: string) { return this.rows.get(id) ?? null; }
  async save(id: string, value: { state: ConnectionState; sealed?: string }) { this.rows.set(id, value); }
  async useOnce(nonce: string) { if (this.used.has(nonce)) return false; this.used.add(nonce); return true; }
}

const STATE_LIFETIME_MS = 10 * 60_000, REFRESH_BEFORE_MS = 60_000, ATTEMPTS = 3;
/** Google accepts identifiers of a-v and 0-9; the same appointment always gives the same one. */
export const eventIdFor = (tenantId: string, appointmentId: string) => createHash('sha256').update(`${tenantId}\n${appointmentId}`).digest('hex');

export class CalendarSync {
  constructor(private readonly provider: CalendarProvider, private readonly store: ConnectionStore, private readonly key: Buffer,
    private readonly now: () => number = Date.now, private readonly wait: (ms: number) => Promise<void> = ms => new Promise(r => { setTimeout(r, ms); })) {}

  private readonly refreshing = new Map<string, Promise<Tokens>>();
  private id(tenantId: string, staffUid: string) { return `${tenantId}:${staffUid}`; }
  private mac(text: string) { return createHmac('sha256', this.key).update('calendar-oauth\n' + text).digest(); }
  /** Derived from the state, so nothing secret has to be kept between the two requests. */
  private verifier(nonce: string) { return createHmac('sha256', this.key).update('calendar-pkce\n' + nonce).digest('base64url'); }

  async begin(tenantId: string, staffUid: string): Promise<{ url: string; state: ConnectionState }> {
    const nonce = randomBytes(18).toString('base64url');
    const text = Buffer.from(JSON.stringify([tenantId, staffUid, nonce, this.now() + STATE_LIFETIME_MS])).toString('base64url');
    await this.store.save(this.id(tenantId, staffUid), { state: 'AUTHORIZATION_PENDING' });
    return { state: 'AUTHORIZATION_PENDING', url: this.provider.authorizationUrl(`${text}.${this.mac(text).toString('base64url')}`, createHash('sha256').update(this.verifier(nonce)).digest('base64url')) };
  }

  /** The signed-in person must be the one who started; the state is valid once and for ten minutes. */
  async complete(tenantId: string, staffUid: string, query: { code?: unknown; state?: unknown; error?: unknown }): Promise<ConnectionState> {
    const [text, mac] = String(query.state ?? '').split('.');
    const given = Buffer.from(mac ?? '', 'base64url'), expected = this.mac(text ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new CalendarError('CALENDAR_STATE_INVALID');
    const [tenant, uid, nonce, expires] = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (tenant !== tenantId || uid !== staffUid || this.now() > expires) throw new CalendarError('CALENDAR_STATE_INVALID');
    if (!await this.store.useOnce(nonce)) throw new CalendarError('CALENDAR_STATE_USED');
    const id = this.id(tenantId, staffUid);
    if (query.error || typeof query.code !== 'string' || !query.code) { await this.store.save(id, { state: 'DISCONNECTED' }); return 'DISCONNECTED'; }
    try {
      const tokens = await this.provider.exchangeCode(query.code, this.verifier(nonce));
      await this.store.save(id, { state: 'CONNECTED', sealed: sealTokens(tokens, id, this.key) });
      return 'CONNECTED';
    } catch (error) { await this.store.save(id, { state: 'DISCONNECTED' }); throw error; }
  }
  async disconnect(tenantId: string, staffUid: string) { await this.store.save(this.id(tenantId, staffUid), { state: 'DISCONNECTED' }); }
  async status(tenantId: string, staffUid: string): Promise<ConnectionState> { return (await this.store.load(this.id(tenantId, staffUid)))?.state ?? 'DISCONNECTED'; }

  async sync(tenantId: string, staffUid: string, action: 'create' | 'update' | 'cancel', event: CalendarEvent): Promise<SyncResult> {
    const id = this.id(tenantId, staffUid), eventId = eventIdFor(tenantId, event.appointmentId);
    const connection = await this.store.load(id);
    if (connection?.state !== 'CONNECTED' || !connection.sealed) return { state: 'NOT_CONFIGURED', code: 'CALENDAR_NOT_CONNECTED' };
    let code = 'CALENDAR_UNAVAILABLE';
    try {
      let tokens = openTokens(connection.sealed, id, this.key), renewed = false;
      if (tokens.expiresAt - this.now() < REFRESH_BEFORE_MS) { tokens = await this.renew(id, tokens); renewed = true; }
      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
          if (action === 'cancel') await this.provider.cancel(tokens, eventId); else await this.provider[action](tokens, eventId, event);
          return { state: 'SYNCED', eventId };
        } catch (error) {
          code = (error as CalendarError).code ?? 'CALENDAR_UNAVAILABLE';
          if (code === 'CALENDAR_TOKEN_REJECTED' && !renewed) { tokens = await this.renew(id, tokens); renewed = true; continue; }
          if (!(error as CalendarError).retryable) throw error;
          if (attempt < ATTEMPTS) await this.wait(250 * 2 ** (attempt - 1));
        }
      }
      return { state: 'SYNC_PENDING', code };
    } catch (error) {
      code = (error as CalendarError).code ?? 'CALENDAR_FAILED';
      if (['CALENDAR_REAUTHORIZATION_REQUIRED', 'CALENDAR_TOKEN_REJECTED', 'CALENDAR_TOKEN_UNREADABLE'].includes(code)) await this.store.save(id, { state: 'REAUTHORIZATION_REQUIRED' });
      return { state: ['PROVIDER_CIRCUIT_OPEN', 'CALENDAR_UNAVAILABLE'].includes(code) ? 'SYNC_PENDING' : 'SYNC_FAILED', code };
    }
  }

  /** Simultaneous requests share one refresh. */
  private renew(id: string, tokens: Tokens): Promise<Tokens> {
    let running = this.refreshing.get(id);
    if (!running) {
      running = this.provider.refresh(tokens).then(async fresh => { await this.store.save(id, { state: 'CONNECTED', sealed: sealTokens(fresh, id, this.key) }); return fresh; })
        .finally(() => this.refreshing.delete(id));
      this.refreshing.set(id, running);
    }
    return running;
  }
}
