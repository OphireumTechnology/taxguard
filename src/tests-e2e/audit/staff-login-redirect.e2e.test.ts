import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeBrowser, launch, ORIGIN, staffLogin, type Session } from '../helpers';

/**
 * A signed-in staff user of any role who opens /staff/login is sent to the staff workspace, and the address bar says so.
 * Synthetic users only. Run with E2E_PROFILES=audit npm run test:e2e.
 */
const STAFF = [['accountant', 'e2e-acct'], ['reviewer', 'e2e-rev'], ['manager', 'e2e-mgr'], ['bookkeeper', 'e2e-bk'], ['admin', 'e2e-admin']] as const;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  await launch();
  await Promise.all(STAFF.map(async ([role, id]) => {
    const s = sessions[role] = await staffLogin(id);
    // Every history write with its caller, so a failure names the code that moved the URL.
    await s.context.addInitScript(() => {
      const log: string[] = (window as any).__urlWrites = [];
      for (const m of ['pushState', 'replaceState'] as const) {
        const original = history[m].bind(history);
        history[m] = (state: any, title: string, url?: string | URL | null) => {
          log.push(`${Math.round(performance.now())}ms ${m} ${url} ${(new Error().stack || '').split('\n').slice(2, 4).map(l => l.trim().replace(/https?:\/\/[^/]+/, '')).join(' < ')}`);
          original(state, title, url);
        };
      }
    });
  }));
}, 300_000);
afterAll(closeBrowser);

describe('signed-in staff on /staff/login', () => {
  for (const [role] of STAFF) for (const width of [1440, 375]) it(`${role} at ${width}px ends on /staff`, async () => {
    const { page } = sessions[role];
    await page.setViewportSize({ width, height: width < 768 ? 812 : 1000 });
    // The late mount is a race, so each case opens the page several times.
    for (let attempt = 0; attempt < 4; attempt++) {
      await page.goto(ORIGIN + '/staff/login', { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
      await page.waitForFunction(() => (document.body.innerText || '').trim().length > 40 && !/^\s*Loading/i.test(document.body.innerText), undefined, { timeout: 20000 });
      const writes = await page.evaluate(() => (window as any).__urlWrites as string[]);
      expect(await page.locator('input[type=password]').count(), writes.join('\n')).toBe(0);
      expect(new URL(page.url()).pathname, writes.join('\n')).toBe('/staff');
    }
  });
});
