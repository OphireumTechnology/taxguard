import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { auditAccessibility } from '../a11yAudit';
import { api, apiLogin, C, closeBrowser, dumpOnFailure, FOREIGN_CLIENT, freshCode, newSession, ORIGIN, realErrors, superAdminUser, T, user, type Session } from '../helpers';

/**
 * MR36 Phase 05: the super administrator in a real browser. Run with E2E_PROFILES=superadmin npm run test:e2e.
 * The account is created only by the authorized provisioning path (bootstrapSuperAdministrator, from the runner's
 * per-run random environment values); the test server never inserts a super administrator itself.
 */
const sa = superAdminUser();
let s: Session, token = '', adminToken = '';
const path = () => new URL(s.page.url()).pathname;
const center = () => s.page.getByTestId('super-admin-command-center');

async function submitAdminLogin(session: Session, id: string, code: () => Promise<string>) {
  const { page } = session; const u = user(id);
  await page.goto(ORIGIN + '/admin/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[autocomplete="username"]').fill(u.email);
  await page.locator('input[autocomplete="current-password"]').fill(u.password);
  await page.locator('button[type=submit]').click();
  const field = page.locator('input[autocomplete="one-time-code"]');
  await field.waitFor();
  await field.fill(await code());
  await page.locator('button[type=submit]').click();
}

beforeAll(async () => {
  s = await newSession();
  adminToken = await apiLogin('e2e-admin');
}, 120_000);
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(async () => { await closeBrowser(); });

describe('sign-in and MFA', () => {
  it('refuses a password without a valid authenticator code, then signs in with one', async () => {
    const valid = await freshCode(sa.id);
    const wrong = String((Number(valid) + 1) % 1_000_000).padStart(6, '0');
    await submitAdminLogin(s, sa.id, async () => wrong);
    await s.page.locator('[role=alert]').first().waitFor();
    expect(path()).toBe('/admin/login');
    expect(await center().count()).toBe(0);
    // The form must survive the attempt: remounting it dropped the code step and the message.
    expect(await s.page.locator('input[autocomplete="username"]').inputValue()).toBe(user(sa.id).email);

    await s.page.locator('input[autocomplete="one-time-code"]').fill(await freshCode(sa.id));
    await s.page.locator('button[type=submit]').click();
    await center().waitFor();
    expect(path()).toBe('/admin/dashboard');
    token = (await s.page.evaluate(() => localStorage.getItem('artax_session_token'))) ?? '';
    expect(token.length).toBeGreaterThan(20);
  });

  it('has a server-verified TOTP session with the privileged idle limit', async () => {
    const r = await api(token, 'GET', '/api/super-admin/session');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ user: { id: sa.id, role: 'super_admin', tenantId: T }, secondFactor: 'totp' });
    expect(r.body.session.idleTimeoutMinutes).toBeGreaterThan(0);
  });

  it('refuses a password alone at the API, and never names the role as verified', async () => {
    const u = user(sa.id);
    const r = await fetch(ORIGIN + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password, role: 'super_admin' }) });
    const body = await r.json();
    expect(body.mfaRequired).toBe(true);
    expect(body.token).toBeUndefined();
  });
});

describe('command center', () => {
  const modules: Array<[string, string]> = [['users', '/admin/users'], ['security', '/admin/security'], ['ai_control', '/admin/ai-control'], ['settings', '/admin/settings'],
    ['audit', '/admin/audit'], ['compliance', '/admin/dashboard'], ['readiness', '/admin/dashboard'], ['overview', '/admin/dashboard']];
  it.each(modules)('opens the %s module at %s with no page error or accessibility finding', async (id, route) => {
    s.errors.length = 0;
    const nav = s.page.getByTestId(`admin-nav-${id}`);
    await nav.click();
    await s.page.waitForURL(url => url.pathname === route);
    await s.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    expect(await nav.getAttribute('aria-current')).toBe('page');
    expect(realErrors(s)).toEqual([]);
    expect(await auditAccessibility(s.page)).toEqual([]);
  });

  it.each(modules.slice(0, 5))('keeps the %s module after opening %s directly', async (id, route) => {
    await s.page.goto(ORIGIN + route, { waitUntil: 'domcontentloaded' });
    await center().waitFor();
    expect(path()).toBe(route);
    expect(await s.page.getByTestId(`admin-nav-${id}`).getAttribute('aria-current')).toBe('page');
  });
});

