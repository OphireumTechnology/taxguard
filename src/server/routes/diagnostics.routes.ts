/**
 * Diagnostics for administrators (proposal 20261226160000): ten modules of fixed checks, their history and the steps of a
 * finding from detected to reported. The database decides who may do what. Nothing here repairs anything, and what was not
 * measured is answered as NOT_MEASURED. In production this router stays closed until the owner approves the cutover.
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { checkById, DIAGNOSTIC_CHECKS, DIAGNOSTIC_MODULES, FINDING_STATES, type CheckResult } from '../../shared/diagnosticCatalog';
import { buildWorkforceMatrix } from '../../ai/workforceMatrix';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { resultsFrom, runtimeResults, verifyBundle } from '../diagnostics/evidence';
import { summarize } from '../diagnostics/summary';
import { diagnostics as diagnose, type HealthProbes } from '../observability/health';
import { evaluateAlerts } from '../observability/operationalAlerts';
import { requireOperationalAdministrator } from '../operationalDiagnostics';
import { getSupabaseAdmin } from '../supabase';
import { derivedNoteId, PracticeStoreError, type PracticeRpcClient } from '../taxguard/practice/practiceStore';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';

export interface DiagnosticsRouterDeps {
  probes: () => HealthProbes; serverErrors?: () => number | null;
  client?: () => PracticeRpcClient; authenticate?: RequestHandler; commit?: () => string | null; evidenceFile?: () => string | undefined;
}
export type EvidenceState = 'CURRENT' | 'NOT_CONFIGURED' | 'EVIDENCE_UNREADABLE' | 'EVIDENCE_INVALID' | 'EVIDENCE_CHANGED' | 'EVIDENCE_OF_UNCOMMITTED_CODE' | 'OTHER_VERSION' | 'VERSION_UNKNOWN';
const REASONS: Record<Exclude<EvidenceState, 'CURRENT'>, string> = {
  NOT_CONFIGURED: 'No evidence file is set for this server', EVIDENCE_UNREADABLE: 'The evidence file cannot be read', EVIDENCE_INVALID: 'The evidence file is damaged', EVIDENCE_CHANGED: 'The evidence file was changed',
  EVIDENCE_OF_UNCOMMITTED_CODE: 'The evidence belongs to code that was not committed', OTHER_VERSION: 'The evidence belongs to another version', VERSION_UNKNOWN: 'This server does not know its own version',
};
const FORBIDDEN = new Set(['DIAGNOSTICS_ACCESS_DENIED', 'DIAGNOSTIC_SECOND_PERSON_REQUIRED', 'SESSION_AUTHORITY_DENIED', 'STAFF_MFA_REENROLLMENT_REQUIRED', 'STAFF_FRESH_SIGN_IN_REQUIRED']);
const CONFLICT = new Set(['DIAGNOSTIC_VERSION_CONFLICT', 'DIAGNOSTIC_STEP_INVALID', 'DIAGNOSTIC_NOT_YET_CLEAR', 'DIAGNOSTIC_RUN_CONFLICT']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_EVIDENCE_BYTES = 1_000_000;

/** The full commit of this server, or null. A short or missing one cannot prove which version is running. */
export function runningCommit(env: Readonly<Record<string, string | undefined>> = process.env): string | null {
  const value = (env.RAILWAY_GIT_COMMIT_SHA || env.GITHUB_SHA || env.TAXGUARD_BUILD_COMMIT || '').trim().toLowerCase();
  return /^[0-9a-f]{40}$/.test(value) ? value : null;
}
function readEvidence(file: string | undefined, commit: string | null): { state: EvidenceState; commit: string | null; collectedAt: string | null; results: CheckResult[] } {
  const none = (state: EvidenceState, of: { commit: string; collectedAt: string } | null = null) => ({ state, commit: of?.commit ?? null, collectedAt: of?.collectedAt ?? null, results: [] });
  if (!file) return none('NOT_CONFIGURED');
  let text;
  try { if (fs.statSync(file).size > MAX_EVIDENCE_BYTES) return none('EVIDENCE_INVALID'); text = fs.readFileSync(file, 'utf8'); } catch { return none('EVIDENCE_UNREADABLE'); }
  let value: unknown;
  try { value = JSON.parse(text); } catch { return none('EVIDENCE_INVALID'); }
  const checked = verifyBundle(value);
  if (checked.ok === false) return none(checked.reason);
  if (!commit) return none('VERSION_UNKNOWN', checked.bundle);
  if (checked.bundle.commit !== commit) return none('OTHER_VERSION', checked.bundle);
  return { state: 'CURRENT', commit: checked.bundle.commit, collectedAt: checked.bundle.collectedAt, results: checked.bundle.results };
}

