import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../server/security/authSecurity';
import { evaluateStage10ApprovalEligibility, requireStage10ApprovalEligible } from '../server/taxguard/approvalEligibility';

function makeDb(firstRows: unknown[], secondRows: unknown[] = []) {
  const query = vi.fn()
    .mockResolvedValueOnce({ rows: firstRows })
    .mockResolvedValueOnce({ rows: secondRows });
  return { query };
}

const payload = { wages: 50000, tax: 4000 };
const validSeal = sha256Hex(`appr_1:cli_1:2025:${JSON.stringify(payload)}`);
const baseApprovalRow = {
  approval_id: 'appr_1',
  hash_seal: validSeal,
  preparer_uid: 'prep_1',
  reviewer_uid: 'rev_1',
  approved_at: '2026-01-10T12:00:00Z',
  payload_json: payload,
  review_ok: true,
  calc_ok: true,
  no_newer_fact: true,
};

describe('evaluateStage10ApprovalEligibility (MR55 Section 7)', () => {
  it('returns APPROVAL_GATE_REQUIRED when no matching Stage 10 approval exists', async () => {
    const db = makeDb([]);
    const res = await evaluateStage10ApprovalEligibility(db as any, { tenantId: 't1', clientId: 'cli_1', taxYear: 2025 });
    expect(res).toMatchObject({ eligible: false, code: 'APPROVAL_GATE_REQUIRED', sealValid: false });
  });

  it('rejects tampered hash seals even when review and calculation rows exist', async () => {
    const db = makeDb(
      [{ ...baseApprovalRow, hash_seal: 'deadbeef' }],
      [{ disputed_facts: '0', unaccepted_sources: '0', post_approval_changes: '0' }],
    );
    const res = await evaluateStage10ApprovalEligibility(db as any, { tenantId: 't1', clientId: 'cli_1', taxYear: 2025 });
    expect(res).toMatchObject({ eligible: false, code: 'APPROVAL_GATE_REQUIRED', sealValid: false });
  });

  it('blocks downstream release when DOCUMENT_CHANGED_AFTER_APPROVAL occurred', async () => {
    const db = makeDb(
      [baseApprovalRow],
      [{ disputed_facts: '1', unaccepted_sources: '1', post_approval_changes: '1' }],
    );
    const res = await evaluateStage10ApprovalEligibility(db as any, { tenantId: 't1', clientId: 'cli_1', taxYear: 2025 });
    expect(res).toMatchObject({
      eligible: false,
      code: 'DOCUMENT_CHANGED_AFTER_APPROVAL',
      sealValid: true,
      postApprovalChanges: 1,
    });
  });

  it('blocks downstream release on DISPUTED_FACTS_EXIST and SOURCE_DOCUMENT_NOT_ACCEPTED', async () => {
    const disputedDb = makeDb(
      [baseApprovalRow],
      [{ disputed_facts: '2', unaccepted_sources: '0', post_approval_changes: '0' }],
    );
    await expect(requireStage10ApprovalEligible(disputedDb as any, { tenantId: 't1', clientId: 'cli_1', taxYear: 2025 }))
      .rejects.toMatchObject({ code: 'DISPUTED_FACTS_EXIST', status: 409 });

    const sourceDb = makeDb(
      [baseApprovalRow],
      [{ disputed_facts: '0', unaccepted_sources: '1', post_approval_changes: '0' }],
    );
    await expect(requireStage10ApprovalEligible(sourceDb as any, { tenantId: 't1', clientId: 'cli_1', taxYear: 2025 }))
      .rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_NOT_ACCEPTED', status: 409 });
  });

  it('returns eligible:true and the sealed approval when all checks pass', async () => {
    const db = makeDb(
      [baseApprovalRow],
      [{ disputed_facts: '0', unaccepted_sources: '0', post_approval_changes: '0' }],
    );
    const res = await requireStage10ApprovalEligible(db as any, { tenantId: 't1', clientId: 'cli_1', taxYear: 2025 });
    expect(res.approval_id).toBe('appr_1');
    expect(res.hash_seal).toBe(validSeal);
  });
});
