import fs from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { auditAccessibility } from '../a11yAudit';
import { apiLogin, closeBrowser, ORIGIN, realErrors, sessionWithToken, staffLogin, superAdminUser, type Session } from '../helpers';

/**
 * MR41 Phase 4: every entry of every portal menu, and every tab on the screen behind it, opened by every role.
 * The route audit only opens addresses; most screens have none of their own. It presses menu entries and tabs only.
 * Not here: the super administrator's console, which has a list instead of a menu (superadmin suite), and the AI
 * Command Center, which needs the AI database (provider suite 16).
 * Writes the matrix to MENU_SWEEP_OUT (or the kept E2E directory). Synthetic users and data only.
 */
type Row = { role: string; start: string; menu: string; tab: string; heading: string; characters: number; problems: string[] };
const rows: Row[] = [];
const sessions: Record<string, { s: Session; starts: string[] }> = {};
const MENU = 'nav button:visible, nav a:visible, aside nav button:visible, [role="navigation"] button:visible';
const SKIP = /sign out|log ?out|collapse|expand|open navigation|close navigation|next page|first page|previous/i;

/** This profile has no AI database (suite 19): those requests must be refused, and the screen must say so. */
const refusedOpenly = (a: { status: number; path: string }, text: string) => a.status === 503 && a.path.startsWith('/api/ai-governance/') && /unavailable|could not be loaded|not available/i.test(text);

async function settle(s: Session) {
  await s.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await s.page.waitForFunction(() => { const t = document.querySelector('main')?.innerText.trim() ?? ''; return t.length >= 60 && !/^Loading/i.test(t); }, undefined, { timeout: 10_000 }).catch(() => undefined);
}
async function names(s: Session, selector: string) {
  const found = await s.page.locator(selector).evaluateAll(all => all.map(e => ((e.getAttribute('aria-label') || (e as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim()) + ((e as HTMLButtonElement).disabled ? '\u0000' : '')));
  return found.map((name, index) => ({ name, index })).filter(x => x.name && !x.name.endsWith('\u0000') && !SKIP.test(x.name));
}
async function record(role: string, s: Session, start: string, menu: string, tab: string, from: number) {
  await settle(s);
  // While one screen replaces another there is a short moment with neither: read only when the text stays the same.
  const read = () => s.page.locator('main, #root').first().innerText().catch(() => '');
  let text = await read();
  for (let i = 0; i < 20; i++) { await s.page.waitForTimeout(150); const now = await read(); if (now === text && now.trim().length >= 60) break; text = now; }
  const problems = [
    ...realErrors(s).map(e => 'page error: ' + e.slice(0, 200)),
    ...s.api.slice(from).filter(a => a.status >= 500 || a.status === 404 || a.status === 410).filter(a => !refusedOpenly(a, text)).map(a => `${a.status} ${a.method} ${a.path.split('?')[0]}`),
    ...(text.trim().length < 60 ? ['almost empty screen'] : []),
    ...(/something went wrong|unexpected application error/i.test(text) ? ['error screen'] : []),
    ...(await auditAccessibility(s.page)).slice(0, 3).map(f => `accessibility: ${f.rule} ${f.element}`),
  ];
  rows.push({ role, start, menu, tab, heading: (await s.page.locator('main h1, main h2, h1').first().innerText({ timeout: 1000 }).catch(() => '')).replace(/\s+/g, ' ').slice(0, 80), characters: text.length, problems: [...new Set(problems)] });
}
async function sweep(role: string, s: Session, start: string) {
  await s.page.setViewportSize({ width: 1440, height: 1000 });
  const open = async () => { await s.page.goto(ORIGIN + start, { waitUntil: 'domcontentloaded' }); await s.page.locator('nav').first().waitFor(); await settle(s); };
  await open();
  for (const entry of await names(s, MENU)) {
    // A menu group that was folded away moves the others: look the entry up again by its name.
    let at = (await names(s, MENU)).find(x => x.name === entry.name);
    if (!at) { await open(); at = (await names(s, MENU)).find(x => x.name === entry.name); }
    if (!at) { rows.push({ role, start, menu: entry.name, tab: '', heading: '', characters: 0, problems: ['entry disappeared'] }); continue; }
    s.errors.length = 0; let from = s.api.length;
    const button = s.page.locator(MENU).nth(at.index), folds = await button.getAttribute('aria-expanded');
    await button.click();
    if (folds === 'true') await s.page.locator(MENU).nth(at.index).click(); // a group title: folded and unfolded again
    await record(role, s, start, entry.name, '', from);
    const TABS = 'main [role="tab"]:visible';
    for (const tab of await names(s, TABS)) {
      if ((await names(s, TABS)).find(x => x.index === tab.index)?.name !== tab.name) continue;
      s.errors.length = 0; from = s.api.length;
      await s.page.locator(TABS).nth(tab.index).click();
      await record(role, s, start, entry.name, tab.name, from);
    }
  }
}

beforeAll(async () => {
  sessions.client = { s: await sessionWithToken(await apiLogin('e2e-client'), '/portal/dashboard'), starts: ['/portal/dashboard'] };
  for (const [role, id] of [['accountant', 'e2e-acct'], ['reviewer', 'e2e-rev'], ['manager', 'e2e-mgr'], ['bookkeeper', 'e2e-bk'], ['admin', 'e2e-admin']] as const) sessions[role] = { s: await staffLogin(id), starts: ['/staff', '/staff/forms'] };
  sessions.superadmin = { s: await sessionWithToken(await apiLogin(superAdminUser().id), '/staff/super-admin'), starts: ['/admin/dashboard'] };
}, 600_000);
afterAll(async () => {
  const out = process.env.MENU_SWEEP_OUT || (process.env.E2E_DUMP_DIR ? `${process.env.E2E_DUMP_DIR}/menu-sweep.json` : '');
  if (out) fs.writeFileSync(out, JSON.stringify(rows, null, 2));
  await closeBrowser();
});

it('opens every menu entry and tab for every role', async () => {
  const queue = Object.keys(sessions);
  const lane = async () => { for (let role = queue.shift(); role; role = queue.shift()) for (const start of sessions[role].starts) await sweep(role, sessions[role].s, start); };
  await Promise.all([lane(), lane(), lane()]);
  for (const [role, { starts }] of Object.entries(sessions)) for (const start of starts) expect(rows.filter(r => r.role === role && r.start === start).length, `${role} ${start}`).toBeGreaterThan(0);
}, 1_800_000);

it('no menu entry or tab leads to an error, a missing request or an empty screen', () => {
  expect(rows.filter(r => r.problems.length).map(r => `${r.role} ${r.start} ${r.menu} / ${r.tab}: ${r.problems.join('; ')}`)).toEqual([]);
});
