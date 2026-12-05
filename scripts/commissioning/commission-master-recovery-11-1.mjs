#!/usr/bin/env node
/**
 * TaxGuard Master Recovery 11.1 / Master Development 13.0 — Fail-Closed Production Commissioning Runner
 *
 * Hardened against MR12-003, MR12-004, MR12-005, MR12-006, MR12-009, and MR12-010:
 *   - MR12-003: Strict URL parsing (direct db.<ref>.supabase.co or pooler user postgres.<ref>)
 *               plus live SQL destination verification before executing any SQL mutation.
 *   - MR12-004: Passes PostgreSQL credentials exclusively via PG* environment variables
 *               (zero credentials in psql argv) and redacts connection strings/passwords on errors.
 *   - MR12-005: Deterministic SHA-256 preservation fingerprinting over (tenant_id, client_id, owner_uid)
 *               and taxguard_members plus exact taxguard_client_id_sequence.current_sequence checks.
 *   - MR12-006: Bounded AbortSignal.timeout + bounded retry on HTTP probes and strict psql
 *               PGCONNECT_TIMEOUT, statement_timeout, lock_timeout, and subprocess timeout.
 *   - MR12-009: Non-zero exit codes whenever --execute does not achieve full DB + API + web readiness,
 *               using exact Section 26 release classifications.
 *   - MR12-010: Multi-route + deployed JS/CSS asset verification + security header inspection
 *               with explicit HTTP_AND_DEPLOYED_ASSET_VERIFIED reporting (never overclaiming headless E2E).
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const EXPECTED_PROJECT_REF = 'yialkjanoxqrlcsbykzc';
export const DEFAULT_API_BASE = 'https://api.destriataxservices.com';
export const DEFAULT_WEB_BASE = 'https://destriataxservices.com';
export const DEFAULT_HTTP_TIMEOUT_MS = 8000;
export const DEFAULT_HTTP_MAX_RETRIES = 2;
export const DEFAULT_PSQL_TIMEOUT_MS = 60000;

export const SQL_ARTIFACTS = [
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

export function parseArgs(argv) {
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

export function redactSensitiveText(input, secrets = []) {
  let out = String(input ?? '');
  out = out.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
  out = out.replace(/(password|passwd|secret|token|apikey|authorization)\s*[:=]\s*[^\s,;'"&]+/gi, '$1=[REDACTED]');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

/**
 * MR12-003: Strict URL parsing and Supabase project-ref validation.
 * Rejects substring spoofing in passwords, paths, query strings, or fragments.
 */
export function parseSupabaseDbUrl(dbUrl, expectedProjectRef = EXPECTED_PROJECT_REF, allowNonProdDb = false) {
  if (typeof dbUrl !== 'string' || !dbUrl.trim()) {
    return { valid: false, reason: 'EMPTY_DATABASE_URL' };
  }
  let parsed;
  try {
    parsed = new URL(dbUrl.trim());
  } catch {
    return { valid: false, reason: 'MALFORMED_DATABASE_URL' };
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return { valid: false, reason: 'UNSUPPORTED_DATABASE_PROTOCOL' };
  }

  const host = (parsed.hostname || '').toLowerCase();
  const port = parsed.port || '5432';
  const database = decodeURIComponent((parsed.pathname || '/postgres').replace(/^\/+/, '')) || 'postgres';
  const user = decodeURIComponent(parsed.username || '');
  const password = decodeURIComponent(parsed.password || '');
  const sslmode = parsed.searchParams.get('sslmode') || 'require';

  if (!host || !user) {
    return { valid: false, reason: 'MISSING_HOST_OR_USER' };
  }

  const expectedDirectHost = `db.${expectedProjectRef.toLowerCase()}.supabase.co`;
  const isDirectMatch = host === expectedDirectHost;
  const isPoolerHost = host.endsWith('.pooler.supabase.com');
  const poolerUserMatch = isPoolerHost && user.toLowerCase().endsWith(`.${expectedProjectRef.toLowerCase()}`);

  if (!allowNonProdDb && !isDirectMatch && !poolerUserMatch) {
    return {
      valid: false,
      reason: 'SUPABASE_PROJECT_REF_MISMATCH',
      host,
      connectionMode: 'REJECTED',
    };
  }

  return {
    valid: true,
    host,
    port,
    database,
    user,
    password,
    sslmode,
    connectionMode: isDirectMatch ? 'SUPABASE_DIRECT' : poolerUserMatch ? 'SUPABASE_POOLER' : 'NON_PROD_EXPLICIT',
  };
}

