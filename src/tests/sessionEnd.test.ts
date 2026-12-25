import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { withSessionEnd } from '../utils/sessionEnd';

const answer = (status: number, code?: string) => new Response(JSON.stringify(code ? { code } : {}), { status, headers: { 'content-type': 'application/json' } });
async function ask(response: Response, { token = 'one', stored = 'one' as string | null, url = '/api/billing/clients/c1/invoice-pages' } = {}) {
  const end = vi.fn();
  const got = await withSessionEnd(async () => response, { current: () => stored, end })(url, token ? { headers: { Authorization: 'Bearer ' + token } } : undefined);
  expect(end).not.toHaveBeenCalled(); // the caller reads its answer first
  await got.json(); await new Promise(resolve => setTimeout(resolve, 1));
  return end.mock.calls.length;
}

describe('end of a session, for every request of the website', () => {
  it.each([[401, 'SESSION_INVALID'], [401, 'SESSION_EXPIRED'], [401, 'SESSION_REVOKED'], [401, 'AUTH_REQUIRED'], [403, 'STAFF_MFA_REQUIRED'], [403, 'ACCOUNT_DISABLED']])('%s %s ends it', async (status, code) => {
    expect(await ask(answer(status, code))).toBe(1);
  });
  it.each([[401, 'INVALID_CREDENTIALS'], [401, 'INVALID_MFA_CODE'], [401, undefined], [403, 'BILLING_ACCESS_DENIED'], [503, 'AUTH_UNAVAILABLE'], [429, 'RATE_LIMITED'], [200, 'SESSION_INVALID']])('%s %s does not', async (status, code) => {
    expect(await ask(answer(status, code))).toBe(0);
  });
  it('leaves a newer session, a request without a session and other addresses alone', async () => {
    expect(await ask(answer(401, 'SESSION_INVALID'), { stored: 'two' })).toBe(0);
    expect(await ask(answer(401, 'AUTH_REQUIRED'), { token: '' })).toBe(0);
    expect(await ask(answer(401, 'SESSION_INVALID'), { url: 'https://files.example.test/x?next=/api/x' })).toBe(0);
  });
  it('is in place before the first screen starts', () => {
    const main = readFileSync('src/main.tsx', 'utf8');
    expect(main).toMatch(/window\.fetch = withSessionEnd\(withReadTimeLimit\(window\.fetch/);
    expect(main.indexOf('withSessionEnd(')).toBeLessThan(main.indexOf('createRoot(rootElem'));
  });
});
