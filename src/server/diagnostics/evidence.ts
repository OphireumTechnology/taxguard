/**
 * Turns raw evidence into the answers of the diagnostic checks. Pure functions: the same evidence always gives the same
 * answer. Nothing here estimates: what the evidence does not show is NOT_MEASURED.
 */
import { createHash } from 'node:crypto';
import { checkById, DIAGNOSTIC_CHECKS, type CheckResult } from '../../shared/diagnosticCatalog';

/** The part of the record of `npm run verify` that is used here. */
export interface VerificationRecord { commit: string; suites: Record<string, { status: string; commit?: string }> }
export interface HostedChecks { commit: string; checks: Array<{ name: string; status: string }> }
export interface GapEntry { id: string; severity: string; title: string; status: string }

const result = (checkId: string, findings: CheckResult['subjects'], unknown: string[] = []): CheckResult =>
  findings?.length ? { checkId, outcome: 'FINDING', subjects: findings } : unknown.length ? { checkId, outcome: 'NOT_MEASURED', reason: unknown.join('; ').slice(0, 500) } : { checkId, outcome: 'PASS' };

export function repositoryResults(input: { commit: string; record: VerificationRecord | null; hosted: HostedChecks | null; gaps: GapEntry[] | null }): CheckResult[] {
  const current = input.record?.commit === input.commit ? input.record : null;
  return DIAGNOSTIC_CHECKS.filter(c => c.source === 'REPOSITORY').map(c => {
    if (c.suites) {
      if (!current) return result(c.id, [], [input.record ? 'The complete check belongs to another commit' : 'No record of a complete check']);
      const status = (name: string) => { const s = current.suites[name]; return !s ? 'missing' : (s.commit ?? input.commit) === input.commit ? s.status : 'of another commit'; };
      return result(c.id, c.suites.filter(n => status(n) === 'FAILED').map(n => ({ subject: n, detail: 'The part failed' })),
        c.suites.filter(n => !['PASSED', 'FAILED'].includes(status(n))).map(n => `${n}: ${status(n).toLowerCase()}`));
    }
    if (c.id === 'DAG08-03') {
      if (input.hosted?.commit !== input.commit || !input.hosted.checks.length) return result(c.id, [], ['No result from GitHub for this commit']);
      return result(c.id, input.hosted.checks.filter(h => h.status === 'failed').map(h => ({ subject: h.name.slice(0, 200), detail: 'Failed at GitHub' })),
        input.hosted.checks.filter(h => !['passed', 'failed', 'skipped'].includes(h.status)).map(h => `${h.name}: ${h.status}`));
    }
    if (!input.gaps) return result(c.id, [], ['No gap list was found']);
    return result(c.id, input.gaps.filter(g => ['P0', 'P1'].includes(g.severity) && g.status !== 'CLOSED').map(g => ({ subject: g.id, detail: `${g.severity}: ${g.title}`.slice(0, 300) })));
  });
}

export interface RuntimeFacts {
  agents: { total: number; reserved: readonly string[] };
  securityEvents: { mode: string; failed?: number; dropped?: number };
  /** Internal errors answered since the start, or null when this server does not count them. */
  serverErrors: number | null;
  database: { state: string; schema: string };
}
export function runtimeResults(f: RuntimeFacts): CheckResult[] {
  const lost = (f.securityEvents.failed ?? 0) + (f.securityEvents.dropped ?? 0);
  return [
    result('DAG03-03', lost ? [{ subject: 'security-events', detail: `${lost} lost since the start` }] : [], f.securityEvents.mode.startsWith('DURABLE') ? [] : ['Security events are kept in memory only']),
    result('DAG04-01', [...(f.agents.total === 61 ? [] : [{ subject: 'agent-count', detail: `${f.agents.total} agents are defined` }]),
      ...(f.agents.reserved.length === 1 && f.agents.reserved[0] === 'A39' ? [] : [{ subject: 'A39', detail: 'A39 is not the only reserved agent' }])]),
    result('DAG07-03', f.serverErrors ? [{ subject: 'internal-errors', detail: `${f.serverErrors} since the start` }] : [], f.serverErrors === null ? ['This server does not count its internal errors'] : []),
    result('DAG09-03', f.database.state === 'OK' && f.database.schema !== 'DATABASE_READY' ? [{ subject: 'database-parts', detail: f.database.schema.slice(0, 100) }] : [], f.database.state === 'OK' ? [] : ['The database did not answer']),
  ];
}

/** Results from the database, checked before they are believed: known checks of that source only, each at most once. */
export function resultsFrom(source: 'DATABASE' | 'REPOSITORY', value: unknown): CheckResult[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const seen = new Set<string>();
  for (const r of value as CheckResult[]) {
    if (!r || typeof r !== 'object' || checkById.get(r.checkId)?.source !== source || seen.has(r.checkId)) return null;
    seen.add(r.checkId);
    if (!['PASS', 'FINDING', 'NOT_MEASURED'].includes(r.outcome)) return null;
    const subjects = r.subjects ?? [];
    if (!Array.isArray(subjects) || subjects.length > 500 || (r.outcome === 'FINDING') !== subjects.length > 0) return null;
    if (subjects.some(s => typeof s?.subject !== 'string' || !s.subject || s.subject.length > 200 || (s.detail !== undefined && (typeof s.detail !== 'string' || s.detail.length > 300)))) return null;
  }
  return value as CheckResult[];
}

export interface EvidenceBundle { commit: string; clean: boolean; collectedAt: string; results: CheckResult[]; sha256: string }
const digest = (b: Omit<EvidenceBundle, 'sha256'>) => createHash('sha256').update(JSON.stringify([b.commit, b.clean, b.collectedAt, b.results])).digest('hex');
/** The checksum shows damage and careless edits. It is not a signature: who can write the file can also make a new checksum. */
export const sealBundle = (b: Omit<EvidenceBundle, 'sha256'>): EvidenceBundle => ({ commit: b.commit, clean: b.clean, collectedAt: b.collectedAt, results: b.results, sha256: digest(b) });
export type BundleCheck = { ok: true; bundle: EvidenceBundle } | { ok: false; reason: 'EVIDENCE_INVALID' | 'EVIDENCE_CHANGED' | 'EVIDENCE_OF_UNCOMMITTED_CODE' };
export function verifyBundle(value: unknown): BundleCheck {
  const b = value as EvidenceBundle;
  if (!b || typeof b !== 'object' || typeof b.commit !== 'string' || !/^[0-9a-f]{40}$/.test(b.commit) || typeof b.clean !== 'boolean' || !Number.isFinite(Date.parse(b.collectedAt)) || typeof b.sha256 !== 'string')
    return { ok: false, reason: 'EVIDENCE_INVALID' };
  if (digest(b) !== b.sha256) return { ok: false, reason: 'EVIDENCE_CHANGED' };
  if (!resultsFrom('REPOSITORY', b.results)) return { ok: false, reason: 'EVIDENCE_INVALID' };
  return b.clean ? { ok: true, bundle: b } : { ok: false, reason: 'EVIDENCE_OF_UNCOMMITTED_CODE' };
}
