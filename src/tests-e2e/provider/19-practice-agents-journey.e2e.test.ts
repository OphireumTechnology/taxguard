import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { auditAccessibility } from '../a11yAudit';
import { api, closeBrowser, dumpOnFailure, durableSession, liveSessionWithToken, providerControl, providerToken, realErrors, sees, type Session } from '../helpers';

// The agents that examine the practice (A51-A60), in the browser: one administrator runs each of them, another one judges it. Synthetic figures only.
const FIRST = 'd0000000-0000-4000-8000-000000000ad1', SECOND = 'd0000000-0000-4000-8000-000000000ad2', PREPARER = 'd0000000-0000-4000-8000-000000000002';
const FIGURES: Record<string, unknown> = { A51: { audit_event_count: 12, events_missing_correlation: 0, unlinked_decision_count: 0 }, A52: { skipped_stage_gates: 0 }, A53: { unencrypted_export_attempts: 0 }, A54: { auth_denials_24h: 3 }, A55: { orphaned_assignments: 0 },
  A56: { active_kill_switches: 0, unapproved_model_attempts: 0, budget_breaches: 0 }, A57: { claims: [{ claim_id: 'claim-1', text: 'Synthetic wages agree with the source document' }] }, A58: { database_ready: true, auth_ready: true, failed_jobs_count: 0, http_5xx_count_1h: 0, queue_age_seconds: 1 },
  A59: { providers: [{ provider: 'synthetic', status: 'NOT_CONFIGURED' }] }, A60: { cases_by_stage: { intake: 3, review: 1 } } };
const tokens: Record<string, string> = {};
const open = async (uid: string) => { const s = await liveSessionWithToken(tokens[uid], '/staff'); await s.page.getByRole('button', { name: 'AI Control Center' }).first().click(); await s.page.getByRole('button', { name: /Workforce matrix/i }).or(s.page.getByRole('tab', { name: /Workforce matrix/i })).first().click(); await results(s).waitFor(); return s; };
const results = (s: Session) => s.page.getByRole('region', { name: 'Results of these checks' });
const stored = async (uid: string) => (await api(tokens[uid], 'GET', '/api/ai-workforce/practice-results'));

beforeAll(async () => { for (const uid of [FIRST, SECOND, PREPARER]) {
  expect((await providerControl('/e2e/provider-user', { uid, email: `${uid}@example.test`, name: `Synthetic ${uid}`, password: 'Synthetic-pass-1!' })).status).toBe(200);
  const session = await durableSession(await providerToken(uid)); expect(session.status, uid).toBe(200); tokens[uid] = session.body.token; } });
afterEach(async ctx => { if (ctx.task.result?.state === 'fail') await dumpOnFailure(ctx.task.name); });
afterAll(async () => { await closeBrowser(); });

it('runs every agent, refuses a check without figures, and leaves the decision to somebody else', async () => {
  const s = await open(FIRST), run = async (id: string, figures: unknown) => { await s.page.getByLabel('Select governance agent').selectOption(id); await s.page.getByLabel(/^Figures for the check/).fill(JSON.stringify(figures)); await s.page.getByRole('button', { name: `Run ${id} Governance Check` }).click(); };
  await run('A51', {}); await s.page.getByRole('alert').first().waitFor(); expect((await stored(FIRST)).body.items).toEqual([]);
  for (const [id, figures] of Object.entries(FIGURES)) { await run(id, figures); await sees(s.page, `${id} governance advisory generated (advisory only).`); }
  await expect.poll(() => results(s).getByText('Waiting for another person. You ran this check.').count()).toBe(10); expect(await results(s).getByRole('group').count()).toBe(0);
  expect((await stored(FIRST)).body.items.map((r: any) => r.advisory.agent_id).sort()).toEqual(Object.keys(FIGURES)); await s.context.close();
});
it('lets a second administrator decide once, with a reason, and shows it to both', async () => {
  const s = await open(SECOND), group = results(s).getByRole('group', { name: /^Decision on A55/ }), button = group.getByRole('button', { name: 'Acknowledge' });
  expect(await button.isDisabled()).toBe(true); await group.getByLabel(/^Reason/).fill('Synthetic second look'); await button.focus(); await s.page.keyboard.press('Enter');
  await sees(s.page, 'Decision on A55 recorded.'); await sees(s.page, /Acknowledge by .*: Synthetic second look/); expect(await group.count()).toBe(0); expect(realErrors(s)).toEqual([]);
  const { advisory } = (await stored(FIRST)).body.items.find((r: any) => r.advisory.agent_id === 'A51');
  const own = await api(tokens[FIRST], 'POST', `/api/ai-workforce/advisories/${advisory.advisory_id}/decisions`, { request_id: 'own-1', agent_id: 'A51', scope: advisory.scope, expected_evidence_fingerprint: advisory.evidence_fingerprint, decision: 'ACKNOWLEDGE', rationale: 'I judge my own check' });
  expect(own.status, JSON.stringify(own.body)).toBeGreaterThanOrEqual(403); await s.context.close();
});
it('gives the results to nobody else, and says when they cannot be loaded', async () => {
  expect((await stored(PREPARER)).status).toBe(403); expect((await stored('')).status).toBe(401);
  const s = await liveSessionWithToken(tokens[SECOND], '/staff'); let broken = true; await s.page.route('**/api/ai-workforce/practice-results', r => broken ? r.abort('connectionreset') : r.continue());
  await s.page.getByRole('button', { name: 'AI Control Center' }).first().click(); await s.page.getByRole('button', { name: /Workforce matrix/i }).or(s.page.getByRole('tab', { name: /Workforce matrix/i })).first().click();
  const again = results(s).getByRole('button', { name: 'Load again' }); await again.waitFor(); broken = false; await again.click(); await results(s).getByText(/^A55 ·/).first().waitFor(); await s.context.close();
});
it.each([[1280, 800], [390, 844]])('is accessible at %i pixels', async (width, height) => {
  const s = await open(SECOND); await s.page.setViewportSize({ width, height }); await results(s).getByRole('group').first().waitFor();
  const audit = await auditAccessibility(s.page, '[aria-labelledby="practice-results-heading"]'); expect(audit, JSON.stringify(audit).slice(0, 1500)).toEqual([]); await s.context.close();
});
