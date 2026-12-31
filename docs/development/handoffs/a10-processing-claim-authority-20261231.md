# Workforce handoff: A10 processing claim authority

- Contributor: cloud AI workforce implementation
- Run checkpoint: 2026-12-31 20:35 Asia/Manila
- Baseline: review/a09-verified-collection-20261226 @ d2d3f738e1827b9a5426fca932ad9b17dd0307de
- Coordination protocol: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d
- Scope: A10 only, processing claim receipt binding and authority recheck before private evidence reads. No shared API/schema/UI change. Expected files: src/server/ai/workforce/a10DuplicateWorkflow.ts, src/tests/a10ProcessingClaimAuthority.test.ts.
- Existing source review: Claude MR50 c0c60522ce97e6132e0a973cc11eb3b2fceeca20; Antigravity Phase 3 a34640d9c87d3195826cf20e312f038078c64be3; both have the same direct-claim receipt gap. No integration or merge. A10 design from review/ai-workforce-a10 @ 82d7b1b6abf7b323d672f80c22952188c8cad657 (not present on main).
- Expected tests: missing/foreign claim receipt, current vs revoked authority, kill switch and recovered claim; use isolated synthetic evidence only. Hosted acceptance not claimed. A39 unchanged.
- Status: implemented and locally regression-tested with synthetic adapters. Awaiting hosted validation and independent integration review. Advisory coordination, not a lock.

## Result

- Code commit: ae6367bdab83facbac90b8a2bf89b5cc734ce8ba
- Focused test commit / tested code head: 7ed3032858c3a8e460d9c8cf31b16cd12392227d
- Code file: src/server/ai/workforce/a10DuplicateWorkflow.ts (verified GitHub blob 109d4e306aa5c7a502a66d9841d51e86a22d8170)
- Test file: src/tests/a10ProcessingClaimAuthority.test.ts (verified blob 3562944041cd4556563b1ad1d3152afa04bb5e5b)
- Direct claim receipts now require the durable processing_claim to equal the newly generated claim ID; malformed or foreign receipts do not open evidence or write terminal status. Lost-response recovery requires a consistent owned processing state.
- Current actor, tenant, case/stage, assignment and kill switches are checked after every owned claim, before evidence access, and still before advisory completion. If authorization was revoked after a proven owned claim, record DENIED through the existing claim-bound status path. Completed replay additionally checks authority following the advisory lookup and before live-evidence read; it does not rewrite prior results.
- No database, API shape, deployment workflow, UI or schema change. Existing deterministic duplicate logic, evidence fingerprint/version binding and human review conditions preserved. A39 untouched.
- Local synthetic verification: Node 24.24.0, native test runner with temporary vitest `it` adapter (only runner registration; application logic unchanged). Downloaded exact source dependencies from GitHub into isolated cloud temporary storage; no local user drive or external production service accessed. Ran `node --experimental-transform-types --import ./register.mjs --test src/tests/a10ProcessingClaimAuthority.test.ts` against original implementation: 3 passed, 6 failed, including two evidence reads under invalid claims, assignment and kill-switch changes, recovered denial state, and replay access change.
- After patch: `node --experimental-transform-types --import ./register.mjs --test src/tests/a10ProcessingClaimAuthority.test.ts src/tests/a10RetryIdentifiers.test.ts`: 22 passed (9 new, 13 existing), 0 failed/skipped. Synthetic store/environment only; real duplicate computation and authority logic executed. Not full Vitest, PostgreSQL, browser, typecheck, staging or hosted acceptance.
- GitHub Actions lookup returned zero push and pull_request runs for the tested code head, A09 baseline, older A10 design head and PR #118 head c8d3de073e8532c50a395f88c6dbd6486d74d4cf. No workflow triggered manually; no hosted acceptance claimed.
- Coordination: verified current main 2a63192bdf294de1d1508c0b366cffff1d3fdf93, main/A09/A10-design/Claude/Antigravity heads unchanged immediately before code publication. Antigravity UI Phase 3 is now published at a34640d9c87d3195826cf20e312f038078c64be3; the newer Claude local checkpoint and mutual acknowledgement are not verified. Full-app task's latest available result published no source modifications. No overlapping new file edits found on those inspected streams; integration owner must reconcile divergent lines.
- Next owner: workforce and Claude integration reviewers. Review this narrow change against newer candidate code, preserve original branches, and obtain explicit authorization for any merge or deployment. For hosted A10 acceptance, require actual CI, synthetic staging case and durable store evidence, including valid claim, foreign/ambiguous claim, revocation, retries, human disposition and cross-tenant non-access. An ambiguous claim can remain PROCESSING; do not reclaim it without a proven owned claim or separately approved recovery. Full application and hosted verification remain pending, production NO-GO.