describe('canonical routing', () => {
  it.each(['/staff/login', '/staff', '/staff/super-admin'])('%s ends on the super administrator console, without a loop', async route => {
    await s.page.goto(ORIGIN + route, { waitUntil: 'domcontentloaded' });
    await s.page.getByTestId('super-admin-console').waitFor();
    await s.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    expect(path()).toBe('/staff/super-admin');
    const settled = await s.page.evaluate(() => history.length);
    await s.page.waitForTimeout(1000);
    expect(await s.page.evaluate(() => history.length)).toBe(settled);
    expect(path()).toBe('/staff/super-admin');
  });

  it('/admin/login sends a signed-in super administrator to the command center', async () => {
    await s.page.goto(ORIGIN + '/admin/login', { waitUntil: 'domcontentloaded' });
    await center().waitFor();
    await s.page.waitForURL(url => url.pathname === '/admin/dashboard');
  });
});

describe('own account security', () => {
  // The route guard used to send a super administrator away from the only page with their own sessions.
  it('opens from the console, survives a reload, and stays closed for a local session like every other staff role', async () => {
    await s.page.goto(ORIGIN + '/staff/super-admin', { waitUntil: 'domcontentloaded' });
    await s.page.getByRole('button', { name: 'Account security' }).click();
    const heading = s.page.getByRole('heading', { name: 'Account security', level: 1 });
    await heading.waitFor();
    await s.page.reload({ waitUntil: 'domcontentloaded' });
    await heading.waitFor();
    await s.page.getByText('Account security tools are not enabled in this environment.').waitFor();
    expect(path()).toBe('/staff/account-security');
    // The server refuses a local session here. With a durable session, on real PostgreSQL: uncoveredProductionRpcs.db.test.ts.
    expect((await api(token, 'GET', '/api/staff-access/sessions')).status).toBe(401);
  });
});

describe('dashboard inspection', () => {
  it('opens every dashboard from the console, records each view, and never changes the role', async () => {
    await s.page.goto(ORIGIN + '/staff/super-admin?dashboard=super_admin', { waitUntil: 'domcontentloaded' });
    const select = s.page.getByLabel('Select dashboard');
    await select.waitFor();
    const ids = await select.locator('option').evaluateAll(options => options.map(o => (o as HTMLOptionElement).value));
    expect(ids.length).toBeGreaterThan(8);
    for (const id of ids) {
      const recorded = s.page.waitForResponse(r => r.url().endsWith('/api/super-admin/dashboard-views') && r.request().postData()?.includes(`"${id}"`) === true);
      // The first option is already selected: move away and back so that its view is recorded too.
      if ((await select.inputValue()) === id) await select.selectOption(ids[1]);
      await select.selectOption(id);
      expect((await recorded).status(), id).toBe(201);
      if (id !== 'super_admin') await s.page.getByTestId('inspection-banner').waitFor();
    }
    expect((await api(token, 'GET', '/api/super-admin/session')).body.user.role).toBe('super_admin');
  });

  it('never opens a client dashboard for an administrator', async () => {
    await s.page.goto(ORIGIN + '/staff/super-admin?dashboard=client', { waitUntil: 'domcontentloaded' });
    await s.page.getByTestId('dashboard-unavailable').waitFor();
  });
});

