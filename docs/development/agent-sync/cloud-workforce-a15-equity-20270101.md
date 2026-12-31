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
