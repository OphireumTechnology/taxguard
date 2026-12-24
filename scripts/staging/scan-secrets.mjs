import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Secret scan. High-confidence patterns only. Never prints matched values or file contents.
 *
 *   node scripts/staging/scan-secrets.mjs                    current files of the repository
 *   node scripts/staging/scan-secrets.mjs --staged           lines about to be committed (scripts/hooks/pre-commit)
 *   node scripts/staging/scan-secrets.mjs --range A..B       every line added by a commit of the range, also when a
 *                                                            later commit removed it again: it stays in the history
 *   node scripts/staging/scan-secrets.mjs --dir <folder>     files outside the repository, such as logs and build output
 */
const PATTERNS = {
  awsAccessKey: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  googleApiKey: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
  googleOAuth: /\b(?:GOCSPX-[A-Za-z0-9_-]{28}|ya29\.[A-Za-z0-9_-]{60,})/g,
  githubToken: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{80,255})\b/g,
  providerSecret: /\b(?:sk-(?:proj|svcacct|admin|ant)-[A-Za-z0-9_-]{40,}|sk-[A-Za-z0-9]{48}|[sr]k_(?:live|test)_[A-Za-z0-9]{24,}|whsec_[A-Za-z0-9+/]{32,}|sb_secret_[A-Za-z0-9_-]{30,}|sbp_[a-f0-9]{40}|re_[A-Za-z0-9]{8}_[A-Za-z0-9]{24}|SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}|xox[abprs]-[A-Za-z0-9-]{24,}|npm_[A-Za-z0-9]{36})(?![A-Za-z0-9])/g,
  privateKey: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----(?:\s|\\n)+[A-Za-z0-9+/=]{40,}/g,
  databasePassword: /\bpostgres(?:ql)?:\/\/[^\s:/@'"`$<{]+:(?![^\s@]*(?:password|secret|synthetic|example)[^\s@]*@|postgres@)[^\s@'"`$<{]{8,}@(?!127\.0\.0\.1|localhost|\[::1\]|[^/\s'"`]*\.(?:test|invalid|example)\b)[a-z0-9.-]+\.[a-z]{2,}/gi,
};

export function findSecrets(source) {
  const found = [];
  const line = index => source.slice(0, index).split('\n').length;
  for (const [pattern, regex] of Object.entries(PATTERNS)) for (const match of source.matchAll(regex)) found.push({ line: line(match.index), pattern });
  for (const match of source.matchAll(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{16,}\b/g)) {
    try {
      if (JSON.parse(Buffer.from(match[0].split('.')[1], 'base64url').toString('utf8')).role === 'service_role') found.push({ line: line(match.index), pattern: 'supabaseServiceRoleJwt' });
    } catch { /* not a decodable credential */ }
  }
  return found;
}

/** Added lines per commit and file from `git log -p` or `git diff`. The credential itself is never returned. */
export function findInPatch(patch) {
  const found = [];
  let commit = 'staged', file = '', added = [];
  const flush = () => { for (const { pattern } of findSecrets(added.join('\n'))) found.push({ commit, file, pattern }); added = []; };
  for (const text of patch.split('\n')) {
    if (text.startsWith('commit ')) { flush(); commit = text.slice(7, 19); }
    else if (text.startsWith('+++ ')) { flush(); file = text.replace(/^\+\+\+ (?:b\/)?/, ''); }
    else if (text.startsWith('+')) added.push(text.slice(1));
  }
  flush();
  return found;
}

const git = args => execFileSync('git', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 30 });

function scanFiles(root, files) {
  const findings = []; let scanned = 0, binarySkipped = 0;
  for (const file of files) {
    const absolute = fs.realpathSync(path.join(root, file));
    if (!absolute.startsWith(root + path.sep)) throw new Error('SECRET_SCAN_PATH_DENIED');
    if (!fs.statSync(absolute).isFile()) continue;
    const bytes = fs.readFileSync(absolute);
    if (bytes.subarray(0, 8192).includes(0)) { binarySkipped++; continue; }
    scanned++;
    for (const hit of findSecrets(bytes.toString('utf8'))) findings.push({ file, ...hit });
  }
  return { scanned, binarySkipped, findings };
}

function main([mode, value]) {
  if (mode === '--staged' || mode === '--range') {
    if (mode === '--range' && !/^[0-9A-Za-z][\w./~^-]*\.\.[0-9A-Za-z][\w./~^-]*$/.test(value || '')) throw new Error('SECRET_SCAN_RANGE_REQUIRED');
    const patch = mode === '--staged' ? git(['diff', '--cached', '--no-color', '--no-ext-diff', '-U0']) : git(['log', '-p', '--no-color', '--no-ext-diff', '-U0', '--format=commit %H', value]);
    return { findings: findInPatch(patch), scope: mode === '--staged' ? 'lines about to be committed' : `lines added in ${value}` };
  }
  if (mode === '--dir') {
    const root = fs.realpathSync(value);
    return { ...scanFiles(root, fs.readdirSync(root, { recursive: true }).map(String)), scope: 'files of the given folder' };
  }
  if (mode) throw new Error('SECRET_SCAN_MODE_UNKNOWN');
  const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  return { ...scanFiles(fs.realpathSync(process.cwd()), files), scope: 'tracked and nonignored untracked workspace files' };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'scan-secrets.mjs') {
  const { findings, ...rest } = main(process.argv.slice(2));
  console.log(JSON.stringify({ status: findings.length ? 'FAIL' : 'PASS', ...rest, findings, patterns: 'high confidence only' }));
  process.exitCode = findings.length ? 1 : 0;
}