describe('authority boundaries', () => {
  it('refuses the super administrator API to everyone else', async () => {
    expect((await fetch(ORIGIN + '/api/super-admin/session')).status).toBe(401);
    for (const id of ['e2e-admin', 'e2e-mgr', 'e2e-acct', 'e2e-client']) {
      const t = id === 'e2e-admin' ? adminToken : await apiLogin(id);
      expect((await api(t, 'GET', '/api/super-admin/session')).status, id).toBe(403);
      expect((await api(t, 'POST', '/api/super-admin/dashboard-views', { dashboard: 'super_admin' })).status, id).toBe(403);
    }
  });

  it('gives an ordinary administrator no way to invite or become a super administrator', async () => {
    for (const role of ['super_admin', 'super_administrator', 'SUPER_ADMIN']) {
      const r = await api(adminToken, 'POST', '/api/staff-access/invitations', { email: 'synthetic-escalation@example.test', name: 'Synthetic Escalation', role });
      expect(r.status, role).toBeGreaterThanOrEqual(400);
      expect(r.status, role).toBeLessThan(500);
    }
    // The legacy role and status routes are retired where durable practice storage is configured.
    const legacy = await api(adminToken, 'PATCH', '/api/admin/users/e2e-admin/status', { status: 'active', role: 'super_admin', reason: 'synthetic escalation attempt', confirmation: true });
    expect(legacy).toMatchObject({ status: 410, body: { code: 'LEGACY_ROUTE_RETIRED' } });
    expect((await api(adminToken, 'GET', '/api/super-admin/session')).status).toBe(403);
    expect((await api(adminToken, 'GET', '/api/auth/me')).body.user.role).toBe('admin');
  });

  it('signs an ordinary administrator out of the super administrator portal', async () => {
    const other = await newSession();
    await submitAdminLogin(other, 'e2e-admin', () => freshCode('e2e-admin'));
    await other.page.getByText(/restricted to authorized Super Administrator accounts/).waitFor();
    expect(await other.page.getByTestId('super-admin-command-center').count()).toBe(0);
    expect(await other.page.evaluate(() => localStorage.getItem('artax_session_token'))).toBeFalsy();
    await other.context.close();
  });

  it('keeps the super administrator inside their own tenant', async () => {
    const staff = await api(token, 'GET', '/api/staff-access/members?limit=50');
    expect(staff.status).toBe(200);
    expect(staff.body.source).toBe('durable');
    expect(staff.body.items.length).toBeGreaterThan(1);
    expect(JSON.stringify(staff.body)).not.toMatch(/foreign/i);
    // The same address answers for a client of this tenant, so the refusal is about the tenant.
    const read = async (client: string) => (await api(token, 'GET', `/api/practice/clients/${client}`)).status;
    expect(await read(C)).toBe(200);
    expect([403, 404]).toContain(await read(FOREIGN_CLIENT));
  });

  it('cannot be suspended or signed out by an administrator, and cannot impersonate a client', async () => {
    const attempts: Array<[string, string, unknown]> = [
      ['POST', `/api/staff-access/members/${sa.id}/status`, { action: 'suspend', reason: 'Synthetic lockout attempt' }],
      ['POST', `/api/staff-access/members/${sa.id}/sessions/revoke`, { reason: 'Synthetic lockout attempt' }]];
    for (const t of [adminToken, token]) for (const [method, p, body] of attempts) {
      const r = await api(t, method as 'POST', p, body);
      expect(r.status, p).toBeGreaterThanOrEqual(400);
      expect(r.status, p).toBeLessThan(500);
    }
    expect((await api(token, 'POST', '/api/admin/impersonate/e2e-client')).status).toBe(403);
    expect((await api(token, 'GET', '/api/super-admin/session')).status).toBe(200);
  });
});

describe('recovery and sign-out', () => {
  it('offers no password recovery without a commissioned identity provider', async () => {
    const other = await newSession();
    await other.page.goto(ORIGIN + '/admin/login?mode=recovery', { waitUntil: 'domcontentloaded' });
    const submit = other.page.locator('button[type=submit]');
    await submit.waitFor();
    expect(await submit.isDisabled()).toBe(true);
    await other.context.close();
  });

  it('ends the server session on sign-out', async () => {
    await s.page.goto(ORIGIN + '/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await center().waitFor();
    await s.page.getByRole('button', { name: 'Sign Out' }).click();
    await s.page.waitForURL(url => url.pathname === '/admin/login');
    expect((await api(token, 'GET', '/api/super-admin/session')).status).toBe(401);
    await s.page.goto(ORIGIN + '/admin/users', { waitUntil: 'domcontentloaded' });
    await s.page.locator('input[type=password]').waitFor();
    expect(await center().count()).toBe(0);
  });
});
