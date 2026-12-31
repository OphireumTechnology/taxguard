import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';

// Proposal 20261227090000: durable R12 reviewed-fact lineage, engagement scoping (AG-D027),
// trigger execution privilege lockdown (AG-D026), atomic invalidation, and semantic supersession.
const T = 'tenantFactLin', C = 'flClient';
let db: TestDatabase;
let engA = '';
let engB = '';
let extA1 = '';
let extA2 = '';
let extB1 = '';
let extText = '';
let extPending = '';
let factA1Id = '';

const rpc = () => pgRpc(db.pool);
const call = async (fn: string, args: Record<string, unknown>) => {
  const r = await rpc().rpc(fn, args);
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.message });
  return r.data as any;
};

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`
    INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic fact lineage practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'fl-client', 'Synthetic Fact Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES
      ('${T}', 'fl-mgr', 'practice_manager', 'active', NULL),
      ('${T}', 'fl-acct-a', 'accountant', 'active', NULL),
      ('${T}', 'fl-acct-b', 'accountant', 'active', NULL),
      ('${T}', 'fl-rev', 'reviewer', 'active', NULL),
      ('${T}', 'fl-client', 'client', 'active', '${C}');
  `);
  const practice = new PracticeStore(rpc());
  engA = (await practice.createEngagement(T, C, 'fl-mgr', 'fl-eng-a', { title: 'Eng A 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  engB = (await practice.createEngagement(T, C, 'fl-mgr', 'fl-eng-b', { title: 'Eng B 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'fl-mgr', engA, 'active', 1);
  await practice.setEngagementStatus(T, C, 'fl-mgr', engB, 'active', 1);
  await practice.assign(T, C, 'fl-mgr', 'fl-asgn-a', { engagementId: engA, taxYear: 2025, role: 'preparer', userId: 'fl-acct-a', reason: 'Eng A only' });
  await practice.assign(T, C, 'fl-mgr', 'fl-asgn-b', { engagementId: engB, taxYear: 2025, role: 'preparer', userId: 'fl-acct-b', reason: 'Eng B only' });
  await practice.assign(T, C, 'fl-mgr', 'fl-asgn-rev', { engagementId: engA, taxYear: 2025, role: 'reviewer', userId: 'fl-rev', reason: 'Reviewer Eng A' });

  await db.pool.query(`
    INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, version, hash, mime_type, file_name, status, quarantine_status, created_by)
    VALUES
      ('fl-doc-a', '${T}', '${C}', '${engA}', 2025, 1, repeat('a', 64), 'application/pdf', 'w2-a-v1.pdf', 'VERIFIED', 'CLEAN', 'fl-client'),
      ('fl-doc-a', '${T}', '${C}', '${engA}', 2025, 2, repeat('b', 64), 'application/pdf', 'w2-a-v2.pdf', 'VERIFIED', 'CLEAN', 'fl-client'),
      ('fl-doc-b', '${T}', '${C}', '${engB}', 2025, 1, repeat('c', 64), 'application/pdf', 'w2-b-v1.pdf', 'VERIFIED', 'CLEAN', 'fl-client');
  `);

  await call('taxguard_doc_propose_extraction', {
    p_tenant: T, p_client: C, p_document_id: 'fl-doc-a', p_version: 1, p_provider: 'synthetic-ocr',
    p_fields: [
      { fieldKey: 'w2.box1_wages', value: '50000.00', confidence: 0.99 },
      { fieldKey: 'w2.employer_name', value: 'Synthetic Corp', confidence: 0.95 },
      { fieldKey: 'w2.box2_pending', value: '5000.00', confidence: 0.90 },
    ],
  });
  await call('taxguard_doc_propose_extraction', {
    p_tenant: T, p_client: C, p_document_id: 'fl-doc-a', p_version: 2, p_provider: 'synthetic-ocr',
    p_fields: [{ fieldKey: 'w2.box1_wages', value: '52500.50', confidence: 0.99 }],
  });
  await call('taxguard_doc_propose_extraction', {
    p_tenant: T, p_client: C, p_document_id: 'fl-doc-b', p_version: 1, p_provider: 'synthetic-ocr',
    p_fields: [{ fieldKey: 'w2.box1_wages', value: '99999.00', confidence: 0.99 }],
  });

  const rows = (await db.pool.query<{ id: string; document_id: string; document_version: number; field_key: string }>(
    `SELECT id, document_id, document_version, field_key FROM taxguard_extracted_data WHERE tenant_id = $1`, [T],
  )).rows;
  extA1 = rows.find((r) => r.document_id === 'fl-doc-a' && r.document_version === 1 && r.field_key === 'w2.box1_wages')!.id;
  extText = rows.find((r) => r.document_id === 'fl-doc-a' && r.document_version === 1 && r.field_key === 'w2.employer_name')!.id;
  extPending = rows.find((r) => r.document_id === 'fl-doc-a' && r.document_version === 1 && r.field_key === 'w2.box2_pending')!.id;
  extA2 = rows.find((r) => r.document_id === 'fl-doc-a' && r.document_version === 2 && r.field_key === 'w2.box1_wages')!.id;
  extB1 = rows.find((r) => r.document_id === 'fl-doc-b' && r.document_version === 1 && r.field_key === 'w2.box1_wages')!.id;

  await call('taxguard_doc_verify_extraction', { p_tenant: T, p_client: C, p_actor: 'fl-rev', p_field: extA1, p_decision: 'ACCEPTED', p_value: null });
  await call('taxguard_doc_verify_extraction', { p_tenant: T, p_client: C, p_actor: 'fl-rev', p_field: extText, p_decision: 'ACCEPTED', p_value: null });
  await call('taxguard_doc_verify_extraction', { p_tenant: T, p_client: C, p_actor: 'fl-rev', p_field: extA2, p_decision: 'CORRECTED', p_value: { value: '52500.50' } });
  await call('taxguard_doc_verify_extraction', { p_tenant: T, p_client: C, p_actor: 'fl-acct-b', p_field: extB1, p_decision: 'ACCEPTED', p_value: null });
}, 240_000);

