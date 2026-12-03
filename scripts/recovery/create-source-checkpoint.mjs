#!/usr/bin/env node
/**
 * TaxGuard AI — Master Recovery 4.1 Work Package 01
 * Recoverable Source Checkpoint & SHA-256 Manifest Generator
 *
 * Scans application source, package manifests, lockfiles, tests, canonical migrations,
 * scripts, and deployment configurations. Strictly excludes credentials, secrets,
 * private keys, local databases, taxpayer data, and node_modules.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'docs', 'recovery');

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.taxguard-data',
  '.cache',
  '.next',
  'coverage',
  'playwright-report',
  'test-results',
  'tmp',
]);

const EXCLUDED_FILE_PATTERNS = [
  /^\.env($|\.(?!example$))/i,
  /\.(pem|key|p12|pfx|crt|jks|sqlite|sqlite3|db|db-wal|db-shm)$/i,
  /^firebase-adminsdk.*\.json$/i,
  /service-account.*\.json$/i,
];

const EXCLUDED_REL_PATHS = new Set([
  'docs/recovery/source-checkpoint-manifest.json',
  'docs/recovery/migration-inventory.json',
  'docs/recovery/integration-evidence-bundle.json',
]);

function classifyFile(relPath) {
  if (relPath.startsWith('docs/proposed-migrations/')) return 'canonical_migration';
  if (relPath.startsWith('src/tests/') || relPath.startsWith('qa/')) return 'test_suite';
  if (relPath.startsWith('src/server/')) return 'backend_source';
  if (relPath.startsWith('src/ai/')) return 'ai_architecture';
  if (relPath.startsWith('src/services/')) return 'frontend_service';
  if (relPath.startsWith('src/')) return 'frontend_source';
  if (relPath === 'server.ts') return 'backend_entrypoint';
  if (relPath.startsWith('.github/') || relPath.endsWith('.config.ts') || relPath.endsWith('.config.js') || relPath === 'tsconfig.json' || relPath === 'CNAME') {
    return 'deployment_config';
  }
  if (relPath === 'package.json' || relPath === 'package-lock.json' || relPath === 'TAXGUARD_RELEASE_DEPENDENCIES.json') {
    return 'package_manifest';
  }
  if (relPath.startsWith('scripts/')) return 'automation_script';
  if (relPath.startsWith('docs/')) return 'documentation';
  return 'asset_or_misc';
}

function walk(dir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(ROOT, abs).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walk(abs, results);
      continue;
    }

    if (!entry.isFile()) continue;
    if (EXCLUDED_REL_PATHS.has(rel)) continue;
    if (EXCLUDED_FILE_PATTERNS.some((re) => re.test(entry.name))) continue;

    const buf = fs.readFileSync(abs);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    results.push({
      path: rel,
      category: classifyFile(rel),
      bytes: buf.length,
      sha256,
    });
  }
  return results;
}

function buildMigrationInventory() {
  const migDir = path.join(ROOT, 'docs', 'proposed-migrations');
  if (!fs.existsSync(migDir)) return { count: 0, rollbackCount: 0, migrations: [] };

  const files = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const rollbackDir = path.join(migDir, 'rollback');
  const rollbackFiles = fs.existsSync(rollbackDir)
    ? fs.readdirSync(rollbackDir).filter((f) => f.endsWith('.sql')).sort()
    : [];

  const migrations = files.map((file) => {
    const abs = path.join(migDir, file);
    const content = fs.readFileSync(abs, 'utf8');
    const sha256 = crypto.createHash('sha256').update(content, 'utf8').digest('hex');
    const tables = [...content.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-zA-Z0-9_."]+)/gi)].map((m) => m[1]);
    const functions = [...content.matchAll(/CREATE(?:\s+OR\s+REPLACE)?\s+FUNCTION\s+([a-zA-Z0-9_."]+)/gi)].map((m) => m[1]);
    const policies = [...content.matchAll(/CREATE\s+POLICY\s+([^\s]+)/gi)].map((m) => m[1]);
    const hasRls = /ENABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(content);

    return {
      filename: file,
      version: file.split('_')[0],
      sha256,
      bytes: Buffer.byteLength(content, 'utf8'),
      tablesCreated: [...new Set(tables)],
      functionsDefined: [...new Set(functions)],
      rlsPoliciesCount: policies.length,
      enablesRls: hasRls,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    count: migrations.length,
    rollbackCount: rollbackFiles.length,
    rlsEnabledMigrations: migrations.filter((m) => m.enablesRls).length,
    totalTablesDeclared: migrations.reduce((sum, m) => sum + m.tablesCreated.length, 0),
    totalFunctionsDeclared: migrations.reduce((sum, m) => sum + m.functionsDefined.length, 0),
    migrations,
  };
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const files = walk(ROOT);
const byCategory = {};
let totalBytes = 0;
for (const f of files) {
  byCategory[f.category] = (byCategory[f.category] || 0) + 1;
  totalBytes += f.bytes;
}

const treeDigest = crypto
  .createHash('sha256')
  .update(files.map((f) => `${f.sha256}  ${f.path}`).join('\n'), 'utf8')
  .digest('hex');

const manifest = {
  schemaVersion: 'taxguard-recovery-4.1',
  generatedAt: new Date().toISOString(),
  repository: 'https://github.com/OphireumTechnology/taxguard',
  excludedDirectories: [...EXCLUDED_DIRS],
  excludedPatterns: EXCLUDED_FILE_PATTERNS.map((r) => r.source),
  totalFiles: files.length,
  totalBytes,
  manifestRootSha256: treeDigest,
  categoryCounts: byCategory,
  files,
};

const migrationInventory = buildMigrationInventory();

fs.writeFileSync(
  path.join(OUT_DIR, 'source-checkpoint-manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n',
  'utf8'
);

fs.writeFileSync(
  path.join(OUT_DIR, 'migration-inventory.json'),
  JSON.stringify(migrationInventory, null, 2) + '\n',
  'utf8'
);

console.log(
  JSON.stringify(
    {
      status: 'CHECKPOINT_CREATED',
      totalFiles: manifest.totalFiles,
      totalBytes: manifest.totalBytes,
      manifestRootSha256: manifest.manifestRootSha256,
      categoryCounts: manifest.categoryCounts,
      canonicalMigrationsCataloged: migrationInventory.count,
      rollbackScriptsCataloged: migrationInventory.rollbackCount,
    },
    null,
    2
  )
);
