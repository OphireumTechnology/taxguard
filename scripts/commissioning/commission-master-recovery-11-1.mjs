#!/usr/bin/env node
/**
 * TaxGuard Master Recovery 11.1 — Fail-Closed Production Commissioning Runner
 *
 * Designed for authorized production operators with credentials for:
 *   - Supabase production project yialkjanoxqrlcsbykzc (SUPABASE_DB_URL)
 *   - Railway production backend (TAXGUARD_API_BASE_URL, default https://api.destriataxservices.com)
 *   - Optional AAL2 admin bearer token (TAXGUARD_ADMIN_TOKEN) for /api/readiness & reconciliation preview
 *
 * Safety invariants:
 *   - Safe-by-default: defaults to --dry-run (no database mutations).
 *   - Execution requires BOTH --execute AND --confirm-backup-verified.
 *   - Verifies exact SHA-256 digests of all Master Recovery 11 SQL artifacts before execution.
 *   - Uses execFileSync with argv arrays (no shell interpolation).
 *   - Never prints credentials, connection strings, tokens, or client PII.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const EXPECTED_PROJECT_REF = 'yialkjanoxqrlcsbykzc';
const DEFAULT_API_BASE = 'https://api.destriataxservices.com';
const DEFAULT_WEB_BASE = 'https://destriataxservices.com';

const SQL_ARTIFACTS = [
  {
    key: 'repair',
    relPath: 'docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql',
    sha256: 'f61fcf3ab7b091bbfc0a8bfb73a897d31f2ec1988476944447770c6652735c85',
  },
  {
    key: 'rollback',
    relPath: 'docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.rollback.sql',
    sha256: 'd5ff69a120cf40f4463c34ed5a27899884e5e656423128c3d70a8a5c642bacc1',
  },
  {
    key: 'verification',
    relPath: 'docs/recovery/sql/taxguard_master_recovery_11_production_verification.sql',
    sha256: 'acc42fe5a57782867b7fc65c5a9ebcb6bc3860b24628cd1b8ecae7fa21adba4b',
  },
];

function parseArgs(argv) {
  const flags = new Set();
  const values = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      values.out = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--')) {
      flags.add(arg);
    }
  }
  return {
    execute: flags.has('--execute'),
    dryRun: flags.has('--dry-run') || !flags.has('--execute'),
    confirmBackupVerified: flags.has('--confirm-backup-verified'),
    allowNonProdDb: flags.has('--allow-non-prod-db'),
    skipLiveHttp: flags.has('--skip-live-http'),
    outPath: values.out || null,
  };
}

function sha256File(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

function verifySqlArtifacts(repoRoot) {
  const results = [];
  let allValid = true;
  for (const item of SQL_ARTIFACTS) {
    const absPath = path.resolve(repoRoot, item.relPath);
    if (!fs.existsSync(absPath)) {
      allValid = false;
      results.push({ key: item.key, path: item.relPath, ok: false, reason: 'MISSING_FILE' });
      continue;
    }
    const actual = sha256File(absPath);
    const ok = actual === item.sha256;
    if (!ok) allValid = false;
    results.push({
      key: item.key,
      path: item.relPath,
      ok,
      sha256: actual,
      expectedSha256: item.sha256,
    });
  }
  return { allValid, results };
}

function runPsqlQuery(dbUrl, sql) {
  return execFileSync(
    'psql',
    ['-X', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql, dbUrl],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();
}

function runPsqlFile(dbUrl, absSqlFile) {
  return execFileSync(
    'psql',
    ['-X', '-v', 'ON_ERROR_STOP=1', '-f', absSqlFile, dbUrl],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

async function probeUrl(url, options = {}) {
  try {
    const res = await fetch(url, { redirect: 'follow', ...options });
    const text = await res.text();
    const contentType = res.headers.get('content-type') || '';
    let jsonBody = null;
    if (contentType.includes('json')) {
      try {
        jsonBody = JSON.parse(text);
      } catch {
        jsonBody = null;
      }
    }
    return { ok: true, status: res.status, contentType, jsonBody, textLength: text.length, text };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

async function runLiveHttpProbes(apiBase, webBase, adminToken) {
  const endpoints = [
    { name: 'apiHealth', url: `${apiBase}/api/health` },
    { name: 'apiHealthLive', url: `${apiBase}/api/health/live` },
    { name: 'apiHealthReady', url: `${apiBase}/api/health/ready` },
    { name: 'apiReady', url: `${apiBase}/api/ready` },
    { name: 'apiVersion', url: `${apiBase}/api/version` },
  ];

  const api = {};
  for (const ep of endpoints) {
    const r = await probeUrl(ep.url);
    api[ep.name] = {
      status: r.status,
      code: r.jsonBody?.code || null,
      state: r.jsonBody?.status || r.jsonBody?.version || null,
      error: r.ok ? null : r.error,
    };
  }

  if (adminToken) {
    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };
    const readiness = await probeUrl(`${apiBase}/api/readiness`, { headers });
    api.adminReadiness = {
      status: readiness.status,
      overall: readiness.jsonBody?.status || null,
      schema: readiness.jsonBody?.dependencies?.schema || null,
      database: readiness.jsonBody?.dependencies?.database || null,
      authentication: readiness.jsonBody?.dependencies?.authentication || null,
    };
    const reconcilePreview = await probeUrl(`${apiBase}/api/auth/admin/reconcile-accounts/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    api.adminReconcilePreview = {
      status: reconcilePreview.status,
      code: reconcilePreview.jsonBody?.code || null,
      candidateCount:
        typeof reconcilePreview.jsonBody?.summary?.totalCandidates === 'number'
          ? reconcilePreview.jsonBody.summary.totalCandidates
          : null,
    };
  } else {
    api.adminReadiness = { skipped: true, reason: 'TAXGUARD_ADMIN_TOKEN_NOT_SET' };
    api.adminReconcilePreview = { skipped: true, reason: 'TAXGUARD_ADMIN_TOKEN_NOT_SET' };
  }

  const webHome = await probeUrl(`${webBase}/`);
  const web = {
    status: webHome.status,
    hasDestriaBranding: Boolean(webHome.text && webHome.text.includes('Destria Tax Services')),
    hasCanonicalPhone: Boolean(webHome.text && webHome.text.includes('803') && webHome.text.includes('1257')),
    hasCanonicalEmail: Boolean(webHome.text && webHome.text.includes('info@destriataxservices.com')),
    hasLegacyPhone678: Boolean(
      webHome.text && (webHome.text.includes('678-205-9486') || webHome.text.includes('6782059486'))
    ),
  };

  return { api, web };
}

function readClientPreservationSnapshot(dbUrl) {
  const clientCountRaw = runPsqlQuery(
    dbUrl,
    "SELECT CASE WHEN to_regclass('public.taxguard_clients') IS NULL THEN -1 ELSE (SELECT count(*) FROM public.taxguard_clients) END;"
  );
  const counterRaw = runPsqlQuery(
    dbUrl,
    "SELECT CASE WHEN to_regclass('public.taxguard_client_id_counter') IS NULL THEN -1 ELSE COALESCE((SELECT max(last_seq) FROM public.taxguard_client_id_counter), 0) END;"
  );
  return {
    clientRowCount: Number.parseInt(clientCountRaw, 10),
    maxClientIdSeq: Number.parseInt(counterRaw, 10),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = process.cwd();
  const apiBase = (process.env.TAXGUARD_API_BASE_URL || DEFAULT_API_BASE).replace(/\/+$/, '');
  const webBase = (process.env.TAXGUARD_WEB_BASE_URL || DEFAULT_WEB_BASE).replace(/\/+$/, '');
  const dbUrl = (process.env.SUPABASE_DB_URL || '').trim();
  const adminToken = (process.env.TAXGUARD_ADMIN_TOKEN || '').trim();

  const receipt = {
    release: 'TAXGUARD_MASTER_RECOVERY_11_1',
    mode: opts.dryRun ? 'DRY_RUN' : 'EXECUTE',
    timestamp: new Date().toISOString(),
    expectedSupabaseProjectRef: EXPECTED_PROJECT_REF,
    sqlArtifacts: null,
    credentialsPresent: {
      supabaseDbUrl: Boolean(dbUrl),
      adminToken: Boolean(adminToken),
    },
    databaseExecution: null,
    liveHttpProbes: null,
    classification: 'DATABASE_COMMISSIONING_INCOMPLETE',
  };

  const artifacts = verifySqlArtifacts(repoRoot);
  receipt.sqlArtifacts = artifacts;
  if (!artifacts.allValid) {
    receipt.error = 'SQL_ARTIFACT_INTEGRITY_FAILED';
    emit(receipt, opts.outPath);
    process.exit(1);
  }

  if (!opts.skipLiveHttp) {
    receipt.liveHttpProbes = await runLiveHttpProbes(apiBase, webBase, adminToken);
  }

  if (opts.dryRun) {
    receipt.databaseExecution = {
      status: 'SKIPPED_DRY_RUN',
      nextStep:
        'Provide SUPABASE_DB_URL and re-run with --execute --confirm-backup-verified after confirming a recoverable Supabase backup.',
    };
    emit(receipt, opts.outPath);
    return;
  }

  if (!opts.confirmBackupVerified) {
    receipt.databaseExecution = {
      status: 'REFUSED_BACKUP_NOT_CONFIRMED',
      error: 'Pass --confirm-backup-verified only after confirming a recoverable database backup.',
    };
    emit(receipt, opts.outPath);
    process.exit(2);
  }

  if (!dbUrl) {
    receipt.databaseExecution = {
      status: 'BLOCKED_MISSING_SUPABASE_DB_URL',
      error: 'SUPABASE_DB_URL environment variable is required for --execute.',
    };
    emit(receipt, opts.outPath);
    process.exit(2);
  }

  if (!opts.allowNonProdDb && !dbUrl.includes(EXPECTED_PROJECT_REF)) {
    receipt.databaseExecution = {
      status: 'REFUSED_PROJECT_REF_MISMATCH',
      error: `SUPABASE_DB_URL does not reference expected project ${EXPECTED_PROJECT_REF}. Use --allow-non-prod-db for staging only.`,
    };
    emit(receipt, opts.outPath);
    process.exit(2);
  }

  const preSnapshot = readClientPreservationSnapshot(dbUrl);
  const repairPath = path.resolve(repoRoot, SQL_ARTIFACTS[0].relPath);
  const verifyPath = path.resolve(repoRoot, SQL_ARTIFACTS[2].relPath);

  runPsqlFile(dbUrl, repairPath);
  runPsqlQuery(dbUrl, "NOTIFY pgrst, 'reload schema';");
  runPsqlFile(dbUrl, verifyPath);
  const postSnapshot = readClientPreservationSnapshot(dbUrl);

  const clientPreservationOk =
    postSnapshot.clientRowCount >= preSnapshot.clientRowCount &&
    postSnapshot.maxClientIdSeq >= preSnapshot.maxClientIdSeq;

  receipt.databaseExecution = {
    status: clientPreservationOk ? 'REPAIR_AND_VERIFICATION_PASSED' : 'CLIENT_PRESERVATION_ANOMALY',
    preSnapshot,
    postSnapshot,
    clientPreservationOk,
  };

  if (!opts.skipLiveHttp) {
    receipt.liveHttpProbes = await runLiveHttpProbes(apiBase, webBase, adminToken);
  }

  const apiReadyOk =
    receipt.liveHttpProbes?.api?.apiHealthReady?.status === 200 &&
    receipt.liveHttpProbes?.api?.apiReady?.status === 200;
  const webOk =
    receipt.liveHttpProbes?.web?.status === 200 &&
    receipt.liveHttpProbes?.web?.hasCanonicalPhone === true &&
    receipt.liveHttpProbes?.web?.hasLegacyPhone678 === false;

  if (clientPreservationOk && apiReadyOk && webOk) {
    receipt.classification = 'PRODUCTION_READY_PENDING_LIVE_SYNTHETIC_E2E_AND_RESEND_CONFIRMATION';
  } else if (clientPreservationOk && !apiReadyOk) {
    receipt.classification = 'BACKEND_DEPLOY_PENDING';
  } else {
    receipt.classification = 'DATABASE_COMMISSIONING_INCOMPLETE';
  }

  emit(receipt, opts.outPath);
  if (!clientPreservationOk) process.exit(1);
}

function emit(receipt, outPath) {
  const formatted = `${JSON.stringify(receipt, null, 2)}\n`;
  if (outPath) {
    fs.writeFileSync(outPath, formatted, 'utf8');
  }
  process.stdout.write(formatted);
}

main().catch((err) => {
  process.stderr.write(`Commissioning runner failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
