import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export function permittedEvidencePath(file) {
  if (file === 'package.json') return true;
  return typeof file === 'string' && /^(?:docs|src|qa|scripts|config|supabase\/migrations)\//.test(file)
    && !file.includes('\\') && !file.split('/').some(part => !part || part.startsWith('.') || /^_hardening_backup/i.test(part));
}

// The generator and verifier share the eligibility rule, but obtain the expected set
// independently of the generated matrix. Untracked local notes are never release evidence.
export function eligibleInventoryPath(file) {
  return permittedEvidencePath(file) && /^(?:docs\/|supabase\/migrations\/)/.test(file)
    && /\.(md|sql)$/.test(file) && !file.includes('taxguard-master-traceability');
}
export function listEvidencePaths(root) {
  return execFileSync('git', ['-C', root, 'ls-files', '-z', '--', 'docs', 'supabase/migrations'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    .split('\0').filter(eligibleInventoryPath).sort();
}
const normalized = content => content.toString('utf8').replace(/\r\n/g, '\n');
const digest = content => createHash('sha256').update(content).digest('hex');
function exactSet(actual, expected, prefix) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) throw new Error(prefix + '_EXPECTED_SET_REQUIRED');
  const seen = new Set(actual), required = new Set(expected);
  if (seen.size !== actual.length || required.size !== expected.length) throw new Error(prefix + '_DUPLICATE');
  const missing = expected.find(x => !seen.has(x));
  if (missing !== undefined) throw new Error(prefix + '_MISSING:' + missing);
  const extra = actual.find(x => !required.has(x));
  if (extra !== undefined) throw new Error(prefix + '_UNEXPECTED:' + extra);
}
export function dimensionCounts(rows, routeInventory, versionMap) {
  const counts = {};
  for (const group of routeInventory.groups) counts[group.kind] = (counts[group.kind] || 0) + group.routes.length;
  const sum = keys => keys.reduce((n, k) => n + (counts[k] || 0), 0);
  const implemented = r => ['IMPLEMENTED AND VALIDATED', 'IMPLEMENTED BUT INSUFFICIENTLY TESTED'].includes(r.status);
  const frontend = rows.filter(r => r.id.startsWith('ROLE-') || r.id.startsWith('STAGE-') && r.id.endsWith('-PRODUCT') || r.id.startsWith('CONTROL-FRONTEND-') || r.id.startsWith('CONTROL-PHASE12C-'));
  return {
    source_implementation: [rows.filter(implemented).length, rows.length],
    permanent_database_implementation: [versionMap.entries.filter(e => e.kind === 'core').length, versionMap.entries.length],
    api_integration: [sum(['DURABLE', 'STATELESS', 'DIAGNOSTIC']), sum(['DURABLE', 'STATELESS', 'DIAGNOSTIC', 'VOLATILE_REFUSED', 'DURABLE_GATED', 'PROVIDER_REFUSED'])],
    frontend_integration: [frontend.filter(implemented).length, frontend.length],
    automated_validation: [rows.filter(r => r.status === 'IMPLEMENTED AND VALIDATED').length, rows.length],
    browser_acceptance: [0, rows.length],
    production_commissioning: [0, 1],
    professional_and_regulatory_acceptance: [0, 1],
  };
}
export function verifyTraceability(matrix, read, expectedInventory) {
  if (!Array.isArray(expectedInventory) || !expectedInventory.length || expectedInventory.some(p => !eligibleInventoryPath(p))) throw new Error('TRACEABILITY_INVENTORY_EXPECTED_SET_REQUIRED');
  const ids = matrix.requirements.map(row => row.id);
  if (new Set(ids).size !== ids.length) throw new Error('TRACEABILITY_DUPLICATE_ID');
  for (let agent = 0; agent <= 60; agent++) if (!ids.includes(`AGENT-A${String(agent).padStart(2, '0')}`)) throw new Error('TRACEABILITY_AGENT_MISSING');
  for (let stage = 1; stage <= 18; stage++) for (const part of ['GATE', 'PRODUCT']) if (!ids.includes(`STAGE-${String(stage).padStart(2, '0')}-${part}`)) throw new Error('TRACEABILITY_STAGE_MISSING');
  const register = JSON.parse(normalized(read('docs/release/master-development-60/canonical-requirement-register.json')));
  exactSet(ids, register.requirements.map(r => r.id), 'TRACEABILITY_REQUIREMENT');
  for (const row of matrix.requirements) {
    if (!matrix.classifications.includes(row.status)) throw new Error('TRACEABILITY_STATUS_INVALID');
    if (row.browserAcceptance !== 'NOT VERIFIED') throw new Error('TRACEABILITY_BROWSER_EVIDENCE_REQUIRED');
    for (const file of [...row.implementation, ...row.tests]) {
      if (!permittedEvidencePath(file)) throw new Error('TRACEABILITY_PATH_DENIED');
      if (matrix.evidence_versions?.[file] !== digest(normalized(read(file)))) throw new Error(`TRACEABILITY_EVIDENCE_DRIFT:${file}`);
    }
  }
  if (!Array.isArray(matrix.source_inventory)) throw new Error('TRACEABILITY_INVENTORY_EXPECTED_SET_REQUIRED');
  for (const source of matrix.source_inventory) if (!eligibleInventoryPath(source.file)) throw new Error('TRACEABILITY_PATH_DENIED');
  exactSet(matrix.source_inventory.map(s => s.file), expectedInventory, 'TRACEABILITY_INVENTORY');
  for (const source of matrix.source_inventory) {
    const content = normalized(read(source.file));
    const headings = source.file.endsWith('.md') ? content.split('\n').filter(line => /^#{1,3} /.test(line)) : [];
    if (digest(content) !== source.sha256 || Buffer.byteLength(content) !== source.bytes
      || JSON.stringify(headings) !== JSON.stringify(source.headings)) throw new Error(`TRACEABILITY_INVENTORY_DRIFT:${source.file}`);
  }
  const routeInventory = JSON.parse(normalized(read('docs/development/production-route-inventory.json')));
  const versionMap = JSON.parse(normalized(read('docs/development/production-migration-version-map.json')));
  for (const [name, [numerator, denominator]] of Object.entries(dimensionCounts(matrix.requirements, routeInventory, versionMap))) {
    const saved = matrix.development_dimensions?.[name];
    const percent = denominator > 0 ? Number((numerator * 100 / denominator).toFixed(1)) : 0;
    if (!saved || saved.numerator !== numerator || saved.denominator !== denominator || saved.percent !== percent) throw new Error(`TRACEABILITY_DIMENSION_DRIFT:${name}`);
  }
  return { requirements: ids.length, agents: 61, stages: 18, inventoriedFiles: expectedInventory.length, status: 'PASS', browserAcceptance: 'NOT VERIFIED', releaseAuthorized: false };
}
