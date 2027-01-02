import { appointmentOptions } from './appointmentOptions';
import { assertCaseScopeMatch, assertKillSwitchClear, assertActiveActor, assertRoleAllowed, sha256Json } from './authority';
import { validA10Principal, a10ComparisonKey } from '../../../shared/a10ReviewHistory';
import { WorkforceError, type WorkforceActor, type WorkforceCaseRecord, type WorkforceEnvironment, type WorkforceAdvisoryOutput, type WorkforceAgentSpec } from './contracts';
import type { AICaseScope } from '../../../ai/types';

export type AppointmentWindow = { start: string; end: string };
export type AppointmentConflict = { start: string; conflict: boolean };
type Options = ReturnType<typeof appointmentOptions>;
type Binding = { case_record_id: string; engagement_id: string; active_stage: number; preparer_uid: string; reviewer_uid: string; client_uid: string };
export type AppointmentScreen = {
  binding: Binding;
  preferences: Options;
  free_windows_supplied: boolean;
  screened_slots: string[];
  conflicts: AppointmentConflict[] | null;
};
const stale = () => new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'APPOINTMENT_SCREEN_CHANGED' });
const unavailable = () => new WorkforceError('APPOINTMENT_CONFLICT_SOURCE_INVALID', 503);
const canonical = (s: unknown): s is string => typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
const boundedNumber = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function binding(record: WorkforceCaseRecord): Binding {
  const { case_record_id, engagement_id, active_stage, preparer_uid, reviewer_uid, client_uid } = record;
  if (![case_record_id, engagement_id, preparer_uid, reviewer_uid, client_uid].every(validA10Principal) ||
      !boundedNumber(active_stage, 1, 18) || a10ComparisonKey(preparer_uid) === a10ComparisonKey(client_uid))
    throw new WorkforceError('APPOINTMENT_SCOPE_DENIED', 403);
  return { case_record_id, engagement_id, active_stage, preparer_uid, reviewer_uid, client_uid };
}
function windows(options: Options, now: number) {
  // Match the existing scheduling duration and maximum horizon. No external provider is consulted.
  if (options.duration < 5) return [];
  const limit = new Date(now); limit.setUTCFullYear(limit.getUTCFullYear() + 2);
  return options.slots.flatMap(start => {
    const ms = Date.parse(start), from = ms - options.before * 60_000, to = ms + (options.duration + options.after) * 60_000;
    return ms > now && from >= now && to <= limit.getTime()
      ? [{ slot: start, start: new Date(from).toISOString(), end: new Date(to).toISOString() }] : [];
  });
}

async function screen(env: WorkforceEnvironment, record: WorkforceCaseRecord, preferences: Options, free: boolean, now: number): Promise<AppointmentScreen> {
  const bound = binding(record), requested = windows(preferences, now);
  const screened_slots = requested.map(w => w.slot);
  let conflicts: AppointmentConflict[] | null = null;
  if (env.loadAppointmentConflicts && requested.length) {
    // Only exact candidate ranges are supplied to the scoped reader. It returns no appointment identity or content.
    const flags = await env.loadAppointmentConflicts(record, requested.map(w => ({ start: w.start, end: w.end })));
    if (flags !== null) {
      if (!Array.isArray(flags) || flags.length !== requested.length || Array.from(flags).some(v => typeof v !== 'boolean')) throw unavailable();
      conflicts = screened_slots.map((start, i) => ({ start, conflict: flags[i] }));
    }
  }
  return { binding: bound, preferences, free_windows_supplied: free, screened_slots, conflicts };
}

export async function prepareAppointmentScreen(env: WorkforceEnvironment, record: WorkforceCaseRecord, p: Readonly<Record<string, unknown>>, now: number) {
  let options: Options;
  try { options = appointmentOptions(p, now); } catch { throw new WorkforceError('APPOINTMENT_INVALID_INPUT', 400); }
  return screen(env, record, options, p.free_windows !== undefined, now);
}

