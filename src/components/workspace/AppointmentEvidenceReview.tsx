import React from 'react';
import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

const reasons: Record<string, string> = {
  FREE_WINDOWS_NOT_SUPPLIED: 'Supply the client’s proposed free windows.',
  RECORDED_CONFLICT_SCREEN_UNAVAILABLE: 'Recorded appointment conflicts could not be checked.',
  NO_ELIGIBLE_CANDIDATE: 'No eligible appointment option remains.',
};
const date = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;

function read(advisory: ClientWorkforceAdvisory) {
  const d = advisory.structured_data;
  if (advisory.agent_id !== 'A44' || d.appointment_screen_version !== 1 ||
      d.approval_scope !== 'CONFLICT_SCREENED_DRAFT_ONLY' || d.availability_verified !== false || d.calendar_booked !== false ||
      !['RECORDED_APPOINTMENTS', 'UNAVAILABLE'].includes(String(d.conflict_source)) ||
      !Array.isArray(d.candidate_slots) || !d.candidate_slots.every(date) ||
      !Array.isArray(d.approval_blockers) || !d.approval_blockers.every(v => typeof v === 'string' && Object.hasOwn(reasons, v)) ||
      typeof d.duration_minutes !== 'number' || !Number.isInteger(d.duration_minutes) || d.duration_minutes < 1 || d.duration_minutes > 480 ||
      typeof d.excluded !== 'number' || !Number.isInteger(d.excluded) || d.excluded < 0 ||
      typeof d.free_windows_supplied !== 'boolean') return null;
  return { slots: d.candidate_slots as string[], blockers: d.approval_blockers as string[], duration: d.duration_minutes,
    excluded: d.excluded, source: d.conflict_source, free: d.free_windows_supplied };
}
export function canApproveAppointment(advisory: ClientWorkforceAdvisory) {
  const data = read(advisory);
  return Boolean(data && data.source === 'RECORDED_APPOINTMENTS' && data.free && data.slots.length && !data.blockers.length &&
    advisory.permitted_decisions.includes('APPROVE_PROPOSAL'));
}

export function AppointmentEvidenceReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = read(advisory);
  if (!data) return <p role="alert" className="text-amber-300">This appointment draft has no valid recorded conflict screen. Run A44 again before approval.</p>;
  return <section className="space-y-2 rounded-lg border border-slate-700 p-3 text-sm" aria-label="Appointment conflict review">
    <h4 className="font-semibold">Appointment options — draft only</h4>
    <p>{data.source === 'RECORDED_APPOINTMENTS' ? 'Recorded appointment conflicts screened.' : 'Recorded conflict screen unavailable.'} External calendar availability is not verified. No appointment has been booked.</p>
    <p>{data.duration} minutes; {data.excluded} preference(s) excluded.</p>
    {data.slots.length ? <ul className="list-disc pl-5">{data.slots.map(slot => <li key={slot}><time dateTime={slot}>{slot} (UTC)</time></li>)}</ul> : <p>No eligible options.</p>}
    {data.blockers.length > 0 && <ul role="alert" className="list-disc pl-5 text-amber-300">{data.blockers.map(b => <li key={b}>{reasons[b]}</li>)}</ul>}
    <p>Approval is only for the draft. Confirm actual free/busy and client agreement in Scheduling before booking.</p>
  </section>;
}
