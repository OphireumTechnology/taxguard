import fs from 'node:fs';
import { expect, it } from 'vitest';
import { listEvidencePaths, permittedEvidencePath, verifyTraceability } from '../../scripts/traceability-integrity.mjs';
const original = JSON.parse(fs.readFileSync('docs/taxguard-master-traceability.json', 'utf8'));
const clone = () => structuredClone(original);
const expectedInventory = listEvidencePaths(process.cwd());
const evidenceSnapshot = new Map<string, Buffer>();
const read = (file: string) => {
  const cached = evidenceSnapshot.get(file);
  if (cached) return cached;
  const content = fs.readFileSync(file);
  evidenceSnapshot.set(file, content);
  return content;
};
it('verifies actual requirement source/test and inventory hashes without certifying browser or release', () => {
  expect(verifyTraceability(original, read, expectedInventory)).toMatchObject({ status: 'PASS', releaseAuthorized: false, browserAcceptance: 'NOT VERIFIED' });
}, 20_000);
it.each(['../outside', 'docs/../outside', 'C:/private', 'src\\private', 'docs/_hardening_backup/file.md', '.git/config'])('rejects protected or traversal evidence %s', path => expect(permittedEvidencePath(path)).toBe(false));
it('rejects code evidence drift', () => {
  const matrix = clone(); matrix.evidence_versions[matrix.requirements[0].implementation[0]] = '0'.repeat(64);
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_EVIDENCE_DRIFT');
});
it('rejects source inventory drift', () => {
  const matrix = clone(); matrix.source_inventory[0].sha256 = '0'.repeat(64);
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_INVENTORY_DRIFT');
});
it('rejects duplicate or missing architecture coverage', () => {
  const matrix = clone(); matrix.requirements.push(matrix.requirements[0]); expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_DUPLICATE_ID');
  matrix.requirements.pop(); matrix.requirements.shift(); expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_AGENT_MISSING');
});
it('refuses invented browser acceptance', () => {
  const matrix = clone(); matrix.requirements[0].browserAcceptance = 'PASS';
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_BROWSER_EVIDENCE_REQUIRED');
});
it('permits only the exact root package manifest while denying private root configuration', () => {
  expect(permittedEvidencePath('package.json')).toBe(true);
  for (const file of ['.npmrc', '.env', '../package.json', 'package.json/../private']) expect(permittedEvidencePath(file)).toBe(false);
});

it('rejects a validly hashed but omitted inventory entry', () => {
  const matrix = clone(); matrix.source_inventory.pop();
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_INVENTORY_MISSING');
});
it('rejects duplicate, unexpected and stale numeric evidence', () => {
  const matrix = clone(); matrix.source_inventory.push(matrix.source_inventory[0]);
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_INVENTORY_DUPLICATE');
  matrix.source_inventory.pop();
  matrix.source_inventory.push({ ...matrix.source_inventory[0], file: 'docs/not-in-tracked-tree.md' });
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_INVENTORY_UNEXPECTED');
  matrix.source_inventory.pop();
  matrix.development_dimensions.api_integration.denominator++;
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_DIMENSION_DRIFT');
});
it('rejects an omitted non-agent, non-stage requirement', () => {
  const matrix = clone(); const i = matrix.requirements.findIndex((r: { id: string }) => r.id.startsWith('CONTROL-'));
  matrix.requirements.splice(i, 1);
  expect(() => verifyTraceability(matrix, read, expectedInventory)).toThrow('TRACEABILITY_REQUIREMENT_MISSING');
});
