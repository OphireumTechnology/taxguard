# Cloud workforce A16 — scoped intent

Run: 2027-01-01 Asia/Manila. Protocol acknowledged at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. Baseline `a8a3ca677dc547daddfb6d01e30519276c7a4b47` (A15), target `review/a16-bridge-approval-evidence-20270101`. Intent expires at this checkpoint.

Remote refs inspected and compared against main (ahead/behind where available):
- `main`: `2a63192bdf294de1d1508c0b366cffff1d3fdf93`
- `claude/mr50-integration`: `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` (+516/-0)
- `review/claude-sync-record-20261231`: `4fdf8ebf5fa3786191532aba11ed21b24384c195`
- `antigravity/ui-ux-phase1`: `e9b78b001c3fcf78a9264731ff2e38b3e079b802` (+504/-0)
- `antigravity/ui-ux-phase2`: `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` (+505/-0)
- `antigravity/ui-ux-phase3`: `42fe8917e36bb35d171bf15ca664e989969c0ac4` (+508/-0)
- `antigravity/independent-audit-integration-03`: `97e18b2b1dedd443748023702796425612bf7fca` (+464/-0)
- `antigravity/master-development-57.0`: `52790a16bb443aa2a181c771694e7ed724110778` (+509/-0)
- `antigravity/master-development-58.0`: `48da06c9ff6c3e2d361fca7933417823ae116e5a` (+510/-0)
- `review/antigravity-sync-record-20261231`: `60791868037ba0abf9ccaf72aa6fe47a28c93556`
- `review/a09-verified-collection-20261226`: `d2d3f738e1827b9a5426fca932ad9b17dd0307de` (+822/-0)
- `review/ai-workforce-a10`: `82d7b1b6abf7b323d672f80c22952188c8cad657` (+57/-140)
- `review/a15-equity-rollforward-20270101`: `a8a3ca677dc547daddfb6d01e30519276c7a4b47` (+850/-0)

Claude 56.0 still not remote; both published handoffs reviewed. Antigravity 58.0 run 53005625071 now 9/9 successful synthetic CI, not hosted A10 acceptance. A10 original and claim authority exact refs and active PR #118 head `c8d3de073e8532c50a395f88c6dbd6486d74d4cf` have no verified exact-head hosted acceptance. PRs #118, #130, #134–136 file lists checked. PR #134 has historical accounting batch/dispatcher overlap, but exact MR50 and MD58 A16 functions do not implement per-input evidence/approval blockers; A09 has the existing bridge comparison but no approval guard. No newer A16 review branch or local agent handoff claiming this slice found. No shared UI/API/DB redesign or non-workforce work; no incorporation of unpublished Claude timestamp repair.

Scope: `src/server/ai/workforce/batches/batch2Accounting.ts` (A16 only), `src/server/ai/workforce/WorkforceDispatcher.ts` (two A16-only hooks, preserve A14/A39 and other branches), `src/tests/a16BridgeEvidence.test.ts`, `src/tests/helpers/workforcePerAgentHarness.ts` (A16 valid evidence fixture). A16 proposals remain executable even with incomplete inputs, but independent human approval is prohibited when evidence omitted, only one depreciation comparison amount supplied, or reported taxable income differs; zero must be explicit and supported when supplied. Recompute eligibility from persisted bridge inputs and current authorized pins, fail closed on inconsistent/malformed legacy results, preserve reject/return-for-correction. Existing arithmetic and tax rates unchanged; no claim of CPA-approved tax mapping, no return update or filing. Verify direct and canonical dispatcher tests including evidence, maker-checker, retries, stale pins, malformed stored outputs; regression A12–A15. No main edits, PR changes, merges, manual reruns, deployments, secrets, migrations or local drive.
