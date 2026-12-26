import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiagnosticFindingView } from '../components/admin/DiagnosticFindingView';
import { DiagnosticsOverviewView } from '../components/admin/DiagnosticsOverviewView';
import { summarize } from '../server/diagnostics/summary';
import type { DiagnosticsOverview, FindingDetail } from '../services/diagnosticsService';
import { FINDING_MOVES, FINDING_STATES, type CheckResult } from '../shared/diagnosticCatalog';

const data = (over: Partial<DiagnosticsOverview> = {}): DiagnosticsOverview => ({ lastRun: null, history: [], modules: null, openBySeverity: {}, casesByStage: {}, jobsByStatus: {}, agentJobsByStatus: {}, runningCommit: null,
  evidence: { state: 'NOT_CONFIGURED', commit: null, collectedAt: null }, live: { checkedAt: '2026-12-26T10:00:00.000Z', process: { state: 'OK', uptimeSeconds: 600 }, database: { state: 'UNAVAILABLE', migrationReadiness: 'DATABASE_UNAVAILABLE' }, identity: { state: 'OK' }, storage: { state: 'OK' },
    scanner: { state: 'OK' }, ai: { state: 'NOT_CONFIGURED' }, securityEvents: { mode: 'MEMORY_ONLY' }, serverErrors: null, alerts: [{ condition: 'DATABASE_UNAVAILABLE', blocksReadiness: true }] }, ...over });
const html = (d: DiagnosticsOverview) => renderToStaticMarkup(<DiagnosticsOverviewView data={d} onModule={() => {}} />);
const ran = (results: CheckResult[]) => data({ lastRun: { runId: 'r', at: '2026-12-26T10:00:00Z', startedBy: 'adm', serverCommit: null, results }, modules: summarize(results).modules });
const finding = (over: Partial<FindingDetail> = {}): FindingDetail => ({ findingId: 'f', checkId: 'DAG03-01', subject: 'synthetic_function()', detail: null, severity: 'CRITICAL', repairClass: 'HUMAN_ONLY', state: 'DETECTED', present: true, timesReopened: 0, firstSeenAt: '2026-12-26T10:00:00Z',
  lastSeenAt: '2026-12-26T10:00:00Z', lastMeasuredAt: '2026-12-26T10:00:00Z', version: 1, rootCause: null, recommendation: null, recommendedBy: null, approvedBy: null, repairReference: null, repairedBy: null, testReference: null, verifiedBy: null, events: [], ...over });
const view = (f: FindingDetail, me = 'me') => renderToStaticMarkup(<DiagnosticFindingView finding={f} me={me} busy={false} onStep={() => {}} onClose={() => {}} />);

describe('command center', () => {
  it('says plainly what was not measured and never invents a state', () => {
    const page = html(data()); expect(page).toContain('No diagnosis has been made yet'); expect(page).toContain('Not measured'); expect(page).toContain('Unavailable'); expect(page).toContain('Database unavailable'); expect(page).not.toMatch(/healthy|score|%/i);
  });
  it('does not turn an incomplete module into a passed one', () => {
    const page = html(ran([{ checkId: 'DAG01-01', outcome: 'PASS' }, { checkId: 'DAG10-01', outcome: 'NOT_MEASURED', reason: 'No gap list was found' }]));
    expect(page).toContain('No finding, but not everything was measured'); expect(page).not.toContain('All checks passed'); expect(page).toContain('Release blockers: Not measured'); expect(page).toContain('not measured (No gap list was found)');
  });
  it('names the open release blockers', () => { expect(html(ran([{ checkId: 'DAG10-01', outcome: 'FINDING', subjects: [{ subject: 'R1' }, { subject: 'R2' }] }]))).toContain('2 open (R1, R2)'); });
});
describe('finding', () => {
  it('offers exactly the steps that the database allows', () => {
    for (const state of FINDING_STATES) expect((view(finding({ state })).match(/<button/g) ?? []).length - 1, state).toBe(FINDING_MOVES[state].length);
  });
  it('tells the person who recommended or repaired that another one has to go on', () => {
    expect(view(finding({ state: 'RECOMMENDED', recommendedBy: 'me' }))).toContain('another administrator has to do this'); expect(view(finding({ state: 'RECOMMENDED', recommendedBy: 'other' }))).not.toContain('another administrator has to do this');
    expect(view(finding({ state: 'TESTED', repairedBy: 'me' }))).toContain('Verify: another administrator has to do this');
  });
  it('shows text of the database as text', () => { expect(view(finding({ subject: '<img src=x onerror=1>' }))).not.toContain('<img'); });
});