export function createDiagnosticsRouter(deps: DiagnosticsRouterDeps) {
  const router = Router(), commit = () => (deps.commit ?? runningCommit)(), evidence = () => readEvidence((deps.evidenceFile ?? (() => process.env.TAXGUARD_DIAGNOSTIC_EVIDENCE_FILE))(), commit());
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !practiceStoreConfigured()) return res.status(503).json({ code: 'DIAGNOSTICS_UNAVAILABLE' });
    next();
  });
  router.use(deps.authenticate ?? authenticateToken, requireOperationalAdministrator as RequestHandler, (req: AuthenticatedRequest, res, next) =>
    req.token && /^tg_live_[a-f0-9]{64}$/.test(req.token) ? next() : res.status(403).json({ code: 'STORED_SESSION_REQUIRED' })); // not 401: the session is valid, only not stored

  const call = async <T>(req: AuthenticatedRequest, name: string, args: Record<string, unknown> = {}): Promise<T> => {
    let response;
    try {
      response = await (deps.client?.() ?? getSupabaseAdmin() as unknown as PracticeRpcClient).rpc(name, { p_tenant: req.user!.tenantId, p_actor: req.user!.id, p_hash: createHash('sha256').update(req.token!).digest('hex'), ...args });
    } catch { throw new PracticeStoreError('DIAGNOSTICS_UNAVAILABLE', 503); }
    if (response?.error) {
      const { code, message } = response.error;
      if (code === 'P0001' && typeof message === 'string' && /^[A-Z_]{3,64}$/.test(message)) throw new PracticeStoreError(message, FORBIDDEN.has(message) ? 403 : CONFLICT.has(message) ? 409 : message.endsWith('_NOT_FOUND') ? 404 : 400);
      throw new PracticeStoreError('DIAGNOSTICS_UNAVAILABLE', 503);
    }
    return response?.data as T;
  };
  const run = (handler: (req: AuthenticatedRequest) => Promise<unknown>, status = 200): RequestHandler => async (req, res) => {
    try { return res.status(status).json(await handler(req)); }
    catch (error) { return error instanceof PracticeStoreError ? res.status(error.status).json({ code: error.code }) : res.status(503).json({ code: 'DIAGNOSTICS_UNAVAILABLE' }); }
  };
  const invalid = () => new PracticeStoreError('DIAGNOSTIC_INPUT_INVALID', 400);
  const findingId = (req: AuthenticatedRequest) => { if (!UUID.test(String(req.params.id))) throw new PracticeStoreError('DIAGNOSTIC_FINDING_NOT_FOUND', 404); return req.params.id; };

  router.get('/', run(async req => {
    const [stored, work, live] = await Promise.all([call<{ lastRun: { results: CheckResult[] } | null }>(req, 'taxguard_diagnostic_overview'), call(req, 'taxguard_diagnostic_work'), diagnose(deps.probes())]);
    const { state, commit: of, collectedAt } = evidence();
    return { ...stored, work, modules: stored.lastRun ? summarize(stored.lastRun.results).modules : null, evidence: { state, commit: of, collectedAt }, runningCommit: commit(),
      live: { checkedAt: live.checkedAt, process: live.process, database: live.database, identity: live.identity, storage: live.storage, scanner: live.scanner, ai: live.ai, securityEvents: live.securityEvents,
        serverErrors: deps.serverErrors?.() ?? null, alerts: evaluateAlerts(live) } };
  }));

  router.post('/runs', run(async req => {
    const key = req.get('idempotency-key') ?? '';
    if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(key)) throw new PracticeStoreError('IDEMPOTENCY_KEY_REQUIRED', 400);
    const [structure, records, live] = await Promise.all([call(req, 'taxguard_diagnostic_collect'), call(req, 'taxguard_diagnostic_collect_records'), diagnose(deps.probes())]);
    const fromDatabase = Array.isArray(structure) && Array.isArray(records) ? resultsFrom('DATABASE', [...structure, ...records]) : null;
    if (!fromDatabase) throw new PracticeStoreError('DIAGNOSTICS_UNAVAILABLE', 503);
    const agents = buildWorkforceMatrix(), files = evidence();
    const answers = new Map([...fromDatabase, ...files.results, ...runtimeResults({ agents: { total: agents.length, reserved: agents.filter(a => !a.locallyImplemented).map(a => a.agentId) },
      securityEvents: live.securityEvents, serverErrors: deps.serverErrors?.() ?? null, database: { state: live.database.state, schema: live.database.migrationReadiness } })].map(r => [r.checkId, r]));
    const results = DIAGNOSTIC_CHECKS.map(c => ({ ...(answers.get(c.id) ?? { checkId: c.id, outcome: 'NOT_MEASURED' as const, reason: c.source === 'REPOSITORY' && files.state !== 'CURRENT' ? REASONS[files.state] : 'No answer' }),
      severity: checkById.get(c.id)!.severity, repair: checkById.get(c.id)!.repair, environment: live.environment.deployment || live.environment.nodeEnv || 'unknown' }));
    return call(req, 'taxguard_diagnostic_run_record', { p_run: derivedNoteId(req.user!.tenantId!, 'diagnostic-run', req.user!.id, key), p_commit: commit(), p_results: results });
  }, 201));

  router.get('/findings', run(async req => {
    const { module, open } = req.query, number = (v: unknown, fallback: number) => v === undefined ? fallback : typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : NaN;
    const limit = number(req.query.limit, 50), offset = number(req.query.offset, 0);
    if ((module !== undefined && !DIAGNOSTIC_MODULES.some(m => m.id === module)) || (open !== undefined && open !== 'true' && open !== 'false') || !(limit >= 1 && limit <= 100) || !(offset >= 0 && offset <= 100_000)) throw invalid();
    return call(req, 'taxguard_diagnostic_findings_list', { p_module: module ?? null, p_open: open === undefined ? null : open === 'true', p_limit: limit, p_offset: offset });
  }));
  router.get('/findings/:id', run(async req => call(req, 'taxguard_diagnostic_finding_get', { p_finding: findingId(req) })));
  router.post('/findings/:id/move', run(async req => {
    const id = findingId(req), { to, version, note, reference } = req.body ?? {};
    if (!FINDING_STATES.includes(to) || !Number.isInteger(version) || version < 1 || version > 1_000_000 || typeof note !== 'string' || note.length > 1000 || (reference !== undefined && reference !== null && (typeof reference !== 'string' || reference.length > 200))) throw invalid();
    return call(req, 'taxguard_diagnostic_move', { p_finding: id, p_to: to, p_version: version, p_note: note, p_reference: reference ?? null });
  }));
  return router;
}
