// Read Git path metadata only. Never open database or WAL blobs.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function forbiddenRuntimePaths(files) {
  return files.filter(file => file.split('/').some(part =>
    /^\.taxguard-pgdata(?:[-_.].*)?$/i.test(part) || /^(?:pg_wal|pg_xlog)$/i.test(part)
      || /^(?:PG_VERSION|postmaster\.pid|postmaster\.opts)$/i.test(part)));
}
export function trackedRuntimePaths(root) {
  const files = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\0').filter(Boolean);
  return forbiddenRuntimePaths(files);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const forbidden = trackedRuntimePaths(process.cwd());
  if (forbidden.length) {
    console.error(`TRACKED_RUNTIME_DATABASE_DATA: ${forbidden.length} forbidden path(s). Remove from the index and perform authorized incident review; no blob was read.`);
    process.exitCode = 1;
  } else console.log('TRACKED_RUNTIME_DATABASE_DATA: PASS');
}
