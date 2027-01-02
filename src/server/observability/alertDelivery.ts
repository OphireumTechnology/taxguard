import { createHmac, randomUUID } from 'node:crypto';
import { circuitFor } from '../integrations/circuitBreaker';

/**
 * Sends each change of an operational alert to one HTTPS endpoint the owner chooses (an on-call or chat service).
 *
 * - Off until TAXGUARD_ALERT_WEBHOOK_URL and TAXGUARD_ALERT_WEBHOOK_SECRET are both set. A bad value is reported as
 *   MISCONFIGURED and nothing is sent.
 * - The body is the same line the log carries: condition codes, counts and a time. No tenant, client, URL or message.
 * - Signed: X-TaxGuard-Signature is the HMAC-SHA256 of "<timestamp>.<body>". The Idempotency-Key stays the same when a
 *   send is repeated, so the receiver can drop duplicates and refuse old timestamps.
 * - At most three attempts of five seconds each, one at a time, and at most 100 waiting. A failed delivery is counted
 *   and logged; it never blocks or fails the application.
 */
export type DeliveryState = 'NOT_CONFIGURED' | 'MISCONFIGURED' | 'CONFIGURED';
export interface AlertDelivery {
  readonly state: DeliveryState;
  send(line: string): void;
  /** Resolves when nothing is waiting. For shutdown and tests. */
  idle(): Promise<void>;
  counts(): { delivered: number; failed: number; dropped: number };
}
interface Options { transport?: typeof fetch; wait?: (ms: number) => Promise<void>; now?: () => Date; log?: (line: string) => void }

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
function endpoint(raw: string, production: boolean): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.username || url.password || url.hash) return null;
  return url.protocol === 'https:' || (!production && url.protocol === 'http:' && LOOPBACK.has(url.hostname)) ? url.href : null;
}

export function createAlertDelivery(env: Record<string, string | undefined>, options: Options = {}): AlertDelivery {
  const rawUrl = env.TAXGUARD_ALERT_WEBHOOK_URL?.trim() ?? '', secret = env.TAXGUARD_ALERT_WEBHOOK_SECRET ?? '';
  const url = endpoint(rawUrl, env.NODE_ENV === 'production');
  const state: DeliveryState = !rawUrl && !secret ? 'NOT_CONFIGURED' : url && secret.length >= 32 ? 'CONFIGURED' : 'MISCONFIGURED';
  const counts = { delivered: 0, failed: 0, dropped: 0 };
  if (state !== 'CONFIGURED' || !url) return { state, send: () => undefined, idle: async () => undefined, counts: () => ({ ...counts }) };

  const transport = options.transport ?? fetch;
  const wait = options.wait ?? (ms => new Promise<void>(resolve => { setTimeout(resolve, ms).unref?.(); }));
  const now = options.now ?? (() => new Date());
  const log = options.log ?? (line => { process.stdout.write(line + '\n'); });
  const circuit = circuitFor('ALERT_WEBHOOK', transport);
  const waiting: Array<{ id: string; body: string }> = [];
  let running: Promise<void> | null = null;

  const post = async ({ id, body }: { id: string; body: string }) => {
    const timestamp = now().toISOString();
    const response = await transport(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), body,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': id, 'X-TaxGuard-Timestamp': timestamp,
        'X-TaxGuard-Signature': 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex') },
    });
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw Object.assign(new Error('ALERT_DELIVERY_REFUSED'), { permanent: response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status) });
  };
  const deliver = async (item: { id: string; body: string }) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { await circuit.run(() => post(item)); counts.delivered++; return; }
      catch (error) {
        if ((error as { permanent?: boolean }).permanent || (error as { code?: string }).code === 'PROVIDER_CIRCUIT_OPEN') break;
        if (attempt < 3) await wait(attempt * 1000);
      }
    }
    counts.failed++;
    log(JSON.stringify({ type: 'taxguard.alert_delivery_failed', failed: counts.failed, at: now().toISOString() }));
  };
  const drain = async () => { for (let item = waiting.shift(); item; item = waiting.shift()) await deliver(item); };
  return {
    state,
    send(line) {
      if (waiting.length >= 100) { counts.dropped++; return; }
      waiting.push({ id: randomUUID(), body: line });
      running ??= drain().finally(() => { running = null; });
    },
    idle: async () => { while (running) await running; },
    counts: () => ({ ...counts }),
  };
}
