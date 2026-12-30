// Only for collision checks. Keep exact IDs for grants, receipts and storage.
export function a10ComparisonKey(value: string): string {
  return value.normalize('NFC').toLowerCase().normalize('NFC');
}

// Validate the indexed records consumed by the UI without invoking accessors or custom iterators.
function historyField(record: unknown, key: string | number): unknown {
  if (!record || typeof record !== 'object') return undefined;
  const field = Object.getOwnPropertyDescriptor(record, key);
  return field?.enumerable && 'value' in field ? field.value : undefined;
}

function historyArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype &&
    Reflect.ownKeys(value).length === value.length + 1;
}

export function uniqueA10ReviewHistory(items: readonly {
  advisory: { advisory_id: string; job_id: string | null };
  decisions: readonly { decision_id: string }[];
}[] | undefined): boolean {
  if (!historyArray(items)) return false;
  const advisories = new Set<string>();
  const jobs = new Set<string>();
  const decisions = new Set<string>();
  function claim(ids: Set<string>, value: unknown): boolean {
    if (!validA10Identifier(value)) return false;
    const key = a10ComparisonKey(value);
    if (ids.has(key)) return false;
    ids.add(key);
    return true;
  }
  for (let i = 0; i < items.length; i++) {
    const item = historyField(items, i);
    const advisory = historyField(item, 'advisory');
    if (!claim(advisories, historyField(advisory, 'advisory_id'))) return false;
    const job = historyField(advisory, 'job_id');
    if (job !== null && !claim(jobs, job)) return false;
    const records = historyField(item, 'decisions');
    if (!historyArray(records) || records.length > 1) return false;
    if (records.length && !claim(decisions, historyField(historyField(records, 0), 'decision_id'))) return false;
  }
  return true;
}

// Reject ambiguous identifiers instead of rewriting the identity used for audit and retry keys.
export function validA10Principal(uid: unknown): uid is string {
  return validA10Identifier(uid);
}

function validA10Identifier(uid: unknown): uid is string {
  return typeof uid === 'string' && uid.length > 0 && uid === uid.trim() &&
    !/[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(uid);
}

export const A10_REVIEW_ACTIONS = Object.freeze([
  'ACKNOWLEDGE', 'ESCALATE', 'DISMISS', 'RETURN_FOR_CORRECTION',
] as const);

export function validA10Actions(value: unknown): value is readonly (typeof A10_REVIEW_ACTIONS)[number][] {
  if (!Array.isArray(value) || !value.length || value.length > A10_REVIEW_ACTIONS.length) return false;
  // Inspect the same indexed actions the reviewer sees without invoking custom readers.
  if (Object.getPrototypeOf(value) !== Array.prototype ||
      Reflect.ownKeys(value).length !== value.length + 1) return false;
  const seen = new Set<string>();
  for (let index = 0; index < value.length; index++) {
    const slot = Object.getOwnPropertyDescriptor(value, index);
    if (!slot?.enumerable || !('value' in slot) ||
        !A10_REVIEW_ACTIONS.includes(slot.value) || seen.has(slot.value)) return false;
    seen.add(slot.value);
  }
  return true;
}

// A reclaimed job may still carry the last evidence outage until completion.
export function validA10ActiveError(code: unknown): boolean {
  return code === null || code === 'WORKFORCE_EVIDENCE_UNAVAILABLE';
}

// Count readable text without changing the exact rationale bound to the receipt.
export function validA10Rationale(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  if (/[\p{Cs}\p{Bidi_Control}]/u.test(value) ||
      /\p{Cc}/u.test(value.replace(/[\r\n\t]/g, ''))) return false;
  // Remove standalone marks before collapsing spaces so they cannot split padding.
  const visible = value.replace(/\p{Default_Ignorable_Code_Point}/gu, '').normalize('NFC')
    .replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim();
  return Array.from(visible).length >= 10 && /[\p{L}\p{N}]/u.test(visible);
}

// Validate the exact text sent to the API and used for retry identity.
export function prepareA10Rationale(draft: unknown): string | null {
  return validA10Rationale(draft) ? draft.trim() : null;
}

export function prepareWorkforceRationale(agentId: string, draft: unknown): string | null {
  if (agentId === 'A09' || agentId === 'A10' || agentId === 'A34') return prepareA10Rationale(draft);
  if (typeof draft !== 'string' || draft.length > 2000) return null;
  const trimmed = draft.trim();
  return trimmed.length >= 10 ? trimmed : null;
}

export const workforceReviewerRoles = Object.freeze(['reviewer', 'senior_reviewer', 'cpa', 'ea', 'compliance', 'admin', 'super_admin', 'practice_manager'] as const);
