import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CANONICAL_ROUTES } from '../../config/canonicalRouting';
import { auditAccessibility, type A11yFinding } from '../a11yAudit';
import { apiLogin, closeBrowser, ORIGIN, realErrors, sessionWithToken, staffLogin, newSession, superAdminUser, type Session } from '../helpers';

/**
 * MR35 Phase 6 portal audit: every canonical route, opened by every kind of user, at desktop and phone width.
 * Run with E2E_PROFILES=audit npm run test:e2e. Writes the full matrix to PORTAL_AUDIT_OUT (or the kept E2E
 * directory). Synthetic users and data only.
 */
type Row = { role: string; route: string; width: number; finalPath: string; outcome: string; text: string; pageErrors: string[]; a11y: A11yFinding[]; overflowPx: number };
const rows: Row[] = [];
const routes = Object.values(CANONICAL_ROUTES);
const isProtected = (r: string) => /^\/(portal\/(dashboard|documents|collection|requests|appointments|profile)|staff\/(workspace|super-admin|forms|account-security)|admin\/(?!login)|staff$)/.test(r);
const sessions: Record<string, Session> = {};

async function visit(role: string, s: Session, route: string, width: number) {
  const { page } = s;
  s.errors.length = 0;
  await page.setViewportSize({ width, height: width < 768 ? 812 : 1000 });
  await page.goto(ORIGIN + route, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
  // The lazy route chunk and the session check render a loading fallback first; wait for real content.
  await page.waitForFunction(() => (document.body.innerText || '').trim().length > 40 && !/^\s*Loading/i.test(document.body.innerText), undefined, { timeout: 20000 }).catch(() => undefined);
  const body = await page.locator('body').innerText().catch(() => '');
  const hasPassword = await page.locator('input[type=password]').count().then(n => n > 0).catch(() => false);
  const finalPath = new URL(page.url()).pathname;
  // A protected route answers by refusing in place (the admin portal says "Access Restricted" or "403 · Access Denied",
  // the super administrator console "Super administrator access is required") or by sending the visitor back to their own area. Both count as refusals.
  const redirected = finalPath !== route && !(route === '/' && finalPath === '/');
  const outcome = /Resource Not Located/i.test(body) ? 'NOT_FOUND'
    : /403 · Access Denied|Access Denied|Access Restricted|Super administrator access is required/i.test(body) ? 'DENIED'
    : hasPassword ? 'SIGN_IN'
    : redirected ? `REDIRECTED ${finalPath}`
    : 'RENDERED';
  const overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  const a11y = outcome === 'NOT_FOUND' ? [] : await auditAccessibility(page);
  rows.push({ role, route, width, finalPath, outcome, text: body.replace(/\s+/g, ' ').slice(0, 160), pageErrors: realErrors(s).slice(0, 5), a11y, overflowPx });
}

beforeAll(async () => {
  sessions.anonymous = await newSession();
  sessions.client = await sessionWithToken(await apiLogin('e2e-client'), '/portal/dashboard');
  for (const [role, id] of [['accountant', 'e2e-acct'], ['reviewer', 'e2e-rev'], ['manager', 'e2e-mgr'], ['bookkeeper', 'e2e-bk'], ['admin', 'e2e-admin']] as const) sessions[role] = await staffLogin(id);
  sessions.superadmin = await sessionWithToken(await apiLogin(superAdminUser().id), '/admin/dashboard');
}, 600_000);
afterAll(async () => {
  const out = process.env.PORTAL_AUDIT_OUT || (process.env.E2E_DUMP_DIR ? `${process.env.E2E_DUMP_DIR}/portal-route-audit.json` : '');
  if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 2));
  await closeBrowser();
});

describe('portal route audit', () => {
  it('opens every canonical route for every role at desktop and phone width', async () => {
    // Each session has its own browser context, so three are audited at a time. Within a session the visits stay in order.
    const queue = Object.keys(sessions);
    const lane = async () => { for (let role = queue.shift(); role; role = queue.shift()) for (const route of routes) for (const width of [1440, 375]) await visit(role, sessions[role], route, width); };
    await Promise.all([lane(), lane(), lane()]);
    expect(rows.length).toBe(Object.keys(sessions).length * routes.length * 2);
  }, 1_800_000);

  it('never shows an uncaught page error', () => {
    expect(rows.filter(r => r.pageErrors.length).map(r => `${r.role} ${r.route} ${r.width}: ${r.pageErrors[0]}`)).toEqual([]);
  });

  it('resolves every canonical route (no not-found page)', () => {
    expect(rows.filter(r => r.outcome === 'NOT_FOUND').map(r => `${r.role} ${r.route}`)).toEqual([]);
  });

  it('never renders a protected page to someone who is not signed in', () => {
    expect(rows.filter(r => r.role === 'anonymous' && isProtected(r.route)
      && (r.outcome === 'RENDERED' || (r.outcome.startsWith('REDIRECTED') && isProtected(r.finalPath)))).map(r => `${r.route} -> ${r.finalPath}`)).toEqual([]);
  });

  it('renders every admin page to the super administrator, and to no other signed-in role', () => {
    const admin = rows.filter(r => /^\/admin\/(?!login|master)/.test(r.route) || r.route === '/staff/super-admin');
    expect(admin.filter(r => r.role === 'superadmin' && !(r.outcome === 'RENDERED' && r.finalPath === r.route)).map(r => `${r.route} ${r.width} -> ${r.finalPath} ${r.outcome}`)).toEqual([]);
    expect(admin.filter(r => !['superadmin', 'anonymous'].includes(r.role) && r.outcome === 'RENDERED').map(r => `${r.role} ${r.route}`)).toEqual([]);
  });

  it('never renders a staff or admin page to a client', () => {
    const staffArea = /^\/(staff|admin)(\/|$)/;
    expect(rows.filter(r => r.role === 'client' && staffArea.test(r.route) && !/login$/.test(r.route)
      && !(r.outcome === 'DENIED' || r.outcome === 'SIGN_IN' || (r.outcome.startsWith('REDIRECTED') && !staffArea.test(r.finalPath))))
      .map(r => `${r.route} -> ${r.finalPath} ${r.outcome}`)).toEqual([]);
  });

  it('never leaves a signed-in user on the staff sign-in address', () => {
    const signedIn = rows.filter(r => r.role !== 'anonymous' && r.route === '/staff/login');
    expect(signedIn.length).toBe((Object.keys(sessions).length - 1) * 2);
    expect(signedIn.filter(r => r.finalPath !== (r.role === 'client' ? '/portal' : r.role === 'superadmin' ? '/staff/super-admin' : '/staff')).map(r => `${r.role} ${r.width} -> ${r.finalPath}`)).toEqual([]);
  });

  it('has no automatically detectable accessibility defect on any rendered page', () => {
    const found = rows.filter(r => r.a11y.length).map(r => `${r.role} ${r.route} ${r.width}: ${r.a11y.slice(0, 3).map(f => `${f.rule} ${f.element}`).join('; ')}`);
    expect([...new Set(found)]).toEqual([]);
  });

  it('does not scroll sideways at phone width', () => {
    expect(rows.filter(r => r.width === 375 && r.overflowPx > 1).map(r => `${r.role} ${r.route}: ${r.overflowPx}px`)).toEqual([]);
  });
});