/**
 * MR12-004 & MR12-006: Build isolated PG* environment variables for psql.
 * Credentials are NEVER placed in argv.
 */
export function buildPsqlEnv(parsedDb, baseEnv = process.env) {
  const sanitized = { ...baseEnv };
  delete sanitized.SUPABASE_DB_URL;
  delete sanitized.DATABASE_URL;
  sanitized.PGHOST = parsedDb.host;
  sanitized.PGPORT = String(parsedDb.port || '5432');
  sanitized.PGDATABASE = parsedDb.database;
  sanitized.PGUSER = parsedDb.user;
  sanitized.PGPASSWORD = parsedDb.password;
  sanitized.PGSSLMODE = parsedDb.sslmode || 'require';
  sanitized.PGCONNECT_TIMEOUT = '10';
  sanitized.PGOPTIONS = '-c statement_timeout=30000 -c lock_timeout=10000';
  return sanitized;
}

function sha256File(filePath) {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function sha256Text(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function verifySqlArtifacts(repoRoot) {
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

function runPsqlQuery(parsedDb, sql) {
  const env = buildPsqlEnv(parsedDb);
  try {
    return execFileSync(
      'psql',
      ['-X', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
        timeout: DEFAULT_PSQL_TIMEOUT_MS,
      }
    ).trim();
  } catch (err) {
    const msg = redactSensitiveText(err?.stderr || err?.message || String(err), [parsedDb.password]);
    throw new Error(`psql query failed: ${msg}`);
  }
}

function runPsqlFile(parsedDb, absSqlFile) {
  const env = buildPsqlEnv(parsedDb);
  try {
    return execFileSync(
      'psql',
      ['-X', '-v', 'ON_ERROR_STOP=1', '-f', absSqlFile],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
        timeout: DEFAULT_PSQL_TIMEOUT_MS,
      }
    );
  } catch (err) {
    const msg = redactSensitiveText(err?.stderr || err?.message || String(err), [parsedDb.password]);
    throw new Error(`psql file execution failed: ${msg}`);
  }
}

function verifyLiveDatabaseDestination(parsedDb, allowNonProdDb) {
  const raw = runPsqlQuery(
    parsedDb,
    "SELECT current_database() || '|' || current_user || '|' || current_setting('server_version');"
  );
  const [dbName = '', dbUser = '', serverVersion = ''] = raw.split('|');
  const expectedDbOk = allowNonProdDb || dbName === 'postgres';
  const expectedUserOk =
    allowNonProdDb ||
    parsedDb.connectionMode === 'SUPABASE_DIRECT' ||
    dbUser.toLowerCase().endsWith(`.${EXPECTED_PROJECT_REF.toLowerCase()}`);

  return {
    verified: expectedDbOk && expectedUserOk && Boolean(serverVersion),
    databaseName: dbName,
    connectionMode: parsedDb.connectionMode,
    serverVersion,
  };
}

/**
 * MR12-005: Deterministic cryptographic preservation snapshot.
 * Captures SHA-256 digests of sorted (tenant_id, client_id, owner_uid) rows,
 * sorted member mappings, exact row counts, and taxguard_client_id_sequence.current_sequence.
 * Never outputs raw taxpayer PII.
 */
function readClientPreservationSnapshot(parsedDb) {
  const clientLinesRaw = runPsqlQuery(
    parsedDb,
    "SELECT CASE WHEN to_regclass('public.taxguard_clients') IS NULL THEN '__MISSING__' ELSE COALESCE((SELECT string_agg(tenant_id || '|' || client_id || '|' || owner_uid, E'\\n' ORDER BY tenant_id, client_id, owner_uid) FROM public.taxguard_clients), '') END;"
  );
  const memberLinesRaw = runPsqlQuery(
    parsedDb,
    "SELECT CASE WHEN to_regclass('public.taxguard_members') IS NULL THEN '__MISSING__' ELSE COALESCE((SELECT string_agg(tenant_id || '|' || uid || '|' || role || '|' || COALESCE(client_id, ''), E'\\n' ORDER BY tenant_id, uid, role) FROM public.taxguard_members), '') END;"
  );
  const seqRaw = runPsqlQuery(
    parsedDb,
    "SELECT CASE WHEN to_regclass('public.taxguard_client_id_sequence') IS NULL THEN -1 ELSE COALESCE((SELECT max(current_sequence) FROM public.taxguard_client_id_sequence), 0) END;"
  );

  const clientLines =
    clientLinesRaw === '__MISSING__' ? null : clientLinesRaw.split('\n').map((s) => s.trim()).filter(Boolean);
  const memberLines =
    memberLinesRaw === '__MISSING__' ? null : memberLinesRaw.split('\n').map((s) => s.trim()).filter(Boolean);

  return buildClientPreservationSnapshot({
    clientMappings: clientLines,
    memberMappings: memberLines,
    sequenceCurrentValue: Number.parseInt(seqRaw, 10),
  });
}

export function buildClientPreservationSnapshot({ clientMappings, memberMappings, sequenceCurrentValue }) {
  const sortedClients = Array.isArray(clientMappings) ? [...clientMappings].sort() : null;
  const sortedMembers = Array.isArray(memberMappings) ? [...memberMappings].sort() : null;
  return {
    clientRowCount: sortedClients ? sortedClients.length : -1,
    memberRowCount: sortedMembers ? sortedMembers.length : -1,
    sequenceCurrentValue: Number.isFinite(sequenceCurrentValue) ? sequenceCurrentValue : -1,
    clientsFingerprintSha256: sortedClients ? sha256Text(sortedClients.join('\n')) : null,
    membersFingerprintSha256: sortedMembers ? sha256Text(sortedMembers.join('\n')) : null,
    clientMappingHashes: sortedClients ? sortedClients.map((line) => sha256Text(line)) : [],
    memberMappingHashes: sortedMembers ? sortedMembers.map((line) => sha256Text(line)) : [],
  };
}

export function verifyClientPreservationSnapshots(pre, post) {
  const anomalies = [];
  if (!pre || !post) {
    return { ok: false, anomalies: ['SNAPSHOT_MISSING'] };
  }
  if (pre.clientRowCount < 0 || post.clientRowCount < 0) {
    anomalies.push('CLIENT_TABLE_UNAVAILABLE');
  }
  if (post.clientRowCount < pre.clientRowCount) {
    anomalies.push('CLIENT_ROW_COUNT_DECREASED');
  }
  if (post.memberRowCount < pre.memberRowCount) {
    anomalies.push('MEMBER_ROW_COUNT_DECREASED');
  }
  if (post.sequenceCurrentValue < pre.sequenceCurrentValue) {
    anomalies.push('CLIENT_ID_SEQUENCE_REGRESSED');
  }

  const postClientHashSet = new Set(post.clientMappingHashes || []);
  for (const h of pre.clientMappingHashes || []) {
    if (!postClientHashSet.has(h)) {
      anomalies.push('EXISTING_CLIENT_ID_MAPPING_MUTATED_OR_LOST');
      break;
    }
  }

  const postMemberHashSet = new Set(post.memberMappingHashes || []);
  for (const h of pre.memberMappingHashes || []) {
    if (!postMemberHashSet.has(h)) {
      anomalies.push('EXISTING_MEMBER_MAPPING_MUTATED_OR_LOST');
      break;
    }
  }

  if (
    pre.clientRowCount === post.clientRowCount &&
    pre.clientsFingerprintSha256 !== post.clientsFingerprintSha256
  ) {
    anomalies.push('CLIENT_FINGERPRINT_MISMATCH');
  }

  return {
    ok: anomalies.length === 0,
    anomalies,
  };
}

function summarizeSnapshotForReceipt(snapshot) {
  return {
    clientRowCount: snapshot.clientRowCount,
    memberRowCount: snapshot.memberRowCount,
    sequenceCurrentValue: snapshot.sequenceCurrentValue,
    clientsFingerprintSha256: snapshot.clientsFingerprintSha256,
    membersFingerprintSha256: snapshot.membersFingerprintSha256,
  };
}

/**
 * MR12-006: Bounded HTTP probe with AbortSignal.timeout and bounded retry on transient failures.
 */
export async function probeUrl(
  url,
  options = {},
  {
    timeoutMs = DEFAULT_HTTP_TIMEOUT_MS,
    maxRetries = DEFAULT_HTTP_MAX_RETRIES,
    fetchImpl = fetch,
  } = {}
) {
  let lastResult = { ok: false, status: 0, error: 'PROBE_NOT_EXECUTED', attempts: 0 };
  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    try {
      const signal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(timeoutMs)
          : undefined;
      const res = await fetchImpl(url, { redirect: 'follow', signal, ...options });
      const text = await res.text();
      const contentType = res.headers?.get?.('content-type') || '';
      const headers = {
        strictTransportSecurity: res.headers?.get?.('strict-transport-security') || null,
        xContentTypeOptions: res.headers?.get?.('x-content-type-options') || null,
        contentSecurityPolicy: res.headers?.get?.('content-security-policy') || null,
      };
      let jsonBody = null;
      if (contentType.includes('json')) {
        try {
          jsonBody = JSON.parse(text);
        } catch {
          jsonBody = null;
        }
      }
      lastResult = {
        ok: true,
        status: res.status,
        contentType,
        headers,
        jsonBody,
        textLength: text.length,
        text,
        attempts: attempt,
      };
      // Do not retry 2xx/3xx/4xx responses; retry only transient 502/503/504 gateway errors.
      if (res.status < 502 || res.status > 504 || attempt > maxRetries) {
        return lastResult;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastResult = {
        ok: false,
        status: 0,
        error: redactSensitiveText(msg),
        timedOut: err?.name === 'TimeoutError' || msg.toLowerCase().includes('timeout'),
        attempts: attempt,
      };
      if (attempt > maxRetries) {
        return lastResult;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 200));
  }
  return lastResult;
}

/**
 * MR12-010: Extract deployed JS/CSS asset paths from index.html for asset reachability checks.
 */
export function extractDeployedAssetPaths(html) {
  if (typeof html !== 'string' || !html) return [];
  const matches = new Set();
  const re = /(?:src|href)=["'](\/?assets\/[^"']+\.(?:js|css))["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const asset = m[1].startsWith('/') ? m[1] : `/${m[1]}`;
    matches.add(asset);
  }
  return Array.from(matches).slice(0, 6);
}

export async function runWebsiteVerification(webBase, fetchImpl = fetch) {
  const home = await probeUrl(`${webBase}/`, {}, { fetchImpl });
  const fallback404 = await probeUrl(`${webBase}/404.html`, {}, { fetchImpl, maxRetries: 1 });

  const assetPaths = extractDeployedAssetPaths(home.text || '');
  const assetChecks = [];
  let combinedBundleText = '';
  for (const assetPath of assetPaths) {
    const res = await probeUrl(`${webBase}${assetPath}`, {}, { fetchImpl, maxRetries: 1 });
    assetChecks.push({
      path: assetPath,
      status: res.status,
      ok: res.ok && res.status === 200 && (res.textLength || 0) > 0,
      bytes: res.textLength || 0,
    });
    if (res.ok && res.status === 200 && typeof res.text === 'string') {
      combinedBundleText += `\n${res.text}`;
    }
  }

  const corpus = `${home.text || ''}\n${combinedBundleText}`;
  const allAssetsReachable = assetChecks.length > 0 && assetChecks.every((a) => a.ok);

  return {
    verificationLevel: 'HTTP_AND_DEPLOYED_ASSET_VERIFIED',
    headlessBrowserVerified: false,
    status: home.status,
    spaFallbackStatus: fallback404.status,
    deployedAssetsChecked: assetChecks.length,
    allDeployedAssetsReachable: allAssetsReachable,
    assetChecks,
    hasDestriaBranding: corpus.includes('Destria Tax Services'),
    hasCanonicalPhone: corpus.includes('803') && corpus.includes('1257'),
    hasCanonicalEmail: corpus.includes('info@destriataxservices.com'),
    hasLegacyPhone678: corpus.includes('678-205-9486') || corpus.includes('6782059486'),
    securityHeaders: {
      hstsPresent: Boolean(home.headers?.strictTransportSecurity),
      xContentTypeOptionsPresent: Boolean(home.headers?.xContentTypeOptions),
    },
  };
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
      attempts: r.attempts || 1,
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
      inspectedCount:
        typeof reconcilePreview.jsonBody?.inspectedCount === 'number'
          ? reconcilePreview.jsonBody.inspectedCount
          : null,
    };
  } else {
    api.adminReadiness = { skipped: true, reason: 'TAXGUARD_ADMIN_TOKEN_NOT_SET' };
    api.adminReconcilePreview = { skipped: true, reason: 'TAXGUARD_ADMIN_TOKEN_NOT_SET' };
  }

  const web = await runWebsiteVerification(webBase);
  return { api, web };
}