afterAll(async () => { await db?.stop(); });

describe('reviewed facts lineage RPCs (proposal 20261227090000)', () => {
  it('AG-D026: denies direct EXECUTE on trigger function taxguard_doc_invalidate_fact_lineage to all non-owner roles', async () => {
    const res = await db.pool.query<{ role: string; can_exec: boolean }>(`
      SELECT r AS role, has_function_privilege(r, 'public.taxguard_doc_invalidate_fact_lineage()'::regprocedure, 'EXECUTE') AS can_exec
      FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r
    `);
    for (const row of res.rows) expect(row.can_exec, row.role).toBe(false);
  });

  it('enforces manager, client, unverified, non-amount, and cross-engagement authorization (AG-D027)', async () => {
    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-mgr', p_field: extA1, p_category: 'income', p_subcategory: 'w2', p_description: 'Mgr denied',
    })).rejects.toMatchObject({ code: 'FACT_PROMOTION_FORBIDDEN' });
    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-client', p_field: extA1, p_category: 'income', p_subcategory: 'w2', p_description: 'Client denied',
    })).rejects.toMatchObject({ code: 'FACT_PROMOTION_FORBIDDEN' });
    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-b', p_field: extA1, p_category: 'income', p_subcategory: 'w2', p_description: 'Cross eng denied',
    })).rejects.toMatchObject({ code: 'DOCUMENT_NOT_FOUND' });
    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extPending, p_category: 'income', p_subcategory: 'w2', p_description: 'Unverified',
    })).rejects.toMatchObject({ code: 'EXTRACTION_NOT_VERIFIED' });
    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extText, p_category: 'income', p_subcategory: 'w2', p_description: 'Non-amount',
    })).rejects.toMatchObject({ code: 'EXTRACTION_NOT_AN_AMOUNT' });
  });

  it('refuses a source without a real SHA-256 checksum, as the evidence of a calculation does', async () => {
    for (const hash of ['x'.repeat(64), 'a'.repeat(32), 'A'.repeat(64)]) {
      await db.pool.query(`UPDATE taxguard_documents SET hash = $2 WHERE tenant_id = $1 AND document_id = 'fl-doc-a' AND version = 1`, [T, hash]);
      await expect(call('taxguard_doc_record_fact', {
        p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extA1, p_category: 'income', p_subcategory: 'w2', p_description: 'No checksum',
      }), hash).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_NOT_ACCEPTED' });
    }
    await db.pool.query(`UPDATE taxguard_documents SET hash = repeat('a', 64) WHERE tenant_id = $1 AND document_id = 'fl-doc-a' AND version = 1`, [T]);
  });

  it('records exact lineage, prevents duplicates, scopes listFacts by engagement, invalidates on trigger, and validates supersession scope', async () => {
    const a1 = await call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extA1, p_category: 'income', p_subcategory: 'w2.box1_wages', p_description: 'Eng A v1 wages',
    });
    factA1Id = a1.recordId;
    expect(a1).toMatchObject({ sourceDocumentVersion: 1, normalizedValue: 50000, status: 'RECORDED', sourceDocumentSha256: 'a'.repeat(64) });

    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extA1, p_category: 'income', p_subcategory: 'w2.box1_wages', p_description: 'Duplicate',
    })).rejects.toMatchObject({ code: 'EXTRACTION_ALREADY_RECORDED' });

    const b1 = await call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-b', p_field: extB1, p_category: 'income', p_subcategory: 'w2.box1_wages', p_description: 'Eng B v1 wages',
    });
    // Cross-engagement list isolation
    const listA = await call('taxguard_doc_list_facts', { p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_tax_year: null, p_status: null });
    expect(listA.map((f: any) => f.recordId)).toEqual([a1.recordId]);
    const listB = await call('taxguard_doc_list_facts', { p_tenant: T, p_client: C, p_actor: 'fl-acct-b', p_tax_year: 2025, p_status: 'RECORDED' });
    expect(listB.map((f: any) => f.recordId)).toEqual([b1.recordId]);

    // Trigger invalidation when v1 becomes SUPERSEDED
    await db.pool.query(
      `UPDATE taxguard_documents SET status = 'SUPERSEDED', reviewed_by = 'fl-rev' WHERE tenant_id = $1 AND document_id = 'fl-doc-a' AND version = 1`,
      [T],
    );
    const afterDispute = await call('taxguard_doc_list_facts', { p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_tax_year: 2025, p_status: 'DISPUTED' });
    expect(afterDispute).toMatchObject([{ recordId: factA1Id, status: 'DISPUTED', invalidationReason: 'DOCUMENT_SUPERSEDED' }]);

    // Incompatible category supersession refused
    await expect(call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extA2, p_category: 'deductions', p_subcategory: 'other', p_description: 'Wrong category', p_supersedes: factA1Id,
    })).rejects.toMatchObject({ code: 'SUPERSEDED_FACT_SCOPE_MISMATCH' });

    // Valid supersession promotes v2 and retires v1 without deleting it
    const a2 = await call('taxguard_doc_record_fact', {
      p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_field: extA2, p_category: 'income', p_subcategory: 'w2.box1_wages', p_description: 'Eng A v2 wages', p_supersedes: factA1Id,
    });
    expect(a2).toMatchObject({ sourceDocumentVersion: 2, normalizedValue: 52500.5, supersedesRecordId: factA1Id, status: 'RECORDED', sourceDocumentSha256: 'b'.repeat(64) });
    const historyA = await call('taxguard_doc_list_facts', { p_tenant: T, p_client: C, p_actor: 'fl-acct-a', p_tax_year: 2025, p_status: null });
    expect(historyA.find((f: any) => f.recordId === factA1Id)?.status).toBe('SUPERSEDED');
  });
});
