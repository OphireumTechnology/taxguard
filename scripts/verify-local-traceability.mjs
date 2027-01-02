import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listEvidencePaths, verifyTraceability } from './traceability-integrity.mjs';
const root = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const matrix = JSON.parse(fs.readFileSync(path.join(root, 'docs/taxguard-master-traceability.json'), 'utf8'));
try {
  console.log(JSON.stringify(verifyTraceability(matrix, file => {
    const resolved = fs.realpathSync(path.join(root, file));
    if (!resolved.startsWith(root + path.sep) || fs.lstatSync(path.join(root, file)).isSymbolicLink()) throw new Error('TRACEABILITY_PATH_DENIED');
    return fs.readFileSync(resolved);
  }, listEvidencePaths(root))));
} catch (error) { console.error('TRACEABILITY_VERIFICATION_FAILED:', error instanceof Error ? error.message : 'unavailable evidence'); process.exitCode = 1; }
