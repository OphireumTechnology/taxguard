# Cloud workforce: A11 snapshot authorization (2026-12-31)

Status: scoped intent; review only.

Baseline: 7b777d94c497b4219e8d2e355402c851bf6b3fd1 (A10 claim authority review, atop A09 d2d3f738e1827b9a5426fca932ad9b17dd0307de). Main: 2a63192bdf294de1d1508c0b366cffff1d3fdf93. Protocol: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d. Claude record: 4fdf8ebf5fa3786191532aba11ed21b24384c195; MR50: c0c60522ce97e6132e0a973cc11eb3b2fceeca20. Antigravity record: 67d214f8af690242a3f920b87fc688a9e5266a28; Phase 3: a34640d9c87d3195826cf20e312f038078c64be3.

Scope: only src/server/ai/workforce/a11EvidenceDraft.ts and A11 reader tests. Strengthen fresh tenant/actor/case/assignment and operation-specific stop checks at snapshot persistence and reconciliation boundaries. Preserve read-only preview, review-only evidence, bounded retries and no replay of ambiguous inserts. No API shape changes, no SQL/store changes, no design-system work. A39 reserved. Claude's unpublished timestamp fix is not copied. Coordination remains partial; unpublished commits and A10 hosted evidence not verified.

Expected verification: baseline regressions, fixed focused tests, existing reader regression; record environment and distinguish mocked adapter tests from hosted/database tests.

## Result

- Intent: e1e11e7c9a8bb1293f2cdbc81a51b04b00a3c284.
- Implementation: b6245e89f67b134a180278a4e367a4985f8b60c5.
- Test/implementation checkpoint: ff94cfe0d2584bf53a28c19a385c87606067fcf5 (parent baseline branch 7b777d94c497b4219e8d2e355402c851bf6b3fd1).
- Fresh actor, tenant, role, stage, case, engagement and preparer/reviewer context checked immediately before durable advisory insertion. A11 checks loadEvidence, saveAdvisory and getAdvisory stops and then assignment; readback and bounded retry check loadEvidence/getAdvisory stops and assignment and withhold receipts on revoked access. No replay of ambiguous insert; no approval, raw facts, external submission, or API contract changes. No transactional guarantee for revocation after the final check (would require authorized store work).
- Compared published source files; MR50 and Phase 3 have identical older A11 blob 7eb10c496baed33fc4e9b0540dc2e4b9433cc84e; baseline and A09 have blob 2b8830dc6999feaea70ec513f60b4ce48a1e4585. This slice only modifies the A11 reader and its test; do not independently implement the same boundary fix. Reconcile on an approved review-only candidate, not main, and do not duplicate Claude's timestamp repair.
- Isolated cloud execution: 54 exact baseline source/test files and runtime imports fetched from GitHub; Node v24.24.0 native node:test with temporary vitest it shim and TypeScript transform (not the installed Vitest suite, no typecheck). Unmodified implementation + new tests: 22 pass, 2 fail (write reached before identity denial; readback reached despite revoked assignment). Patched implementation + tests: 24 pass, 0 fail, including old 22 and two new multi-scenario regressions. Real dispatcher executes; authorization and persistence adapters are test doubles, not hosted DB or browser. Source and focused tests fetched from implementation checkpoint and compared byte-for-byte to tested text.
- GitHub Actions push and pull_request searches for implementation/test checkpoint, A10 claim-authority checkpoint and original A10 review HEAD returned no runs. A10 hosted acceptance is still unverified; Claude's newest branch claude/master-development-56.0 still not retrievable. Antigravity Phase 3 run 52962803940: 8 passed, 1 failed (default browser acceptance). Partial sync; no staging, production or live IRS filing clearance. A39 remains fail-closed. No main push, merge, manual rerun, deployment, migrations, secret/production changes or user local-drive access.
