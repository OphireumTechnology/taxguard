import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ORIGIN,
  T,
  C,
  FOREIGN_CLIENT,
  api,
  apiLogin,
  closeBrowser,
  control,
  dumpOnFailure,
  ensureStaffed,
  loaded,
  openModule,
  realErrors,
  sees,
  staffLogin,
  type Session,
} from './helpers';

// R12 least-privilege UI and durable-vault contract verification through the real UI, server.ts,
// and embedded PostgreSQL. Synthetic data only.
// Note: postgresApp.ts (vaultAndOperationsRoutes.ts) implements the full R12 -> Stage 10 pipeline
// (covered by r12RecordFactHttp.test.ts, mr53R12Stage10Hardening.test.ts, and r12Stage10Concurrency.db.test.ts).
// server.ts (vault.routes.ts) does not yet mount POST .../extractions/:fieldId/record (AG-D025), so this
// E2E spec verifies: (1) practice_manager never sees the promote control (AG-D024) and gets 403,
// (2) assigned accountant gets a truthful unavailable alert instead of fake success or a misleading
// "not authorized" message, and (3) cross-client access fails closed with clean UI reload persistence.
const Y = 2025;
const FILE = 'synthetic-r12-w2.pdf';
let mgr: Session;
let acct: Session;
let mgrToken = '';
let acctToken = '';
let clientToken = '';
let engagementId = '';
let documentId = '';
let fieldId = '';

beforeAll(async () => {
  mgr = await staffLogin('e2e-mgr');
  mgrToken = (await mgr.page.evaluate(() => localStorage.getItem('artax_session_token')))!;
  acct = await staffLogin('e2e-acct');
  acctToken = (await acct.page.evaluate(() => localStorage.getItem('artax_session_token')))!;
  clientToken = await apiLogin('e2e-client');
  engagementId = await ensureStaffed(mgrToken);
});

afterEach(async (ctx) => {
  if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name);
});

afterAll(async () => {
  await closeBrowser();
});

