import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// The classification fixtures spawn several Git and Node processes per test.
vi.setConfig({ testTimeout: 20_000 });

// Production release contract (GitHub Pages). Guards the root causes found on 2026-11-22: a deploy workflow that only
// ran when its own file changed, built a pinned historical commit, wrote the retired artaxserv.com CNAME, and a
// development CI that never validated direct pushes to main.
const deploy = fs.readFileSync('.github/workflows/deploy-pages.yml', 'utf8');
const ci = fs.readFileSync('.github/workflows/taxguard-development-ci.yml', 'utf8');
const section = (text: string, start: string, end?: string) => { const i = text.indexOf(start); const j = end ? text.indexOf(end, i + 1) : -1; return text.slice(i, j < 0 ? undefined : j); };

describe('deploy-pages.yml', () => {
  it('runs exclusively by explicit manual dispatch, never on a push or completed CI event', () => {
    const triggers = section(deploy, 'on:', 'permissions:');
    expect(triggers).toMatch(/on:\s*\n\s*workflow_dispatch:\s*\n/);
    expect(triggers).toContain('commit:');
    expect(triggers).toContain('required: true');
    expect(triggers).not.toMatch(/workflow_run:|\bpush:|\bpaths:|\bschedule:|repository_dispatch:/);
  });
  it('requires manual main-branch dispatch with an exact approved commit', () => {
    const resolve = section(deploy, '  resolve:', '  build:');
    expect(resolve).toContain('if: github.event_name == \'workflow_dispatch\'');
    expect(resolve).toContain('refs/heads/main');
    expect(resolve).toContain('INPUT_SHA: ${{ inputs.commit }}');
    expect(resolve).toContain('SHA="$INPUT_SHA"');
    expect(resolve).toContain('git merge-base --is-ancestor "$SHA" origin/main');
    expect(resolve).toContain('event=push&status=success');
    expect(resolve).not.toContain('github.event.workflow_run');
    expect(resolve).not.toContain('PAGES_AUTO_DEPLOY');
  });
  it('builds the exact resolved commit: no pinned SHA, ancestry on main and a successful CI run are required', () => {
    expect(deploy.match(/\b[0-9a-f]{40}\b/g)).toBeNull();
    expect(deploy).toContain('ref: ${{ needs.resolve.outputs.sha }}');
    expect(deploy).toContain('test "$(git rev-parse HEAD)" = "$SHA"');
    expect(deploy).toContain('git merge-base --is-ancestor "$SHA" origin/main');
    expect(deploy).toContain('actions/workflows/taxguard-development-ci.yml/runs?head_sha=${SHA}&event=push&status=success');
    expect(deploy).toMatch(/\^\[0-9a-f\]\{40\}\$/);
  });
  it('validates before building and deploys only from a manual dispatch', () => {
    const build = section(deploy, '  build:', '  deploy:');
    for (const step of ['npm run typecheck', 'npm test -- --run', 'node scripts/verify-branding.mjs', 'npm run build', 'node scripts/stamp-release.mjs'])
      expect(build).toContain(step);
    const deployJob = section(deploy, '  deploy:', '  verify:');
    expect(deployJob).toContain('needs: [resolve, build]');
    expect(deployJob).toContain('name: github-pages');
    expect(deployJob).toContain('uses: actions/deploy-pages@v4');
    expect(deploy).not.toContain('PAGES_AUTO_DEPLOY');
    expect(deploy).not.toContain('needs.resolve.outputs.deploy');
    expect(deploy).not.toContain('workflow_run:');
    expect(deploy).toMatch(/concurrency:\s*\n\s*group: taxguard-production-pages\s*\n\s*cancel-in-progress: false/);
  });
  it('verifies the live site and requires separate owner approval for rollback', () => {
    const verify = section(deploy, '  verify:');
    expect(verify).toContain('needs: [resolve, deploy]');
    expect(verify).toContain('r.commit === process.env.SHA');
    expect(verify).toContain("page.includes('v=' + r.brandAssetVersion)");
    expect(verify).toContain("if: failure() && steps.live.outputs.verified == 'false'");
    expect(verify).toContain('Manual rollback candidate:');
    expect(verify).toContain('Owner approval and a separate workflow dispatch are required.');
    expect(verify).toContain('gh issue create');
    expect(verify).not.toContain('gh workflow run');
    expect(section(deploy, '  deploy:', '  verify:')).toContain('name: Record the current production release');
  });
  it('publishes destriataxservices.com and records the published commit', () => {
    expect(deploy).toContain('PAGES_DOMAIN: destriataxservices.com');
    expect(deploy).not.toContain('artaxserv.com');
    expect(deploy).toContain('test "$(cat dist/CNAME)" = "$PAGES_DOMAIN"');
    expect(deploy).toContain("v.commit !== process.env.SHA");
  });
  it('passes user input to shell steps through environment variables only (no expression injection in run scripts)', () => {
    // Collect the text of every run: step (inline or block scalar, until the indentation returns to the key's level).
    const lines = deploy.split('\n'); const scripts: string[] = [];
    lines.forEach((line, i) => {
      const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(line);
      if (!m) return;
      const indent = m[1].length; scripts.push(m[2]);
      for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].search(/\S/) > indent); j++) scripts.push(lines[j]);
    });
    expect(scripts.length).toBeGreaterThan(20);
    expect(scripts.filter(l => l.includes('${{ inputs.') || l.includes('${{ github.event.workflow_run.') || l.includes('${{ github.head_ref'))).toEqual([]);
  });
});

