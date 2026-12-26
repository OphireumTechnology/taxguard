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
  realErrors,
  sees,
  staffLogin,
  type Session,
} from './helpers';

// Positive-path durable R12 browser acceptance (MR55 Section 9) against real server.ts,
// proposal 20261227090000_taxguard_reviewed_facts_lineage.sql, and embedded PostgreSQL.
// Synthetic data only.
const Y = 2025;
const FILE = 'synthetic-r12-positive-w2.pdf';
let mgrToken = '';
let acct: Session;
let acctToken = '';
let clientToken = '';
let engagementId = '';
let documentId = '';
let fieldId = '';

beforeAll(async () => {
  mgrToken = await apiLogin('e2e-mgr');
  clientToken = await apiLogin('e2e-client');
  engagementId = await ensureStaffed(mgrToken);
  acct = await staffLogin('e2e-acct');
  acctToken = (await acct.page.evaluate(() => localStorage.getItem('artax_session_token')))!;
});

afterEach(async (ctx) => {
  if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name);
});

afterAll(async () => {
  await closeBrowser();
});

describe('R12 durable positive-path browser acceptance (proposal 20261227090000)', () => {
  it('promotes a verified OCR extraction via assigned accountant UI, persists exact version lineage, and blocks duplicates/manager/cross-client', async () => {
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
        'Idempotency-Key': 'e2e-r12-pos-upload-v1',
      },
      body: '%PDF-1.4\nSynthetic R12 Positive W-2 v1\n%%EOF',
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
        fields: [{ fieldKey: 'w2.box1_wages', value: '71500.25', confidence: 0.97, page: 1 }],
      }),
    })).status).toBe(200);

    const detail = await api(acctToken, 'GET', `/api/vault/clients/${C}/documents/${documentId}`);
    expect(detail.status).toBe(200);
    fieldId = detail.body.extractions.find((e: any) => e.fieldKey === 'w2.box1_wages').fieldId;

    // Cross-client & practice_manager denied before promotion
    expect((await api(acctToken, 'POST', `/api/vault/clients/${FOREIGN_CLIENT}/extractions/${fieldId}/record`, {
      category: 'income', subcategory: 'w2.box1_wages', description: 'Cross client blocked',
    })).status).toBeGreaterThanOrEqual(403);
    expect((await api(mgrToken, 'POST', `/api/vault/clients/${C}/extractions/${fieldId}/record`, {
      category: 'income', subcategory: 'w2.box1_wages', description: 'Manager blocked',
    })).status).toBe(403);
    expect((await api(mgrToken, 'GET', `/api/vault/clients/${C}/facts`)).status).toBe(403);

    // Assigned accountant accepts document, accepts OCR extraction, and certifies fact in real UI
    const { page } = acct;
    await page.reload();
    await loaded(acct);
    await page.getByRole('row', { name: new RegExp(FILE) }).getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Accept document' }).click();
    await sees(page, 'Document accepted.');

    await page.getByRole('row', { name: new RegExp(FILE) }).getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await sees(page, 'Value accepted.');

    const recordGroup = page.getByRole('group', { name: 'Record w2.box1_wages as certified tax fact' });
    await recordGroup.waitFor();
    await recordGroup.getByLabel('Description').fill('Synthetic durable R12 W-2 wages');
    await recordGroup.getByRole('button', { name: 'Record as tax fact' }).click();
    await sees(page, 'Certified tax fact recorded.');

    // Read back persisted durable fact lineage via GET /api/vault/clients/:clientId/facts
    const listed = await api(acctToken, 'GET', `/api/vault/clients/${C}/facts?taxYear=${Y}`);
    expect(listed.status).toBe(200);
    const created = listed.body.facts.find((f: any) => f.sourceExtractionId === fieldId);
    expect(created).toMatchObject({
      taxYear: Y,
      sourceDocumentId: documentId,
      sourceDocumentVersion: 1,
      sourceExtractionId: fieldId,
      normalizedValue: 71500.25,
      status: 'RECORDED',
      certifiedBy: 'e2e-acct',
    });
    expect(typeof created.sourceDocumentSha256).toBe('string');
    expect(created.sourceDocumentSha256.length).toBe(64);

    // Duplicate promotion from the same extraction is refused with 409 EXTRACTION_ALREADY_RECORDED
    const dup = await api(acctToken, 'POST', `/api/vault/clients/${C}/extractions/${fieldId}/record`, {
      category: 'income', subcategory: 'w2.box1_wages', description: 'Duplicate promotion blocked',
    });
    expect(dup.status).toBe(409);
    expect(dup.body?.code).toBe('EXTRACTION_ALREADY_RECORDED');

    // Reload persistence
    await page.reload();
    await loaded(acct);
    expect(realErrors(acct)).toEqual([]);
  });

  it('invalidates v1 fact to DISPUTED on replacement v2 verification and supersedes it via the Document Review UI', async () => {
    const c = control();
    const v2Query = new URLSearchParams({
      engagementId,
      taxYear: String(Y),
      category: 'income',
      fileName: 'synthetic-r12-positive-w2-v2.pdf',
      documentId,
    });
    const uploadedV2 = await fetch(ORIGIN + `/api/vault/clients/${C}/documents?` + v2Query, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${clientToken}`,
        'Content-Type': 'application/pdf',
        'Idempotency-Key': 'e2e-r12-pos-upload-v2',
      },
      body: '%PDF-1.4\nSynthetic R12 Positive W-2 v2 replacement\n%%EOF',
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
    expect(uploadedV2.status).toBe(201);
    expect(uploadedV2.body.version).toBe(2);

    expect((await fetch(c.origin + '/e2e/scan', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: T, client: C, documentId, version: 2, result: 'CLEAN' }),
    })).status).toBe(200);
    expect((await fetch(c.origin + '/e2e/ocr', {
      method: 'POST',
      headers: { apikey: c.key, 'content-type': 'application/json' },
      body: JSON.stringify({
        tenant: T,
        client: C,
        documentId,
        version: 2,
        fields: [{ fieldKey: 'w2.box1_wages', value: '74200.50', confidence: 0.98, page: 1 }],
      }),
    })).status).toBe(200);

    const beforeFacts = await api(acctToken, 'GET', `/api/vault/clients/${C}/facts?taxYear=${Y}`);
    const v1Fact = beforeFacts.body.facts.find((f: any) => f.sourceExtractionId === fieldId);
    expect(v1Fact.status).toBe('RECORDED');

    // Accept v2 in Document Review -> DB marks v1 SUPERSEDED -> trigger marks v1 fact DISPUTED
    const { page } = acct;
    await page.reload();
    await loaded(acct);
    await page.getByRole('row', { name: /synthetic-r12-positive-w2-v2\.pdf/ }).getByRole('button', { name: 'Review' }).click();
    await page.getByRole('button', { name: 'Accept document' }).click();
    await sees(page, 'Document accepted.');

    const afterInvalidate = await api(acctToken, 'GET', `/api/vault/clients/${C}/facts?taxYear=${Y}`);
    const disputedV1 = afterInvalidate.body.facts.find((f: any) => f.recordId === v1Fact.recordId);
    expect(disputedV1).toMatchObject({ status: 'DISPUTED', invalidationReason: 'DOCUMENT_SUPERSEDED' });

    // Reopen v2, confirm Certified & Disputed Facts panel shows disputed v1, supersede it with corrected v2
    await page.getByRole('row', { name: /synthetic-r12-positive-w2-v2\.pdf/ }).getByRole('button', { name: 'Review' }).click();
    const factsSection = page.getByRole('region', { name: 'Certified and disputed facts' });
    await factsSection.waitFor();
    await factsSection.getByText(/DISPUTED/).first().waitFor();
    await factsSection.getByText(/DOCUMENT_SUPERSEDED/).first().waitFor();

    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await sees(page, 'Value accepted.');

    const recordGroup = page.getByRole('group', { name: 'Record w2.box1_wages as certified tax fact' });
    await recordGroup.waitFor();
    await recordGroup.getByLabel('Description').fill('Synthetic corrected R12 W-2 wages v2');
    await recordGroup.getByLabel('Supersede disputed fact').selectOption(v1Fact.recordId);
    await recordGroup.getByRole('button', { name: 'Record as tax fact' }).click();
    await sees(page, 'Certified tax fact recorded.');

    const finalFacts = (await api(acctToken, 'GET', `/api/vault/clients/${C}/facts?taxYear=${Y}`)).body.facts;
    expect(finalFacts.find((f: any) => f.recordId === v1Fact.recordId)?.status).toBe('SUPERSEDED');
    const v2Fact = finalFacts.find((f: any) => f.description === 'Synthetic corrected R12 W-2 wages v2');
    expect(v2Fact).toMatchObject({
      sourceDocumentId: documentId,
      sourceDocumentVersion: 2,
      supersedesRecordId: v1Fact.recordId,
      normalizedValue: 74200.5,
      status: 'RECORDED',
      certifiedBy: 'e2e-acct',
    });

    await page.reload();
    await loaded(acct);
    expect(realErrors(acct)).toEqual([]);
  });
});
