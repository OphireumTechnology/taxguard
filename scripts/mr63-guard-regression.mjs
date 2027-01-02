import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { verifyTraceability, listEvidencePaths, dimensionCounts } from './traceability-integrity.mjs';
import { forbiddenRuntimePaths, trackedRuntimePaths } from './verify-no-runtime-data.mjs';
const ids = [...Array.from({ length: 61 }, (_, i) => 'AGENT-A' + String(i).padStart(2, '0')),
  ...Array.from({ length: 18 }, (_, i) => ['GATE','PRODUCT'].map(k => 'STAGE-' + String(i + 1).padStart(2, '0') + '-' + k)).flat(), 'CONTROL-SYNTHETIC'];
const routes = { groups: [{ kind: 'DURABLE', routes: ['a'] }, { kind: 'DURABLE_GATED', routes: ['b'] }] };
const versions = { entries: [{ kind: 'core' },{ kind: 'proposal' }] };
const evidence = new Map([
  ['docs/release/master-development-60/canonical-requirement-register.json', JSON.stringify({ requirements: ids.map(id => ({ id })) })],
  ['docs/development/production-route-inventory.json', JSON.stringify(routes)],
  ['docs/development/production-migration-version-map.json', JSON.stringify(versions)],
  ['docs/review.md', '# Synthetic review\n'], ['supabase/migrations/one.sql','SELECT 1;\n'],
  ['src/proof.ts','synthetic proof'],
]);
const sha = s => createHash('sha256').update(s).digest('hex');
const expected = ['docs/review.md','supabase/migrations/one.sql'];
function fixture() {
  const requirements = ids.map(id => ({ id, status: 'IMPLEMENTED AND VALIDATED', browserAcceptance: 'NOT VERIFIED', implementation: ['src/proof.ts'], tests: [] }));
  return { requirements, classifications: ['IMPLEMENTED AND VALIDATED'], evidence_versions: { 'src/proof.ts': sha(evidence.get('src/proof.ts')) },
    source_inventory: expected.map(file => ({ file, sha256: sha(evidence.get(file)), bytes: Buffer.byteLength(evidence.get(file)), headings: file.endsWith('.md') ? ['# Synthetic review'] : [] })),
    development_dimensions: Object.fromEntries(Object.entries(dimensionCounts(requirements, routes, versions)).map(([k,[numerator,denominator]])=>[k, { numerator,denominator,percent:denominator?Number((numerator/denominator*100).toFixed(1)):0 }])) };
}
const read = file => { assert.ok(evidence.has(file), 'unexpected read: ' + file); return Buffer.from(evidence.get(file)); };
test('complete inventory does not authorize release', () => assert.equal(verifyTraceability(fixture(), read, expected).releaseAuthorized, false));
for (const [label, mutate, error] of [
  ['missing file', m=>m.source_inventory.pop(), /INVENTORY_MISSING/],
  ['duplicate file', m=>m.source_inventory.push(m.source_inventory[0]), /INVENTORY_DUPLICATE/],
  ['unexpected path', m=>m.source_inventory.push({...m.source_inventory[0],file:'docs/extra.md'}), /INVENTORY_UNEXPECTED/],
  ['stale bytes', m=>m.source_inventory[0].bytes++, /INVENTORY_DRIFT/],
  ['stale headings', m=>m.source_inventory[0].headings=[], /INVENTORY_DRIFT/],
  ['omitted control', m=>m.requirements.pop(), /REQUIREMENT_MISSING/],
  ['false denominator', m=>m.development_dimensions.api_integration.denominator++, /DIMENSION_DRIFT/],
  ['injected browser acceptance', m=>m.requirements[0].browserAcceptance='PASS', /BROWSER_EVIDENCE_REQUIRED/],
]) test(label, ()=> { const m=fixture(); mutate(m); assert.throws(()=>verifyTraceability(m,read,expected),error); });
test('expected inventory must be independent', ()=>assert.throws(()=>verifyTraceability(fixture(),read),/EXPECTED_SET_REQUIRED/));
test('tracked inventory ignores untracked and protected paths; runtime guard catches even force-added data', ()=>{
  const root=mkdtempSync(join(tmpdir(),'tg63-'));
  try {
    const git = (...args)=>execFileSync('git',['-C',root,...args],{stdio:'ignore'});
    git('init','-q'); mkdirSync(join(root,'docs','.private'),{recursive:true}); mkdirSync(join(root,'.taxguard-pgdata','pg_wal'),{recursive:true});
    writeFileSync(join(root,'docs','tracked.md'),'# ok'); writeFileSync(join(root,'docs','untracked.md'),'private');
    writeFileSync(join(root,'docs','.private','note.md'),'private'); writeFileSync(join(root,'.taxguard-pgdata','pg_wal','synthetic'),'not a real db');
    git('add','docs/tracked.md','docs/.private/note.md','.taxguard-pgdata/pg_wal/synthetic');
    assert.deepEqual(listEvidencePaths(root),['docs/tracked.md']);
    assert.deepEqual(trackedRuntimePaths(root),['.taxguard-pgdata/pg_wal/synthetic']);
    assert.deepEqual(forbiddenRuntimePaths(['src/db.ts','docs/pg_wal.md','test/PG_VERSION','nested/.taxguard-pgdata-local/base/a']),['test/PG_VERSION','nested/.taxguard-pgdata-local/base/a']);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
