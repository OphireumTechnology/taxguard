import { afterAll, expect, it } from 'vitest';
import { loaded, closeBrowser, newSession, staffLogin } from './helpers';

/** MR41: one file that does not arrive must not end in the crash screen of the whole workspace. */
afterAll(closeBrowser);
const PART = /\/AccountantWorkspace[^/]*\.(js|tsx)(\?|$)/;

it('a screen part that fails once is loaded again without the user doing anything', async () => {
  const s = await newSession(); let refused = 0;
  await s.page.route(PART, route => (refused++ === 0 ? route.abort('failed') : route.continue()));
  await staffLogin('e2e-acct', s);
  await s.page.locator('.tg-shell-navigation, nav').first().waitFor();
  expect(refused).toBeGreaterThan(1);
  await loaded(s);
  expect(await s.page.getByText('This screen could not be loaded').count()).toBe(0);
  expect(s.page.url()).toMatch(/\/staff/);
});

it('a screen part that keeps failing gives a clear message and a reload button, not an endless reload', async () => {
  const s = await newSession(); let refused = 0;
  await s.page.route(PART, route => { refused++; return route.abort('failed'); });
  await staffLogin('e2e-acct', s).catch(() => undefined);
  await s.page.getByRole('heading', { name: 'This screen could not be loaded' }).waitFor();
  const before = refused; await s.page.waitForTimeout(3000);
  expect(refused).toBe(before);
  await s.page.getByRole('button', { name: 'Reload Portal' }).waitFor();
  await s.page.unroute(PART);
  await s.page.getByRole('button', { name: 'Reload Portal' }).click();
  await s.page.getByRole('heading', { name: 'This screen could not be loaded' }).waitFor({ state: 'detached' });
  await s.page.locator('.tg-shell-navigation, nav').first().waitFor();
});