/**
 * MR12-009: Deterministic classification and exit-code computation.
 * Never returns exitCode 0 during --execute unless DB repair, preservation, API readiness,
 * and deployed website/asset checks ALL pass.
 */
export function classifyCommissioningOutcome({
  mode,
  clientPreservationOk,
  apiReadyOk,
  webOk,
  adminReadinessPassed,
}) {
  if (mode === 'DRY_RUN') {
    return {
      classification: 'DATABASE_COMMISSIONING_INCOMPLETE',
      exitCode: 0,
    };
  }
  if (!clientPreservationOk) {
    return {
      classification: 'DATABASE_COMMISSIONING_INCOMPLETE',
      exitCode: 1,
    };
  }
  if (!apiReadyOk) {
    return {
      classification: 'DEPLOYMENT_SYNCHRONIZATION_PENDING',
      exitCode: 3,
    };
  }
  if (!webOk || adminReadinessPassed === false) {
    return {
      classification: 'PRODUCTION_ACCEPTANCE_INCOMPLETE',
      exitCode: 3,
    };
  }
  // Even after DB + API + Web pass, hosted E2E + provider-confirmed Resend email remain required
  // before any external system can declare PRODUCTION_FULLY_ACCEPTED.
  return {
    classification: 'PRODUCTION_ACCEPTANCE_INCOMPLETE',
    exitCode: 0,
  };
}