describe('taxguard-development-ci.yml', () => {
  it('validates every push and pull request targeting main without path filters', () => {
    const push = section(ci, '  push:', 'workflow_dispatch:');
    expect(push).toMatch(/branches:[\s\S]*- main\b/);
    expect(push).not.toContain('paths:');
    const pullRequest = section(ci, 'pull_request:', '  push:');
    expect(pullRequest).toMatch(/branches:[\s\S]*- main\b/);
    expect(pullRequest).not.toMatch(/\bpaths(?:-ignore)?:/);
    expect(ci).toContain('node scripts/verify-branding.mjs');
  });
  it('runs the integration guard against the update base with full history, on every agent branch', () => {
    expect(ci).toContain('fetch-depth: 0');
    expect(ci).toContain('node scripts/integration-guard.mjs --base "$GUARD_BASE" --head HEAD');
    expect(ci).toContain("github.event_name == 'pull_request' && github.event.pull_request.base.sha || github.event.before");
    const push = section(ci, '  push:', 'workflow_dispatch:');
    for (const b of ["'aistudio/**'", "'claude/**'", "'chatgpt/**'", "'recovery/qa-pr92-validation'", "'integration/**'", "'rc/**'"]) expect(push).toContain(b);
    // no agent or release-candidate branch can trigger a production deployment
    const deployTriggers = section(deploy, 'on:', 'permissions:');
    expect(deployTriggers).toContain('workflow_dispatch:');
    expect(deployTriggers).not.toMatch(/workflow_run:|\\bpush:|\\bschedule:/);
  });
});

describe('aistudio-reconcile.yml', () => {
  const rec = fs.readFileSync('.github/workflows/aistudio-reconcile.yml', 'utf8');
  it('reconciles only AI Studio branches, takes only AI Studio commits onto main, and never deploys', () => {
    expect(section(rec, 'on:', 'permissions:')).toMatch(/push:\s*\n\s*branches:\s*\n\s*- 'aistudio\/\*\*'/);
    expect(rec).toContain('git switch -c "$branch" origin/main');
    expect(rec).toContain('git cherry-pick -x "$c"');
    expect(rec).toContain('git cherry-pick --abort');
    expect(rec).toContain('node scripts/integration-guard.mjs --base origin/main --head HEAD');
    expect(rec).toContain('node scripts/classify-changes.mjs --base origin/main --head HEAD');
    expect(rec).toContain('gh pr create --base main --head "$BRANCH"');
    expect(rec).not.toMatch(/deploy-pages@|upload-pages-artifact|git push origin [^\n]*main\b|--force/);
    // only frontend-only candidates may be queued for automatic merge
    expect(rec).toMatch(/if \[\[ "\$DECISION" == "FRONTEND_ONLY" \]\]; then\s*\n[^\n]*\n\s*gh pr merge "\$BRANCH" --auto --merge/);
  });
});

