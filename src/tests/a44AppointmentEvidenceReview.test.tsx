import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { AppointmentEvidenceReview, canApproveAppointment } from '../components/workspace/AppointmentEvidenceReview';
import type { ClientWorkforceAdvisory } from '../services/aiWorkforceService';
const advisory = { agent_id: 'A44', permitted_decisions: ['REJECT_PROPOSAL','APPROVE_PROPOSAL'],
  structured_data: { appointment_screen_version: 1, approval_scope: 'CONFLICT_SCREENED_DRAFT_ONLY',
    availability_verified: false, calendar_booked: false, conflict_source: 'RECORDED_APPOINTMENTS',
    free_windows_supplied: true, candidate_slots: ['2027-01-04T12:00:00.000Z'], approval_blockers: [], duration_minutes: 30, excluded: 1 } } as unknown as ClientWorkforceAdvisory;
test('A44 displays UTC and accurately labels conflict screen, draft only and no booking', () => {
  const html = renderToStaticMarkup(<AppointmentEvidenceReview advisory={advisory} />);
  assert.match(html,/2027-01-04T12:00:00.000Z/);
  assert.match(html,/External calendar availability is not verified/);
  assert.match(html,/No appointment has been booked/);
  assert.equal(canApproveAppointment(advisory), true);
});
test('A44 blocks unverified or legacy approvals while showing accessible warnings', () => {
  const a = { ...advisory, structured_data: { ...advisory.structured_data, conflict_source: 'UNAVAILABLE', approval_blockers: ['RECORDED_CONFLICT_SCREEN_UNAVAILABLE'] } };
  assert.equal(canApproveAppointment(a), false);
  assert.match(renderToStaticMarkup(<AppointmentEvidenceReview advisory={a} />), /role="alert"/);
  assert.equal(canApproveAppointment({ ...advisory, structured_data: {} }), false);
});
