import { WorkforceError, type WorkforceCaseRecord, type WorkforceEnvironment, type RecordedDeadlineFact, type RecordedDeadlineSnapshot } from './contracts';
import { assertCaseScopeMatch, sha256Json } from './authority';

const DAY = 86_400_000;
const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const CATEGORY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const STATUS = new Set(['PENDING', 'OVERDUE', 'MET', 'WAIVED']);
const AUTHORITY = new Set(['STATUTORY', 'PROVIDER', 'CLIENT_COMMITMENT', 'INTERNAL', 'ESTIMATED', 'MANUAL']);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function instant(value: unknown): value is string {
  return typeof value === 'string' && ISO.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

/** Build only from server-loaded, exact-case evidence. No caller calendar can count as a recorded obligation. */
export function recordedDeadlineSnapshot(record: WorkforceCaseRecord, facts: readonly RecordedDeadlineFact[], now: string): RecordedDeadlineSnapshot {
  if (!instant(now) || !Array.isArray(facts) || facts.length > 200)
    throw new WorkforceError('DEADLINE_RECORDED_EVIDENCE_INVALID', 409);
  const asOf = now.slice(0, 10), seen = new Set<string>();
  const rows = facts.map(row => {
    if (!row || row.tenant_id !== record.tenant_id || row.client_id !== record.client_id ||
        row.tax_case_id !== record.tax_case_id || row.tax_year !== record.tax_year ||
        typeof row.deadline_id !== 'string' || !ID.test(row.deadline_id) || seen.has(row.deadline_id) ||
        typeof row.category !== 'string' || !CATEGORY.test(row.category) ||
        !STATUS.has(row.status) || !AUTHORITY.has(row.authority_type) || !instant(row.due_at) ||
        typeof row.revision !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(row.revision) ||
        !instant(row.revision.slice(0, 23) + 'Z'))
      throw new WorkforceError('DEADLINE_RECORDED_EVIDENCE_INVALID', 409);
    seen.add(row.deadline_id);
    const days = (Date.parse(row.due_at.slice(0, 10)) - Date.parse(asOf)) / DAY;
    const state = row.status === 'MET' || row.status === 'WAIVED' ? row.status :
      row.status === 'OVERDUE' || days < 0 ? 'OVERDUE' : days === 0 ? 'DUE_TODAY' : days <= 14 ? 'DUE_SOON' : 'UPCOMING';
    return { deadline_id: row.deadline_id, category: row.category, authority_type: row.authority_type,
      due_at: row.due_at, revision: row.revision, recorded_status: row.status, days_remaining: days, state };
  }).sort((a, b) => a.due_at.localeCompare(b.due_at) || a.deadline_id.localeCompare(b.deadline_id));
  return { source: 'taxguard_deadlines', as_of_utc_date: asOf, case_status: record.status,
    case_record_id: record.case_record_id, engagement_id: record.engagement_id, workflow_stage: record.active_stage,
    rows };
}

export async function loadRecordedDeadlineSnapshot(env: WorkforceEnvironment, record: WorkforceCaseRecord, now: string) {
  if (!env.loadDeadlineFacts) return null;
  const facts = await env.loadDeadlineFacts(record);
  return facts === null ? null : recordedDeadlineSnapshot(record, facts, now);
}

/** Re-read the active case and records immediately before keeping or acknowledging a result. */
export async function currentRecordedDeadlineSnapshot(env: WorkforceEnvironment, record: WorkforceCaseRecord, now: string) {
  const current = await env.loadCase(record.tenant_id, record);
  assertCaseScopeMatch(current, record);
  if (current.case_record_id !== record.case_record_id || current.engagement_id !== record.engagement_id ||
      current.active_stage !== record.active_stage || current.status !== record.status ||
      current.preparer_uid !== record.preparer_uid || current.reviewer_uid !== record.reviewer_uid ||
      current.client_uid !== record.client_uid)
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'DEADLINE_CASE_CHANGED' });
  return loadRecordedDeadlineSnapshot(env, current, now);
}

export function assertRecordedDeadlineUnchanged(expected: unknown, actual: RecordedDeadlineSnapshot | null) {
  if (sha256Json(expected ?? null) !== sha256Json(actual))
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'DEADLINE_RECORDS_CHANGED' });
}