describe('R12 Document Review least-privilege and durable-vault contract (browser E2E)', () => {
  it('hides tax fact promotion from practice managers (AG-D024) and refuses API access', async () => {
    const query = new URLSearchParams({
      engagementId,
      taxYear: String(Y),
      category: 'income',
      fileName: FILE,
    });
    const uploaded = await fetch(ORIGIN + `/api/vault/clients/${C}/documents?` + query, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${clientToken}`,
        'Content-Type': 'application/pdf',
        'Idempotency-Key': 'e2e-r12-upload-v1',
      },
      body: '%PDF-1.4\nSynthetic R12 W-2 v1\n%%EOF',
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
    expect(uploaded.status).toBe(201);
    documentId = uploaded.body.documentId;

    const c = control();
    expect((await fetch(c.origin + '/e2e/scan', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: T, client: C, documentId, version: 1, result: 'CLEAN' }),
    })).status).toBe(200);
    expect((await fetch(c.origin + '/e2e/ocr', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({
        tenant: T,
        client: C,
        documentId,
        version: 1,
        fields: [{ fieldKey: 'w2.box1_wages', value: '64250.00', confidence: 0.94, page: 1 }],
      }),
    })).status).toBe(200);

    const detailBefore = await api(acctToken, 'GET', `/api/vault/clients/${C}/documents/${documentId}`);
    expect(detailBefore.status).toBe(200);
    fieldId = detailBefore.body.extractions.find((e: any) => e.fieldKey === 'w2.box1_wages').fieldId;

    // Cross-client isolation fails closed
    const cross = await api(acctToken, 'POST', `/api/vault/clients/${FOREIGN_CLIENT}/extractions/${fieldId}/record`, {
      category: 'income',
      subcategory: 'w2.box1_wages',
      description: 'Unauthorized cross-client attempt',
    });
    expect(cross.status).toBeGreaterThanOrEqual(403);

    // Practice manager cannot promote certified tax facts (API 403)
    const mgrPromote = await api(mgrToken, 'POST', `/api/vault/clients/${C}/extractions/${fieldId}/record`, {
      category: 'income',
      subcategory: 'w2.box1_wages',
      description: 'Manager unauthorized promotion attempt',
    });
    expect(mgrPromote.status).toBe(403);

    // Manager accepts the document in Document Review and sees no forbidden promote button
    await openModule(mgr.page, 'Document Review');
    await loaded(mgr);
    await mgr.page.getByRole('row', { name: new RegExp(FILE) }).getByRole('button', { name: 'Review' }).click();
    await mgr.page.getByRole('button', { name: 'Accept document' }).click();
    await sees(mgr.page, 'Document accepted.');

    await mgr.page.getByRole('row', { name: new RegExp(FILE) }).getByRole('button', { name: 'Review' }).click();
    await mgr.page.getByRole('button', { name: 'Accept', exact: true }).click();
    await sees(mgr.page, 'Value accepted.');
    expect(await mgr.page.getByRole('button', { name: 'Record as tax fact' }).count()).toBe(0);
    await sees(mgr.page, /Promoting this verified value to a certified tax fact requires an assigned accountant/);
    expect(realErrors(mgr)).toEqual([]);
  });

  it('surfaces a truthful unavailable alert on server.ts durable vault when an assigned accountant requests fact promotion (AG-D025)', async () => {
    const c = control();
    const acctQuery = new URLSearchParams({
      engagementId,
      taxYear: String(Y),
      category: 'income',
      fileName: 'synthetic-r12-acct-w2.pdf',
    });
    const acctUploaded = await fetch(ORIGIN + `/api/vault/clients/${C}/documents?` + acctQuery, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${clientToken}`,
        'Content-Type': 'application/pdf',
        'Idempotency-Key': 'e2e-r12-acct-upload-v1',
      },
      body: '%PDF-1.4\nSynthetic R12 Accountant W-2 v1\n%%EOF',
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
    expect(acctUploaded.status).toBe(201);
    documentId = acctUploaded.body.documentId;

    expect((await fetch(c.origin + '/e2e/scan', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: T, client: C, documentId, version: 1, result: 'CLEAN' }),
    })).status).toBe(200);
    expect((await fetch(c.origin + '/e2e/ocr', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({
        tenant: T,
        client: C,
        documentId,
        version: 1,
        fields: [{ fieldKey: 'w2.box1_wages', value: '64250.00', confidence: 0.96, page: 1 }],
      }),
    })).status).toBe(200);

    const { page } = acct;
    // Simulate an unmigrated backend returning API_ROUTE_NOT_FOUND so the negative AG-D025 UX contract stays covered.
    await page.route('**/api/vault/clients/*/extractions/*/record', (route) =>
      route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'API_ROUTE_NOT_FOUND' }) }),
    );
    await page.reload();
    await loaded(acct);
    await page.getByRole('row', { name: /synthetic-r12-acct-w2\.pdf/ }).getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Accept document' }).click();
    await sees(page, 'Document accepted.');

    await page.getByRole('row', { name: /synthetic-r12-acct-w2\.pdf/ }).getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await sees(page, 'Value accepted.');

    const recordGroup = page.getByRole('group', { name: 'Record w2.box1_wages as certified tax fact' });
    await recordGroup.waitFor();
    await recordGroup.getByLabel('Description').fill('Synthetic E2E certified W-2 wages');
    await recordGroup.getByRole('button', { name: 'Record as tax fact' }).click();

    // Must fail closed with truthful backend-availability wording, never fake success or "not authorized"
    const alert = page.getByRole('alert');
    await alert.filter({ hasText: 'Promoting extracted values to certified tax facts is not yet enabled on the durable vault backend.' }).waitFor();
    expect(await page.getByText('Certified tax fact recorded.').count()).toBe(0);
    expect(await page.getByText('You are not authorized for this document.').count()).toBe(0);
    await page.unroute('**/api/vault/clients/*/extractions/*/record');

    // Reload persistence: no stale banner, no page errors
    await page.reload();
    await loaded(acct);
    expect(realErrors(acct)).toEqual([]);
  });
});