function emit(receipt, outPath) {
  const formatted = `${JSON.stringify(receipt, null, 2)}\n`;
  if (outPath) {
    fs.writeFileSync(outPath, formatted, 'utf8');
  }
  process.stdout.write(formatted);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = process.cwd();
  const apiBase = (process.env.TAXGUARD_API_BASE_URL || DEFAULT_API_BASE).replace(/\/+$/, '');
  const webBase = (process.env.TAXGUARD_WEB_BASE_URL || DEFAULT_WEB_BASE).replace(/\/+$/, '');
  const dbUrl = (process.env.SUPABASE_DB_URL || '').trim();
  const adminToken = (process.env.TAXGUARD_ADMIN_TOKEN || '').trim();

  const receipt = {
    release: 'TAXGUARD_MASTER_DEVELOPMENT_13_0',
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

  const parsedDb = parseSupabaseDbUrl(dbUrl, EXPECTED_PROJECT_REF, opts.allowNonProdDb);
  if (!parsedDb.valid) {
    receipt.databaseExecution = {
      status: 'REFUSED_PROJECT_REF_MISMATCH',
      reason: parsedDb.reason,
      error: `SUPABASE_DB_URL failed strict project verification for ${EXPECTED_PROJECT_REF}. Use --allow-non-prod-db for staging only.`,
    };
    emit(receipt, opts.outPath);
    process.exit(2);
  }

  const destinationCheck = verifyLiveDatabaseDestination(parsedDb, opts.allowNonProdDb);
  if (!destinationCheck.verified) {
    receipt.databaseExecution = {
      status: 'REFUSED_DESTINATION_VERIFICATION_FAILED',
      destinationCheck,
    };
    emit(receipt, opts.outPath);
    process.exit(2);
  }

  const preSnapshot = readClientPreservationSnapshot(parsedDb);
  const repairPath = path.resolve(repoRoot, SQL_ARTIFACTS[0].relPath);
  const verifyPath = path.resolve(repoRoot, SQL_ARTIFACTS[2].relPath);

  runPsqlFile(parsedDb, repairPath);
  runPsqlQuery(parsedDb, "NOTIFY pgrst, 'reload schema';");
  runPsqlFile(parsedDb, verifyPath);
  const postSnapshot = readClientPreservationSnapshot(parsedDb);

  const preservationCheck = verifyClientPreservationSnapshots(preSnapshot, postSnapshot);

  receipt.databaseExecution = {
    status: preservationCheck.ok ? 'REPAIR_AND_VERIFICATION_PASSED' : 'CLIENT_PRESERVATION_ANOMALY',
    destinationCheck,
    preSnapshot: summarizeSnapshotForReceipt(preSnapshot),
    postSnapshot: summarizeSnapshotForReceipt(postSnapshot),
    clientPreservationOk: preservationCheck.ok,
    preservationAnomalies: preservationCheck.anomalies,
  };

  if (!opts.skipLiveHttp) {
    receipt.liveHttpProbes = await runLiveHttpProbes(apiBase, webBase, adminToken);
  }

  const apiReadyOk =
    receipt.liveHttpProbes?.api?.apiHealthReady?.status === 200 &&
    receipt.liveHttpProbes?.api?.apiReady?.status === 200;
  const webOk =
    receipt.liveHttpProbes?.web?.status === 200 &&
    receipt.liveHttpProbes?.web?.allDeployedAssetsReachable === true &&
    receipt.liveHttpProbes?.web?.hasCanonicalPhone === true &&
    receipt.liveHttpProbes?.web?.hasLegacyPhone678 === false;
  const adminReadinessPassed = receipt.liveHttpProbes?.api?.adminReadiness?.skipped
    ? null
    : receipt.liveHttpProbes?.api?.adminReadiness?.status === 200;

  const outcome = classifyCommissioningOutcome({
    mode: 'EXECUTE',
    clientPreservationOk: preservationCheck.ok,
    apiReadyOk,
    webOk,
    adminReadinessPassed,
  });

  receipt.classification = outcome.classification;
  emit(receipt, opts.outPath);
  if (outcome.exitCode !== 0) {
    process.exit(outcome.exitCode);
  }
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  main().catch((err) => {
    const safeMsg = redactSensitiveText(err instanceof Error ? err.message : String(err));
    process.stderr.write(`Commissioning runner failed: ${safeMsg}\n`);
    process.exit(1);
  });
}