export function appointmentScreenData(s: AppointmentScreen) {
  const slots = s.conflicts === null ? s.screened_slots : s.conflicts.filter(c => !c.conflict).map(c => c.start);
  const blockers = [
    ...(!s.free_windows_supplied ? ['FREE_WINDOWS_NOT_SUPPLIED'] : []),
    ...(s.conflicts === null ? ['RECORDED_CONFLICT_SCREEN_UNAVAILABLE'] : []),
    ...(!slots.length ? ['NO_ELIGIBLE_CANDIDATE'] : []),
  ];
  return {
    appointment_screen_version: 1,
    case_binding: s.binding, requested_preferences: s.preferences, free_windows_supplied: s.free_windows_supplied,
    screened_slots: s.screened_slots, recorded_conflicts: s.conflicts,
    conflict_source: s.conflicts === null ? 'UNAVAILABLE' : 'RECORDED_APPOINTMENTS',
    candidate_slots: slots, meeting_purpose: s.preferences.purpose, duration_minutes: s.preferences.duration,
    buffer_before_minutes: s.preferences.before, buffer_after_minutes: s.preferences.after,
    excluded: s.preferences.excluded + s.preferences.slots.length - slots.length,
    approval_blockers: blockers,
    next: slots.length ? 'VERIFY_CALENDAR_AND_CONFIRM_WITH_CLIENT' : 'REQUEST_NEW_PREFERENCES',
    availability_verified: false, calendar_booked: false,
    approval_scope: 'CONFLICT_SCREENED_DRAFT_ONLY',
  };
}

export const appointmentFingerprint = (scope: AICaseScope, pins: WorkforceAdvisoryOutput['evidence_pins'], data: unknown, requestedBy: string) =>
  sha256Json({ scope, agent_id: 'A44', pins, requested_by: requestedBy, appointment: data });

/** Verify stored shape, binding and exact projected output, then refresh the same candidate windows. */
export async function recheckAppointmentAdvisory(env: WorkforceEnvironment, record: WorkforceCaseRecord, advisory: WorkforceAdvisoryOutput, now: number, approving: boolean) {
  const d = advisory.structured_data, raw = d.requested_preferences as unknown as Options;
  if (d.appointment_screen_version !== 1 || typeof d.free_windows_supplied !== 'boolean' ||
      !raw || typeof raw !== 'object' || !Array.isArray(raw.slots) || raw.slots.length > 50 ||
      !raw.slots.every(canonical) || new Set(raw.slots).size !== raw.slots.length ||
      !boundedNumber(raw.duration, 1, 480) || !boundedNumber(raw.before, 0, 480) || !boundedNumber(raw.after, 0, 480) ||
      !boundedNumber(raw.excluded, 0, 50) || raw.slots.length + raw.excluded > 50 ||
      typeof raw.purpose !== 'string' || !raw.purpose.trim() || raw.purpose.length > 150 || /[\p{C}\p{Zl}\p{Zp}]/u.test(raw.purpose) ||
      raw.next !== (raw.slots.length ? 'VERIFY_CALENDAR_AND_CONFIRM_WITH_CLIENT' : 'REQUEST_NEW_PREFERENCES') ||
      appointmentFingerprint(advisory.scope, advisory.evidence_pins, d, advisory.requested_by) !== advisory.evidence_fingerprint)
    throw stale();
  const fresh = appointmentScreenData(await screen(env, record, raw, d.free_windows_supplied, now));
  if (sha256Json(fresh) !== sha256Json(d)) throw stale();
  if (approving && fresh.approval_blockers.length) throw new WorkforceError('APPOINTMENT_APPROVAL_BLOCKED', 409);
}

export async function currentAppointmentCase(env: WorkforceEnvironment, token: string, actor: WorkforceActor, spec: WorkforceAgentSpec, scope: AICaseScope, stage: number, initiating?: WorkforceCaseRecord, reviewerOf?: string) {
  const current = await env.loadCase(actor.tenant_id, scope);
  assertCaseScopeMatch(current, scope, spec.workflow_stages);
  if (current.active_stage !== stage || (initiating && sha256Json(binding(current)) !== sha256Json(binding(initiating)))) throw stale();
  assertKillSwitchClear(await env.getKillSwitches(actor.tenant_id), spec.agent_id, stage, spec.authorized_tools);
  const fresh = await env.verifyActor(token);
  assertActiveActor(fresh);
  if (fresh.uid !== actor.uid || fresh.tenant_id !== actor.tenant_id || fresh.role !== actor.role) throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
  assertRoleAllowed(fresh, spec.allowed_roles);
  if (!await env.isStaffAssigned(fresh, current)) throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
  if (reviewerOf !== undefined && (fresh.uid !== current.reviewer_uid ||
      [current.client_uid, current.preparer_uid, reviewerOf].some(uid => !validA10Principal(uid) || a10ComparisonKey(uid) === a10ComparisonKey(fresh.uid))))
    throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
  return current;
}