describe('scripts/classify-changes.mjs', () => {
  const runClassify = (files: Record<string, string | null>) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-classify-'));
    const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    git('init', '-q'); git('config', 'user.email', 'c@example.invalid'); git('config', 'user.name', 'Synthetic'); git('config', 'commit.gpgsign', 'false');
    for (const f of ['src/components/A.tsx', 'src/server/b.ts', 'public/logo.png', 'package.json']) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x\n'); }
    git('add', '-A'); git('commit', '-q', '-m', 'base');
    for (const [f, text] of Object.entries(files)) {
      if (text === null) fs.rmSync(path.join(dir, f)); else { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
    }
    git('add', '-A'); git('commit', '-q', '-m', 'update');
    const out = path.join(dir, 'record.json');
    execFileSync(process.execPath, [path.resolve('scripts/classify-changes.mjs'), '--base', 'HEAD~1', '--head', 'HEAD', '--json', out], { cwd: dir, stdio: 'pipe' });
    return JSON.parse(fs.readFileSync(out, 'utf8'));
  };
  it('marks UI and branding changes FRONTEND_ONLY', () => {
    expect(runClassify({ 'src/components/A.tsx': 'y\n', 'public/logo.png': 'y\n', 'src/components/New.tsx': 'z\n' }).decision).toBe('FRONTEND_ONLY');
    // homepage images under src/assets (as in Google AI Studio 64b1012) are branding assets
    expect(runClassify({ 'src/assets/images/new.jpg': 'img\n', 'src/components/A.tsx': 'y\n' })).toMatchObject({ decision: 'FRONTEND_ONLY', byArea: { 'branding-and-assets': 1 } });
  });
  it('requires owner review for backend, dependency or deletion changes', () => {
    expect(runClassify({ 'src/server/b.ts': 'y\n' })).toMatchObject({ decision: 'REQUIRES_OWNER_REVIEW', byArea: { backend: 1 } });
    expect(runClassify({ 'package.json': '{}\n' }).decision).toBe('REQUIRES_OWNER_REVIEW');
    expect(runClassify({ 'src/components/A.tsx': null }).decision).toBe('REQUIRES_OWNER_REVIEW');
  });
});

describe('repository domain configuration', () => {
  it('the repository CNAME files name destriataxservices.com', () => {
    for (const f of ['CNAME', 'public/CNAME']) expect(fs.readFileSync(f, 'utf8').trim()).toBe('destriataxservices.com');
  });
});

describe('scripts/stamp-release.mjs', () => {
  const commit = 'a'.repeat(40);
  const run = (dist: string, sha = commit) => execFileSync(process.execPath, ['scripts/stamp-release.mjs', '--commit', sha, '--dist', dist], { encoding: 'utf8', stdio: 'pipe' });
  const fixture = () => {
    const token = /BRAND_ASSET_VERSION = '([^']+)'/.exec(fs.readFileSync('src/utils/assets.ts', 'utf8'))![1];
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-stamp-'));
    fs.mkdirSync(path.join(dist, 'assets'));
    fs.writeFileSync(path.join(dist, 'index.html'), ['favicon.png', 'favicon.ico', 'apple-touch-icon.png'].map(a => `<link href="/${a}?v=${token}">`).join('\n') + `\n<img src="/x.png?v=${token}-other">`);
    fs.writeFileSync(path.join(dist, 'assets', 'index-abc.js'), `const BRAND_ASSET_VERSION="${token}";`);
    return { dist, token };
  };
  it('stamps every asset version with the commit, writes CNAME and version.json', () => {
    const { dist, token } = fixture();
    expect(run(dist)).toContain('Stamped 4 asset version references (3 in index.html)');
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    expect(html.match(new RegExp(`\\?v=${token}-aaaaaaaaaaaa"`, 'g'))).toHaveLength(3);
    expect(html).toContain(`?v=${token}-other`); // a different version value is left alone
    expect(fs.readFileSync(path.join(dist, 'assets', 'index-abc.js'), 'utf8')).toContain(`"${token}-aaaaaaaaaaaa"`);
    expect(fs.readFileSync(path.join(dist, 'CNAME'), 'utf8')).toBe('destriataxservices.com\n');
    expect(JSON.parse(fs.readFileSync(path.join(dist, 'version.json'), 'utf8'))).toMatchObject({ commit, shortCommit: 'aaaaaaaaaaaa', customDomain: 'destriataxservices.com' });
  });
  it('fails on a malformed commit, a build without versioned icons, or a second stamping', () => {
    const { dist } = fixture();
    expect(() => run(dist, 'abc')).toThrow();
    run(dist);
    expect(() => run(dist, 'b'.repeat(40))).toThrow(); // already stamped: nothing left to stamp in index.html
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-stamp-'));
    fs.writeFileSync(path.join(empty, 'index.html'), '<html></html>');
    expect(() => run(empty)).toThrow();
  });
});
