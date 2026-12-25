import { afterAll, afterEach, expect, it } from 'vitest';
import { closeBrowser, dumpOnFailure, newSession, ORIGIN, sees } from './helpers';

// D97: the form asks for no file it cannot send, and says "received" only with a number from the server.
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(closeBrowser);

it('a visitor applies; the page shows the number the server gave, and a refusal is shown as a refusal', async () => {
  const s = await newSession(), { page } = s;
  await page.goto(ORIGIN + '/careers', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Apply Now' }).first().click();
  await sees(page, /This form cannot send a file/);
  expect(await page.locator('input[type=file]').count()).toBe(0);
  await page.getByLabel('Full Legal Name *').fill('Synthetic Applicant');
  await page.getByLabel('Email Address *').fill('applicant@example.test');
  await page.getByLabel('Phone Number').last().fill('8035550199');
  await page.getByLabel('Brief Cover Note').fill('Synthetic cover note');
  await page.route('**/api/careers/apply', r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Synthetic outage"}' }), { times: 1 });
  const submit = page.getByRole('button', { name: 'Submit Job Application' });
  await submit.click();
  await page.getByRole('alert').waitFor();
  expect(await page.getByText('Application Received!').count()).toBe(0);
  const [answer] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/careers/apply')), submit.click()]);
  expect(answer.request().postDataJSON()).toMatchObject({ fullName: 'Synthetic Applicant', coverLetter: 'Synthetic cover note' });
  expect(answer.request().postDataJSON()).not.toHaveProperty('resumeFileName');
  expect(answer.status()).toBe(201);
  await sees(page, `Application ID: ${(await answer.json()).applicantId}`);
  await s.context.close();
});
