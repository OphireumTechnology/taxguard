# Cloud workforce A28 — scoped intent (2027-01-01)

Protocol ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d; main 2a63192bdf294de1d1508c0b366cffff1d3fdf93; baseline Claude MD60 367652db7781abbdc45f2b6478112f244bff4054 (draft #141). Read Claude record 9758f9de825f88d16f31af2511e203b841606865, Antigravity record dd521c93b0fdbff41950a6bfa4873c9ce84918bf and cloud A27 handoff 802001ab3a00b2452e9ec89eeac5339ae4f4ada5. A28 handler is byte-identical across MD60, Antigravity MD60 and A27 branch; current active PR #140 touches the shared panel, not A28 logic. A26/A27 remain separate for integration owner.

Scope: only A28 reported tax calculation tie-out, primary and compared-output evidence, per-component provenance, year/context binding and durable findings. Files: src/server/ai/workforce/batches/batch3TaxPreparation.ts (A28 handler/spec only), src/ai/agentInputFields.ts (A28 field only), src/ai/calculationEvidence.ts (new pure helper), src/tests/a28CalculationVerification.test.ts (legacy expectations clarify arithmetic-only), src/tests/a28CalculationEvidence.test.ts (new focused execution/retry/decision tests). Existing dispatcher enforces tenant/staff assignment, approved document status/pins, idempotency, audit and independent reviewer actions. No new approval permission; ACK is not acceptance of calculation or return. Existing tax-engine store verifyReturn and routes independently rerun actual approved rule sets; no edits to these or shared UI, no duplicate engine. No tax-rule additions. A39 reserved. No main push, merge, manual CI, deployment, migrations, settings, secrets, or local drive use. Focused synthetic Node test adapter and regression subset; CI read-only. Checkpoint at end of current run.

Refs compared to current main (ahead/behind):
- main: 2a63192bdf294de1d1508c0b366cffff1d3fdf93 0/0
- review/unified-development-sync: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d 1/0
- review/ai-workforce-a10: 82d7b1b6abf7b323d672f80c22952188c8cad657 57/140
- review/a09-verified-collection-20261226: d2d3f738e1827b9a5426fca932ad9b17dd0307de 822/0
- claude/mr50-integration: c0c60522ce97e6132e0a973cc11eb3b2fceeca20 516/0
- antigravity/ui-ux-phase1: e9b78b001c3fcf78a9264731ff2e38b3e079b802 504/0
- antigravity/ui-ux-phase2: 82911647dfa150cc3497f6b11539b9a3e1ff3a8a 505/0
- antigravity/independent-audit-integration-03: 97e18b2b1dedd443748023702796425612bf7fca 464/0
- review/claude-sync-record-20261231: 9758f9de825f88d16f31af2511e203b841606865 7/0
- review/antigravity-sync-record-20261231: dd521c93b0fdbff41950a6bfa4873c9ce84918bf 9/0
- claude/master-development-60.0: 367652db7781abbdc45f2b6478112f244bff4054 586/0
- antigravity/master-development-60.0: bbb6bf825dd52b26bd200e410525e7a2f206d4c2 575/0
- review/a27-planning-evidence-20270101: 802001ab3a00b2452e9ec89eeac5339ae4f4ada5 589/0
- review/a26-estimated-tax-evidence-20270101: 4e04731870add284ec3fbce6aee937c235954f33 585/0
- claude/master-development-56.0: 60116e8bc079256154337ef71666e659b4123101 548/0
- claude/master-development-57.0: 57c47044f279711078a56f0c68fb2307247caf05 570/0
- antigravity/master-development-4.1: 6b869a64a3ee58cce5c1ba1ec30cc20046228dc8 495/0
- antigravity/master-development-57.0: 52790a16bb443aa2a181c771694e7ed724110778 509/0
- antigravity/master-development-58.0: 8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534 512/0
- antigravity/master-development-59.0-reconciled: 38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3 571/0
- antigravity/master-development-59.0: 917fb86e82a952a131094610d57a66dc59456d6c 513/0
- review/a20-entity-election-evidence-20270101: 2c3bea30ccebd05f51b583eaa35354ef5a5feca8 865/0
- review/a21-individual-income-evidence-20270101: d191fb7822c1e00d76dc44fec677c68de14090d2 868/0
- review/a22-deduction-evidence-20270101: c051a54f28c6972cd1c82f5d4e9c7087866915af 573/0
- review/a23-credit-evidence-20270101: 14a0a78be47dc387cecd36d899453f4a008a7d42 576/0
- review/a24-depreciation-evidence-20270101: c190c14d4bbb042b2deae508c198cf098efe569a 579/0
- review/a25-payroll-evidence-20270101: 063ad6fa74066d5475abdb843ee61b97802de462 582/0
- antigravity/ui-ux-phase3: 42fe8917e36bb35d171bf15ca664e989969c0ac4 508/0
- chatgpt/fix-provider-a09-advisory-race-20270101: 6a58aa9e4fad45799c69d805283a840b5e7beb7a 575/0
- review/a10-processing-claim-authority-20261231: 7b777d94c497b4219e8d2e355402c851bf6b3fd1 826/0
- review/a10-requeue-verification-20261212: c8d3de073e8532c50a395f88c6dbd6486d74d4cf 194/21

## Result — 2027-01-01

Exact code commit: 5b3a0ba0573398e5f1843779bfd932e9f6d7d3e8; intent parent 1c415fd3ec87d89b9514fddfd449cf0842fc229e; baseline 367652db7781abbdc45f2b6478112f244bff4054. 5 code/test files, +449/-105. All published blobs read back byte-for-byte; no other changed files. Branch `review/a28-calculation-evidence-20270101`. CI-only review ref `chatgpt/workforce-a28-review-20270101` points to the **same** code commit. Before creating the latter verified every workflow in MD60: development CI on chatgpt/** is synthetic execution with disposable loopback test DB; AI Studio reconciliation only aistudio/**, offline readiness and production Pages manual-only (main-only production). Normal new-branch push CI 53102197381 in_progress; no manually invoked or rerun workflow; no PR change.

### A28 executable behavior and contract
- Reconciles reported total tax, payments/credits, expected balance due and refund; each tax/payment component sum and each linked component amount are checked separately in safe whole cents. Preserves legacy arithmetic fields and existing comparison input; arithmetic-only results now explicitly REVIEW_REQUIRED rather than an evidence-complete advisory.
- Added optional `calculation_evidence`: `tax_year`, `snapshot_ref`, `primary_output` (source_id, calculation_ref, snapshot_source_id, snapshot_ref, tax_year, engine_version, rule_set_id, computed_total_tax_cents, total_payments_and_credits_cents, balance_due_cents, refund_cents), `tax_component_evidence` and `payment_component_evidence` arrays of {component_index, component_id, amount_cents, source_id}. The existing `comparison_output` may now include calculation_ref, snapshot_ref and tax_year; they are necessary for a complete linked comparison. Unique component IDs case-insensitively and index within each supplied component array; explicit 0 is valid but missing zero evidence is not. No fuzzy matching, invented zeros, or tax rule constants.
- Snapshot and both calculator reports must be distinct selected evidence documents (reject identical source, record or byte hash). Each output must refer to the same snapshot reference, year, engine and rule set and use distinct run references. Reject malformed/unselected/foreign or quarantined evidence; flag exact component and both output variances (including equal tax/payment shifts hiding behind the same refund).
- Durable advisory records reported component arrays, normalized references, only linked document pins (record/version/hash), granular mismatches and gaps. Status REPORTED_EVIDENCE_MATCH only when every link and numeric check matches; ARITHMETIC_ONLY/INCOMPLETE/MISMATCH otherwise. No authoritative tax approval, actual replay, return use or filing: engine_replayed, snapshot_approval_verified, rule_set_approved, filing_authorized all false; return_use BLOCKED. Caller metadata is not extraction or proof of the approved engine/snapshot. Existing TaxEngineStore.verifyReturn reruns approved rule sets separately; do not duplicate or edit it.
- A28 existing dispatcher/API/agentInputFields integration exposes input in staff form and summary visible to reviewer. Existing reviewer-only ACKNOWLEDGE/RETURN_FOR_CORRECTION/ESCALATE, assignment, tenant, maker-checker, stale evidence, atomic audit, failed-job and replay guards remain; no APPROVE_PROPOSAL. No shared panel changes owing to PR #140 and Antigravity ownership; dedicated A28 comparison UI and actual approved-engine evidence handoff still pending. Design stages 09–10 differ from existing A28 stages 10–12; preserved existing stage contract pending integration decision. No new rule approval.
- A26 and A27 are independent work on shared batch3/field list; integrate only by reviewed, reconciled patch. Do not overwrite them or Claude/Antigravity changes.

### Evidence
- Isolated cloud scratch: 123 immutable MD60 dependency/source/test files, Node 24.24.0 transform-types with extensionless import loader and node:test adapter for Vitest test/it + node:assert. Baseline red: 12 new tests, 2 pass/10 expected fail. Green: 18/18 focused (12 new + 6 updated existing). 201/201 regression across 20 files; A10 authorized selection/decision stage/processing claim, A11–A14/A16/A18–A25 and A27–A29 at MD60 (not latest independent A27). No skipped tests in selected subset. Local diff whitespace check emitted no findings. Synthetic identity/store, no actual DB write. Native TypeScript/Vitest full build, A28-specific browser and hosted database acceptance not yet verified at this exact revision; automated synthetic CI running. No generated traceability edit (none of five changed paths are in MD60 traceability evidence_versions).
- **New complete hosted MD60 evidence**: exact SHA 367652db7781abbdc45f2b6478112f244bff4054, push run 53094680248 and draft PR run 53094684808 both **9/9 successful**. Push logs job 164413906951: 6,479 passed, 1 skipped; six pre-existing A28 tests, not this change. Browser job 164413906803 workforceBrowser.test.ts 1/1, real React + Express loopback, synthetic data/store; its A10 path drops initial successful receipt, requires one job and displays 2 distinct version-2 pins. DB job 164413907028: 925 + 223 passing tests, a10DuplicateReview.db.test.ts 11/11; PR jobs 164413921271/164413921328 repeat those same counts. This proves integrated hosted synthetic A10 acceptance, not exact source branch or production deployment. Original A10 82d7b1b6abf7b323d672f80c22952188c8cad657, claim 7b777d94c497b4219e8d2e355402c851bf6b3fd1, PR118 c8d3de073e8532c50a395f88c6dbd6486d74d4cf, and independent A27 43dc03389f29c13a3b8c49d049a4b68c7f956e53: exact push/PR runs zero.
- Antigravity MD60 bbb6bf825dd52b26bd200e410525e7a2f206d4c2 run 53087221402 7/9 jobs passed; workforce browser failed 0 vs 2 rows (line 294), RPC coverage 336/337 missing taxguard_case_exception_list. A10 DB test itself passed 11/11. Full-application PR140 6a58aa9e4fad45799c69d805283a840b5e7beb7a run 53085649241 9/9 successful. No repair to either branch.
- Main rechecked unchanged; 32 refs (including intent) and active PRs rechecked before publication, no movement/new PR. Protocol acknowledged, current Claude MD60 published and CI complete. Antigravity record still references MD57/earlier cloud handoff; no newest mutual acknowledgment. **PARTIAL SYNC; staging/production/live filing NO-GO**. No merge/force push, main push, real DB migrations, production controls, secrets, deployment, PR change, or manual workflow run.

### Handoff
Claude: reconcile the A26/A27/A28 code commits rather than stacking or replacing whole files. Actual replay in taxEngineStore remains authoritative only through approved existing workflow; A28 reports metadata consistency only. Antigravity: optional dedicated A28 component and output comparison view + synthetic browser validation after acknowledging ownership; preserve #140. Next cloud slice A29 assembly evidence prerequisites and dependency trace with no duplication of durable return preparation. Owner blockers R1/D13/CPA approvals, A39 reservation, integration/hosted acceptance gates unchanged.
