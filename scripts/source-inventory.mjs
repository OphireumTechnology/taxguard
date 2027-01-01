// Read-only, comparable Git inventories. No checkout, network, or database access.
// Usage: node scripts/source-inventory.mjs BASE HEAD
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
}

function revision(cwd, ref) {
  return git(cwd, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
}

function inventory(cwd, sha) {
  const paths = new Map();
  // -r enumerates leaf entries, not tree/directory objects. -z avoids quoting paths.
  for (const line of git(cwd, 'ls-tree', '-r', '-z', '--full-tree', sha).split('\0')) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    if (tab < 0) throw new Error('Unexpected git ls-tree output');
    paths.set(line.slice(tab + 1), line.slice(0, tab));
  }
  return paths;
}

function categories(paths) {
  const counts = new Map();
  for (const p of paths) {
    const category = p.includes('/') ? p.split('/')[0] : '(root)';
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
}

function proposalVersions(paths) {
  const versions = new Map();
  for (const p of paths) {
    const match = /^docs\/proposed-migrations\/(\d{14})_[^/]+\.sql$/.exec(p);
    if (!match) continue;
    const files = versions.get(match[1]) ?? [];
    files.push(p);
    versions.set(match[1], files);
  }
  return versions;
}

export function sourceInventory(baseRef, headRef, cwd = process.cwd()) {
  const baseSha = revision(cwd, baseRef);
  const headSha = revision(cwd, headRef);
  const base = inventory(cwd, baseSha);
  const head = inventory(cwd, headSha);
  const added = [...head.keys()].filter(p => !base.has(p)).sort();
  const removed = [...base.keys()].filter(p => !head.has(p)).sort();
  const modified = [...base.keys()].filter(p => head.has(p) && base.get(p) !== head.get(p)).sort();
  const [behind, ahead] = git(cwd, 'rev-list', '--left-right', '--count', baseSha + '...' + headSha).trim().split(/\s+/).map(Number);
  const mergeBases = git(cwd, 'merge-base', '--all', baseSha, headSha).trim().split('\n');
  let overlappingChanges = null;
  if (mergeBases.length === 1) {
    const common = inventory(cwd, mergeBases[0]);
    overlappingChanges = [...new Set([...common.keys(), ...base.keys(), ...head.keys()])]
      .filter(p => base.get(p) !== head.get(p) && base.get(p) !== common.get(p) && head.get(p) !== common.get(p)).sort();
  }
  const baseVersions = proposalVersions(base.keys());
  const headVersions = proposalVersions(head.keys());
  const migrationVersionCollisions = [];
  for (const [version, basePaths] of baseVersions) {
    const headPaths = headVersions.get(version) ?? [];
    if (basePaths.some(p => !headPaths.includes(p)) && headPaths.some(p => !basePaths.includes(p))) {
      migrationVersionCollisions.push({ version, basePaths: basePaths.sort(), headPaths: headPaths.sort() });
    }
  }
  if (base.size + added.length - removed.length !== head.size) throw new Error('Inventory arithmetic mismatch');
  return {
    unit: 'tracked leaf paths (directories excluded; renames counted as add/delete)',
    base: { ref: baseRef, sha: baseSha, tracked: base.size, categories: categories(base.keys()) },
    head: { ref: headRef, sha: headSha, tracked: head.size, categories: categories(head.keys()) },
    netTrackedDifference: head.size - base.size, ahead, behind, mergeBases,
    delta: { added: added.length, removed: removed.length, modified: modified.length,
      addedByCategory: categories(added), removedByCategory: categories(removed), modifiedByCategory: categories(modified),
      addedPaths: added, removedPaths: removed, modifiedPaths: modified },
    overlappingChanges, // Different edits on both sides; not necessarily textual conflicts.
    migrationVersionCollisions,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node scripts/source-inventory.mjs BASE HEAD');
    console.log(JSON.stringify(sourceInventory(process.argv[2], process.argv[3]), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
