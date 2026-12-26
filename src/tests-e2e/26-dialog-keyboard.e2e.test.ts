import { afterAll, afterEach, expect, it } from 'vitest';
import { closeBrowser, dumpOnFailure, newSession, ORIGIN } from './helpers';

afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(closeBrowser);

// Every pop-up window of the live screens uses the same layer (src/tests/dialogLayers.test.ts); this is what it does.
it('a pop-up window is announced, keeps the keyboard inside, closes with Escape and gives the focus back', async () => {
  const s = await newSession(), { page } = s; await page.goto(ORIGIN + '/');
  const opener = page.getByRole('button', { name: 'Cookie Preferences' }); await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Cookie and Privacy Preferences' }); await dialog.waitFor();
  const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest('[role=dialog]')));
  expect(await inside()).toBe(true);
  for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); expect(await inside(), `Tab ${i + 1}`).toBe(true); }
  for (let i = 0; i < 25; i++) { await page.keyboard.press('Shift+Tab'); expect(await inside(), `Shift+Tab ${i + 1}`).toBe(true); }
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
  expect(await opener.evaluate(e => e === document.activeElement)).toBe(true);
  await s.context.close();
});
