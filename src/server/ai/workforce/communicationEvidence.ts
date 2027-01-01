import type { AICaseScope, Json } from '../../../ai/types';
import { a10ComparisonKey, validA10Principal } from '../../../shared/a10ReviewHistory';
import { A43_TEMPLATE_REVISION, communicationChecklist, communicationPortalMessage, readA43Communication } from '../../../shared/a43Communication';
import { a10ReviewConflict, sha256Json } from './authority';
import { collectionSnapshot } from './collectionSnapshot';
import { clientDraft } from './clientDraft';
import { WorkforceError, type EvidenceVersionPin, type WorkforceActor, type WorkforceCaseRecord } from './contracts';

export function communicationNeedsManifest(payload: Readonly<Record<string, unknown>>) {
  return (Array.isArray(payload.requested_items) && payload.requested_items.length > 0) ||
    (Array.isArray(payload.requirement_ids) && payload.requirement_ids.length > 0);
}
export function assertCommunicationRecipient(actor: WorkforceActor, record: WorkforceCaseRecord) {
  if (!validA10Principal(actor.uid) || !validA10Principal(record.client_uid) ||
      a10ReviewConflict(actor.uid, record.client_uid) || !validA10Principal(record.case_record_id) ||
      !validA10Principal(record.engagement_id)) throw new WorkforceError('COMMUNICATION_SCOPE_DENIED', 403);
}
export function buildCommunicationDraft(scope: AICaseScope, record: WorkforceCaseRecord,
  payload: Readonly<Record<string, unknown>>) {
  if (payload.recipient_client_id !== undefined && payload.recipient_client_id !== scope.client_id)
    throw new WorkforceError('COMMUNICATION_SCOPE_DENIED', 403);
  if (typeof payload.topic !== 'string' || !payload.topic.trim()) throw new WorkforceError('COMMUNICATION_TOPIC_REQUIRED', 400);
  let input: ReturnType<typeof clientDraft>;
  const ids: string[] = [];
  try {
    input = clientDraft(payload, scope.tax_year);
    const raw = payload.requirement_ids === undefined ? [] : payload.requirement_ids;
    if (!Array.isArray(raw) || raw.length > 25) throw new Error('INVALID_SELECTION');
    const keys = new Set<string>();
    for (const id of raw) {
      if (typeof id !== 'string' || !id || id.length > 160 || id !== id.trim() ||
          /[\p{Cc}\p{Cf}\p{Cs}]/u.test(id) || keys.has(a10ComparisonKey(id))) throw new Error('INVALID_SELECTION');
      keys.add(a10ComparisonKey(id)); ids.push(id);
    }
  } catch { throw new WorkforceError('COMMUNICATION_INVALID_INPUT', 400); }
  ids.sort();
  const template = input.items.length || ids.length ? 'DOCUMENT_REMINDER' : 'CASE_UPDATE';
  const snapshot = template === 'DOCUMENT_REMINDER' ? collectionSnapshot(record) : null;
  // A caller's requested_items are internal hints only. A required request is
  // actionable only when the canonical collection projection says missing or correction.
  const selected = ids.flatMap(id => {
    const row = snapshot?.requirements.find(r => r.requirement_id === id && r.level === 'REQUIRED' &&
      (r.category === 'missing' || r.category === 'correction'));
    return row ? [{ requirement_id: row.requirement_id, status: row.status }] : [];
  });
  const blockers: string[] = [];
  if (template === 'DOCUMENT_REMINDER') {
    if (!ids.length) blockers.push('REQUEST_SELECTION_REQUIRED');
    if (!snapshot) blockers.push('REQUEST_MANIFEST_UNAVAILABLE');
    if (snapshot && ids.length && selected.length !== ids.length) blockers.push('REQUEST_NOT_ACTIONABLE');
  }
  return {
    communication_schema: 'A43-v2', template_revision: A43_TEMPLATE_REVISION,
    case_binding: sha256Json({ scope, case_record_id: record.case_record_id, engagement_id: record.engagement_id,
      client_uid: record.client_uid, reviewer_uid: record.reviewer_uid, preparer_uid: record.preparer_uid,
      status: record.status, stage: record.active_stage }),
    case_status: record.status, workflow_stage: record.active_stage, tax_year: scope.tax_year,
    topic: input.topic, requested_items: input.items, requirement_ids: ids, selected_requirements: selected,
    manifest_ref: snapshot ? { manifest_id: snapshot.manifest_id, manifest_version: snapshot.manifest_version,
      digest: sha256Json(snapshot) } : null,
    template, recipient_role: 'client', recipient_checklist: communicationChecklist(template),
    draft_message: communicationPortalMessage(scope.tax_year, template, blockers.length ? 0 : selected.length),
    approval_blockers: blockers, communication_review_ready: blockers.length === 0,
    // A verified case is not a verified contact address or external template approval.
    recipient_contact_verified: false, approved_template_verified: false,
    outbound_sent: false, external_submission_allowed: false,
  } satisfies Record<string, Json>;
}
export function communicationFingerprint(scope: AICaseScope, pins: readonly EvidenceVersionPin[], data: Readonly<Record<string, Json>>) {
  return sha256Json({ scope, agent_id: 'A43', schema: 'A43-v2', pins, draft_digest: sha256Json(data) });
}
export function communicationApproval(data: Readonly<Record<string, Json>>, scope: AICaseScope, stage: number) {
  return readA43Communication(data, scope.tax_year, stage)?.ready === true;
}
export function assertCommunicationSnapshot(scope: AICaseScope, record: WorkforceCaseRecord, pins: readonly EvidenceVersionPin[],
  data: Readonly<Record<string, Json>>, fingerprint: string) {
  let candidate: ReturnType<typeof buildCommunicationDraft>;
  try {
    candidate = buildCommunicationDraft(scope, record, {
      topic: data.topic, requested_items: data.requested_items, requirement_ids: data.requirement_ids,
    });
  } catch { throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'COMMUNICATION_SNAPSHOT_CHANGED' }); }
  if (data.communication_schema !== 'A43-v2' || sha256Json(candidate) !== sha256Json(data) ||
      communicationFingerprint(scope, pins, candidate) !== fingerprint)
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'COMMUNICATION_SNAPSHOT_CHANGED' });
}
