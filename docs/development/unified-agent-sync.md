# TaxGuard unified agent coordination
Status: coordination enabled; source reconciliation NOT complete. Created 2026-12-31 (Asia/Manila).
This branch stores the coordination protocol, not a released or consolidated application. GitHub is the shared source of truth. No agent may treat a local report as a remote commit or a passing test as production acceptance.

## Verified GitHub snapshot (2026-12-31)

| Ref | GitHub HEAD | Purpose |
|---|---|---|
| main | 2a63192bdf294de1d1508c0b366cffff1d3fdf93 | Protected release baseline |
| claude/mr50-integration | c0c60522ce97e6132e0a973cc11eb3b2fceeca20 | Last verified Claude integration candidate (MR50 report/handover) |
| antigravity/ui-ux-phase1 | e9b78b001c3fcf78a9264731ff2e38b3e079b802 | Published UI Phase 1 |
| antigravity/ui-ux-phase2 | 82911647dfa150cc3497f6b11539b9a3e1ff3a8a | Published UI Phase 2; includes Phase 1 ancestry |
| antigravity/independent-audit-integration-03 | 97e18b2b1dedd443748023702796425612bf7fca | Independent audit candidate |
| review/a09-verified-collection-20261226 | d2d3f738e1827b9a5426fca932ad9b17dd0307de | A09 review stream |
| review/ai-workforce-a10 | 82d7b1b6abf7b323d672f80c22952188c8cad657 | A10 review stream |

GitHub comparison: Claude MR50 is 516 commits ahead of main, zero behind. Antigravity UI Phase 2 is 14 ahead of and 25 behind Claude MR50 (diverged; merge base a34d666934c22d93122cf15307a12530d75b06b1). Independent audit candidate is 2 ahead and 54 behind Claude MR50. Ancestry comparison alone does not establish equivalent patch content. Recheck heads and patch equivalence before any integration.

Claude's supplied local report identifies checkpoints 4384e163, 4eaad39e, 963e3986 and additional password repairs. GitHub could not resolve the supplied abbreviated SHAs; treat these as local-reported only until full SHAs and remote branches are published. Do not copy secrets or sensitive logs into GitHub. Secret exposure reported locally must be escalated; credential changes require owner authorization. No new test or hosted acceptance result is claimed by this protocol.

## Work allocation

- Claude: integrated backend/API, database adapter code, authentication, tenant-scoped authorization, security, durable workflows and integration acceptance. Preserve existing contracts; coordinate interface changes with Antigravity; do not independently redesign UI.
- Antigravity: UI/UX, design system, accessibility, responsive layouts, client integration and browser regression tests. Preserve working authorization and durable API contracts; report required backend changes to Claude before editing them.
- Cloud AI workforce task: A00–A60 functional business logic and agent dispatcher, authorization, approval, evidence, retry and targeted API/UI wiring, prioritizing dependency order and A10 hosted acceptance. Preserve A39 owner reservation.
- Cloud full application task: non-workforce product defects and uncovered application requirements. Do not duplicate local Claude/Antigravity patches or workforce edits. Use focused, non-overlapping slices where feasible.
- All contributors: maintain tenant isolation, human approval gates, independent review, existing branding and data handling. Shared contract, route, schema, lockfile or global UI changes require explicit handoff; do not invent ownership of ongoing work.

## Two-way sync protocol

1. Start each run by fetching GitHub refs, checking current branch and dirty working tree, and reading this file from the coordination branch. Never reset, stash, discard or overwrite anyone's uncommitted changes. Keep independent worktrees or clean clones. Check current main, active review branches and existing PRs; use exact SHAs, not dates or branch names alone.
2. Each contributor publishes only its own reviewed, validated code commits to an isolated review branch (no force pushes). Claude should publish the newer local integration checkpoint to a uniquely named Claude review branch only after checking the complete outgoing history for credentials, sensitive data and unintended changes. Antigravity should publish any newer local work on its own unique review branch. Existing UI phase branches are already published; do not re-upload or duplicate them. If local or GitHub access is unavailable, report the blocker and exact last verified SHA.
3. Before edits, post an intent/handoff in the relevant draft PR or a contributor-specific review branch document: contributor, run ID, baseline SHA, scope, exact files/contracts to touch, expected tests and expiry/next checkpoint. Inspect other contributor records and actual changed files. Keep records advisory: they are not an atomic lock. If concurrent changes overlap, coordinate or choose non-overlapping work; do not overwrite. Re-fetch remote heads immediately before publishing.
4. After each checkpoint, update the same record with branch, exact full commit IDs, changed files, contract changes, focused test commands/results (pass/fail/skipped), evidence location and next owner. Clearly separate mocked, local, CI and hosted evidence. Include blockers and unresolved conflicts. Use GitHub comparisons to detect duplicate changes and conflicts; keep separate source branches intact.
5. Nominate the current Claude integration line as the candidate code baseline after its newer local checkpoint becomes remotely verifiable. Reconcile Antigravity UI Phase 2 and independent audit changes plus A09/A10 and other relevant review work via a proposed integration plan: common ancestor, patch-equivalence checks, file-level conflict review, contract compatibility and explicit order. Do not duplicate patches already incorporated. The coordination branch does not contain this integrated code.
6. Once owner authorization to integrate is obtained, the integration owner can reconcile selected changes in a dedicated non-main candidate branch, run unit, API, tenant-isolation, browser/mobile, accessibility and full release regression tests, and present exact commit and hosted acceptance evidence for independent review. Do not infer success from reported counts or green CI alone. Preserve the original branch heads.
7. No push to main, merge (including PR merge), force push, deployment, manual workflow rerun, secret changes, production settings, migrations, or cloud access to a user's local drives without separate explicit owner approval. Do not open/change a PR that would trigger an unauthorized deployment. Production and staging stay NO-GO until owner-approved acceptance gates are satisfied.

## Read-only commands for each local agent at its own authorized checkout

```sh
git status --short
git remote -v
git fetch origin
git branch -vv
git log -1 --format='%H %s'
git show origin/review/unified-development-sync:docs/development/unified-agent-sync.md
git rev-list --left-right --count origin/claude/mr50-integration...origin/antigravity/ui-ux-phase2
```

Review the actual working tree before any write. If the local agent is not authorized to publish, stop and request approval. If a local branch contains secret material, do not publish it, including its parent history. No automatic destructive checkout synchronization.

## Completion gate

Two-way sync is verified only when both local agents acknowledge this exact protocol revision; their latest safe candidate commits are retrievable on GitHub; each can see the other's latest commits; file-level integration plan is reviewed; and, after separate approval, a single tested integration candidate incorporates the agreed changes without losing functionality. Until those conditions are met, report PARTIAL SYNC / NO-GO and the specific missing evidence.
