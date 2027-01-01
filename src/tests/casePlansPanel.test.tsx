import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanView } from '../components/workspace/CasePlansPanel';
import { ReviewQueueView } from '../components/workspace/CaseReviewQueuePanel';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';
import { taxEngineMessage, TaxEngineRequestError, type CasePlan } from '../services/taxEngineService';

const text = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const plan = (over: Partial<CasePlan> = {}): CasePlan => ({ planId: 'p1', number: 3, caseId: 'c', taxYear: 2025, title: 'Second income', question: 'What would change?', assessment: 'The amount rises.', baselineRunId: '12345678-0000-4000-8000-000000000000',
  baselineStatus: 'REVIEW_APPROVED', ruleSetId: 'r', baselineOutputs: { amount: '290.00', base: '4000.00' }, synthetic: false, contentSha256: 'a'.repeat(64), status: 'SUBMITTED', preparedBy: 'writer', createdAt: '2026-12-31T10:00:00Z',
  reviewedBy: null, reviewedAt: null, reviewNote: null, stale: [],
  scenarios: [{ name: 'More', assumptions: 'A second income.', changes: [{ factPath: 'income_b', value: '1000.00', from: null }], outputs: { amount: '362.50', base: '4000.00' }, differences: { amount: '72.50', base: '0.00' } },
    { name: 'Less', assumptions: 'A lower income.', changes: [{ factPath: 'income_a', value: '1.00', from: '5000.00' }], outputs: { amount: '0.00', base: '0' }, differences: { amount: '-290.00', base: '-4000.00' } }], ...over });
afterEach(() => { vi.restoreAllMocks(); });

describe('tax plan', () => {
  it('shows the stored figures, each scenario and its stored difference, and what was assumed', () => {
    const page = text(<PlanView plan={plan()} />);
    for (const part of ['PLAN-3', 'Waits for review', 'Written by writer', '362.50 (+72.50)', '4000.00 (no change)', '0.00 (-290.00)', 'income_b from not entered to 1000.00', 'income_a from 5000.00 to 1.00', 'Projections compared with the stored calculation 12345678']) expect(page).toContain(part);
    expect(page).not.toContain('invented test rules'); expect(page).not.toContain('not approved yet');
  });
  it('an outdated plan never reads as approved, and names the reason', () => {
    const page = text(<PlanView plan={plan({ status: 'APPROVED', reviewedBy: 'judge', reviewedAt: '2026-12-31T11:00:00Z', stale: ['EVIDENCE_CHANGED'] })} />);
    expect(page).toContain('Out of date'); expect(page).toContain('a document behind the calculation changed'); expect(page).toContain('approved by judge');
  });
  it('says when the calculation still waits for approval and when the rules are invented', () => {
    const page = text(<PlanView plan={plan({ baselineStatus: 'COMPUTED', synthetic: true })} />);
    expect(page).toContain('which is not approved yet'); expect(page).toContain('Calculated with invented test rules, not with tax law.');
  });
  it('has a place in the review list', () => {
    const page = text(<ReviewQueueView goTo={() => {}} queue={{ caseId: 'c', reviewer: true, waiting: [{ kind: 'PLAN', id: 'p1', title: 'PLAN-3 Second income', preparedBy: 'writer', since: '2026-12-31T10:00:00Z', canDecide: true }] }} />);
    expect(page).toContain('Tax plan : PLAN-3 Second income'); expect(page).toContain('Go to tax plan');
  });
  it('refusals are explained in words', () => {
    for (const code of ['PREPARER_REQUIRED', 'REVIEWER_REQUIRED', 'NOT_FOUND', 'INPUT_INVALID', 'NOTHING_CHANGED', 'BASELINE_NOT_FOUND', 'BASELINE_REJECTED', 'BASELINE_CHANGED', 'BASELINE_NOT_APPROVED', 'ALREADY_DECIDED', 'STALE'])
      expect(taxEngineMessage(new TaxEngineRequestError(409, 'PLAN_' + code)), code).toMatch(/^[A-Z][^_]+\.$/);
  });
});

describe('tax plan on the server', () => {
  it('refuses a malformed request before anything is read or stored', async () => {
    const rpc = vi.fn(), store = new TaxEngineStore({ rpc } as any);
    const good = { title: 'Title', question: 'Question text', assessment: 'Assessment text', baselineRunId: 'x', scenarios: [{ name: 'Name', assumptions: 'Assumptions', changes: [{ factPath: 'a', value: '1' }] }] };
    for (const bad of [null, [], {}, { ...good, title: 5 }, { ...good, scenarios: 'x' }, { ...good, scenarios: Array(7).fill(good.scenarios[0]) }, { ...good, scenarios: [{ ...good.scenarios[0], changes: Array(51).fill({ factPath: 'a', value: '1' }) }] }, { ...good, scenarios: [{ ...good.scenarios[0], changes: [{ factPath: 'a', value: 1 }] }] }])
      await expect(store.createPlan('t', 'u', 'c', bad)).rejects.toMatchObject({ code: 'PLAN_INPUT_INVALID', status: 400 });
    expect(rpc).not.toHaveBeenCalled();
  });
});
