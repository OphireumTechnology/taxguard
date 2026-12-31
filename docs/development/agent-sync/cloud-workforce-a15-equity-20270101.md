# Cloud workforce A15 — scoped intent

Run: 2027-01-01 Asia/Manila; protocol acknowledged at ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d.

Baseline: `7623d6190957df906dc75f5e1bccc13bfdc3bb2e` (A14 review checkpoint); target `review/a15-equity-rollforward-20270101`. Intent expires after this run/checkpoint.

Current remote refs inspected:
- `main`: `2a63192bdf294de1d1508c0b366cffff1d3fdf93`
- `claude/mr50-integration`: `c0c60522ce97e6132e0a973cc11eb3b2fceeca20`
- `review/claude-sync-record-20261231`: `4fdf8ebf5fa3786191532aba11ed21b24384c195`
- `antigravity/ui-ux-phase1`: `e9b78b001c3fcf78a9264731ff2e38b3e079b802`
- `antigravity/ui-ux-phase2`: `82911647dfa150cc3497f6b11539b9a3e1ff3a8a`
- `antigravity/ui-ux-phase3`: `42fe8917e36bb35d171bf15ca664e989969c0ac4`
- `antigravity/independent-audit-integration-03`: `97e18b2b1dedd443748023702796425612bf7fca`
- `antigravity/master-development-57.0`: `52790a16bb443aa2a181c771694e7ed724110778`
- `antigravity/master-development-58.0`: `48da06c9ff6c3e2d361fca7933417823ae116e5a`
- `review/antigravity-sync-record-20261231`: `60791868037ba0abf9ccaf72aa6fe47a28c93556`
- `review/a09-verified-collection-20261226`: `d2d3f738e1827b9a5426fca932ad9b17dd0307de`
- `review/ai-workforce-a10`: `82d7b1b6abf7b323d672f80c22952188c8cad657`

Claude 56.0 is still not remote; Antigravity 58.0 is remote and acknowledges A14. PRs #118, #130, #134–136 inspected; #134 shares the accounting batch file historically, but exact current A15 functions on MR50, Antigravity 58.0, main and A09 do not implement ending-equity rollforward. No A15 scoped review branch found. A10 exact original and claim-authority SHAs and #118 prior head have no push/PR workflow runs returned; hosted A10 acceptance remains unverified. #134 is draft, not modified. Antigravity 58.0 current CI run 53005625071 is in progress, not A10 evidence.

Scope: `src/server/ai/workforce/batches/batch2Accounting.ts` (A15 only), `src/tests/a15StatementComparisons.test.ts`. Build additive optional all-or-none owner-equity rollforward from supplied integer-cent statement totals; sign convention for nonnegative contributions/distributions, signed other adjustments and opening equity; compare reported equity to calculated ending equity with exact arithmetic; evidence-linked review finding when discrepant. Preserve existing income/cash comparisons, dispatch scope/decision guards and A39. Add existing cash inputs missing from A15 catalog metadata. No ledger posting, CPA tax rates, UI/DB/schema/routes or shared dispatcher changes; existing API generic advisory carries fields. Inputs are caller-supplied, not verified ledger projections. Tests: synthetic direct/dispatcher cases, malformed inputs, overflow, independent review, stale evidence, idempotent retry, no mutation; A12–A14 regression suites. No main edit, merge, deployment, manual rerun, secrets, migrations or local drive. PARTIAL SYNC / NO-GO.

## Result — implementation published

- Intent commit: `542c8d463a1c7496a3d49bd1364bda5381545960`.
- Implementation commit: `4799709576a86d896c051521c11fa8d83316caa0`.
- Tested source/test checkpoint: `c1f3b123282f47c57e8c037dc47a5264fc54cc49`. GitHub fetch verified both files byte-for-byte identical to the tested files. Compare from A14 baseline: 3 commits, 0 behind; only intent, accounting batch and A15 test file changed. Source SHA-256 `5d9691fc870763b6016e8d71d93347fd7cdbb30b8d22ca8f83b2a8ccd6d09b22`; test SHA-256 `97b5e50601bcbc288ed85bf4b5e50865e760d12767523f78085254e0aa6a9e17`.

A15 optional input group is all-or-none: `beginning_equity_cents`, `owner_contributions_cents`, `owner_distributions_cents`, `other_equity_adjustments_cents`. Owner flows are nonnegative magnitudes, other adjustments and opening balances may be signed. Expected ending equity = opening + calculated net income + contributions - distributions + signed adjustments. `structured_data.equity_rollforward` is null if omitted, otherwise includes inputs, net income, reported/expected ending equity and signed reported-minus-expected difference. Exact BigInt intermediates, safe integer outputs, high-severity `ENDING_EQUITY_MISMATCH` independent of other tie-outs. Existing totals-only calls and cash/income outputs preserved. A15 catalog lists preexisting cash fields as well. Generic canonical dispatcher routes result and existing independent reviewer decisions (ACKNOWLEDGE / RETURN_FOR_CORRECTION / ESCALATE); no authorization changes or posting. Inputs remain caller-supplied; no assertion that the numbers originate from an independently verified period snapshot.

### Evidence

- Local isolated cloud scratch (58 exact repo files, synthetic evidence and recording in-memory store): native Node 24.24.0 test runner with minimal Vitest test export shim and TypeScript transform/extension resolver; no Vitest runtime install, no full TS typecheck.
- Red baseline + new A15 tests: 5 passed / 4 failed as expected (missing comparison/validation/metadata). Green: `node --experimental-transform-types --disable-warning=ExperimentalWarning --import ./register.mjs --test src/tests/a15StatementComparisons.test.ts src/tests/a14JournalEvidence.test.ts src/tests/a13RowMatching.test.ts src/tests/a12BookkeepingIntegrity.test.ts`: 40 passed / 0 failed / 0 skipped (A15 9, A14 11, A13 12, A12 8). Exact math including large cancelling intermediates, missing/malformed/sign/overflow bounds, independent discrepancy, tenant assignment, scoped retrieval, idempotent retry and changed request, self-review denial, stale evidence, current-pin nonmutating decision.
- DB/RPC, real durable audit or retry worker, hosted browser/API, full suite/typecheck/build, production data, and regenerated traceability not run. Existing A15 evidence is optional; this slice does not make verified trial balance/statement snapshot acquisition mandatory. Antigravity can render this additive field once the branch is integrated; no UI edit here.
- Hosted: no push or PR workflow runs returned for tested SHA at inspection. A10 review original/claim and #118 exact heads still have no returned push/PR runs. Claude SQL timestamp repair remains local-only per handoff; don't reimplement or claim acceptance. Antigravity run 53005625071 at MD58: 8 jobs success, default browser in progress; synthetic only.

Next owner: Cloud workforce advances A16 accounting dependencies only where no unapproved CPA rule change is needed. Antigravity may consume the additive A15 result after authorized integration; Claude to publish verified safe integration checkpoint. A39 untouched. No main push, PR change, merge, manual rerun, deployment, secrets, production settings, migration or local-drive access. PARTIAL SYNC / staging, production, live IRS filing NO-GO.
