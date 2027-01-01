# Cloud workforce A26 intent (2027-01-01 Manila)

Protocol `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` read; A26 design retrieved from review/ai-workforce-a10 (design absent from main and MD57 tree). Approved case totals, prior payments and deterministic calculator; proposal with assumptions, professional review. Baseline `063ad6fa74066d5475abdb843ee61b97802de462` (A25 on MD57 + A22–A24), main `2a63192bdf294de1d1508c0b366cffff1d3fdf93`. No cross-history merge. A20–A21 remain Claude's integration responsibility.

Refs compared against main (ahead/behind):
- `antigravity/independent-audit-integration-03` `97e18b2b1dedd443748023702796425612bf7fca` +464/-0
- `antigravity/master-development-57.0` `52790a16bb443aa2a181c771694e7ed724110778` +509/-0
- `antigravity/master-development-58.0` `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` +512/-0
- `antigravity/master-development-59.0-reconciled` `38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3` +571/-0
- `antigravity/master-development-59.0` `917fb86e82a952a131094610d57a66dc59456d6c` +513/-0
- `antigravity/master-development-60.0` `bbb6bf825dd52b26bd200e410525e7a2f206d4c2` +575/-0
- `antigravity/ui-ux-phase1` `e9b78b001c3fcf78a9264731ff2e38b3e079b802` +504/-0
- `antigravity/ui-ux-phase2` `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` +505/-0
- `antigravity/ui-ux-phase3` `42fe8917e36bb35d171bf15ca664e989969c0ac4` +508/-0
- `claude/master-development-56.0` `60116e8bc079256154337ef71666e659b4123101` +548/-0
- `claude/master-development-57.0` `57c47044f279711078a56f0c68fb2307247caf05` +570/-0
- `claude/mr50-integration` `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` +516/-0
- `review/a09-verified-collection-20261226` `d2d3f738e1827b9a5426fca932ad9b17dd0307de` +822/-0
- `review/a10-processing-claim-authority-20261231` `7b777d94c497b4219e8d2e355402c851bf6b3fd1` +826/-0
- `review/a20-entity-election-evidence-20270101` `2c3bea30ccebd05f51b583eaa35354ef5a5feca8` +865/-0
- `review/a21-individual-income-evidence-20270101` `d191fb7822c1e00d76dc44fec677c68de14090d2` +868/-0
- `review/a22-deduction-evidence-20270101` `c051a54f28c6972cd1c82f5d4e9c7087866915af` +573/-0
- `review/a23-credit-evidence-20270101` `14a0a78be47dc387cecd36d899453f4a008a7d42` +576/-0
- `review/a24-depreciation-evidence-20270101` `c190c14d4bbb042b2deae508c198cf098efe569a` +579/-0
- `review/a25-payroll-evidence-20270101` `063ad6fa74066d5475abdb843ee61b97802de462` +582/-0
- `review/ai-workforce-a10` `82d7b1b6abf7b323d672f80c22952188c8cad657` +57/-140
- `review/antigravity-sync-record-20261231` `dd521c93b0fdbff41950a6bfa4873c9ce84918bf` +9/-0
- `review/claude-sync-record-20261231` `46b500a8e3e07280c892cfc33af4b2c2561f3a73` +6/-0
- `review/unified-development-sync` `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` +1/-0
- `review/workforce-a26-20261214` `5c854bf188a9f415660515dfa863b88176e5ce75` +119/-0

Claude handoff unchanged, acknowledges A20/A21, MD57 both CI runs success. AG handoff unchanged, acknowledges A24; actual MD60 newer `bbb6bf825dd52b26bd200e410525e7a2f206d4c2` (B4): two commits since B2. Reviewed all 36 changed files: A22/A23/A25 evidence views, factEvidenceSupport, A09 provider journey test, separate product routes + migration proposals and inventories. A25 acknowledged by actual view implementation, not new coordination record or backend integration. PR #140 `6a58aa9e4fad45799c69d805283a840b5e7beb7a` only CaseAiWorkforcePanel and provider browser test; full application owns that race. Other active PRs inspected including #118 (first page of larger file lists); no A26-specific active conflict. Actual A26 handler and estimatedTax calculator identical in MD57, MD60 B4 and December A26 branch. Older A21 history has receipt reconciliation but different flags/algorithm, not merged; borrow receipt concept only. A10 exact original/claim/PR118 zero push/PR workflows. A25 exact zero runs. MD60 B2 53079428395 8/9 (provider browser failed); current B4 53087221402 and PR140 53085649241 in progress. No hosted acceptance inference.

Scope/handoff before edit: `src/ai/estimatedTax.ts` A26-only calculator/evidence projector and approval validator; `src/server/ai/workforce/batches/batch3TaxPreparation.ts` A26 handler/spec only; shared `src/server/ai/workforce/WorkforceDispatcher.ts` two A26 validEstimate call sites only (pass exact evidence pins instead of count, at issuance and decision); `src/tests/aiWorkforcePerAgentValidation.test.ts` A26 fixture only; new `src/tests/a26EstimatedTaxEvidence.test.ts`. Claude: narrow two-line A26 contract change, no other dispatcher logic, no interface/schema change. Antigravity: no UI edits, keep current installments fields and add explicit evidence fields in future view after synchronization. Preserve existing MD57 2025 provisional comparison calculation and oldest-first allocation; use integer exact arithmetic, no new tax policy, add fact-to-pin linkage and dated payment receipt reconciliation, reject mismatches/duplicate/cross-year/foreign refs; legacy selected-only or missing receipt remains provisional, no APPROVE_PROPOSAL until complete and revalidated. Approval solely comparison review, no filing/payment/penalty/approved tax rule. Focused red/green, selected regressions and previous A26 fixture compatibility. Intent expires upon next checkpoint; re-fetch heads before code commit. A39 reserved untouched; no restricted actions.
