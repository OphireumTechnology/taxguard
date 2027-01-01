# Cloud workforce A27 — scoped intent (2027-01-01)

Protocol: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d. Main: 2a63192bdf294de1d1508c0b366cffff1d3fdf93. Baseline: 367652db7781abbdc45f2b6478112f244bff4054 (Claude MD60 draft #141; Claude requested this baseline). Claude handoff 9758f9de825f88d16f31af2511e203b841606865; Antigravity dd521c93b0fdbff41950a6bfa4873c9ce84918bf / MD60 bbb6bf825dd52b26bd200e410525e7a2f206d4c2. A26 remains independently published at 4e04731870add284ec3fbce6aee937c235954f33; Claude owns integration. No merge performed.

Claim A27 only: source-linked reported scenario comparison, missing/mismatched evidence, safe cents arithmetic, CPA/EA advisory approval revalidation. Files: batch3TaxPreparation.ts (A27 handler/spec), WorkforceDispatcher.ts (A27 gates only), agentInputFields.ts (A27 only), new src/ai/planningComparison.ts, existing a27PlanningComparison.test.ts and new a27PlanningEvidence.test.ts. Preserve existing CasePlansPanel/taxEngine routes and store (separate actual calculation/review), A39 fail-closed reservation, all other handlers. No authority/filing approval or new tax rules. No migrations, deployments, secrets, workflow dispatch, main changes, or PR changes. No overlapping A26 edits; please coordinate cherry-pick. A10 exact original/claim/PR heads have no hosted run evidence. Sync partial; no-go.

Compared repository refs with main (ahead/behind):
- antigravity/independent-audit-integration-03 97e18b2b1dedd443748023702796425612bf7fca 464/0
- antigravity/master-development-57.0 52790a16bb443aa2a181c771694e7ed724110778 509/0
- antigravity/master-development-58.0 8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534 512/0
- antigravity/master-development-59.0-reconciled 38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3 571/0
- antigravity/master-development-59.0 917fb86e82a952a131094610d57a66dc59456d6c 513/0
- antigravity/master-development-60.0 bbb6bf825dd52b26bd200e410525e7a2f206d4c2 575/0
- antigravity/ui-ux-phase1 e9b78b001c3fcf78a9264731ff2e38b3e079b802 504/0
- antigravity/ui-ux-phase2 82911647dfa150cc3497f6b11539b9a3e1ff3a8a 505/0
- antigravity/ui-ux-phase3 42fe8917e36bb35d171bf15ca664e989969c0ac4 508/0
- claude/master-development-56.0 60116e8bc079256154337ef71666e659b4123101 548/0
- claude/master-development-57.0 57c47044f279711078a56f0c68fb2307247caf05 570/0
- claude/master-development-60.0 367652db7781abbdc45f2b6478112f244bff4054 586/0
- claude/mr50-integration c0c60522ce97e6132e0a973cc11eb3b2fceeca20 516/0
- review/a09-verified-collection-20261226 d2d3f738e1827b9a5426fca932ad9b17dd0307de 822/0
- review/a10-processing-claim-authority-20261231 7b777d94c497b4219e8d2e355402c851bf6b3fd1 826/0
- review/a20-entity-election-evidence-20270101 2c3bea30ccebd05f51b583eaa35354ef5a5feca8 865/0
- review/a21-individual-income-evidence-20270101 d191fb7822c1e00d76dc44fec677c68de14090d2 868/0
- review/a22-deduction-evidence-20270101 c051a54f28c6972cd1c82f5d4e9c7087866915af 573/0
- review/a23-credit-evidence-20270101 14a0a78be47dc387cecd36d899453f4a008a7d42 576/0
- review/a24-depreciation-evidence-20270101 c190c14d4bbb042b2deae508c198cf098efe569a 579/0
- review/a25-payroll-evidence-20270101 063ad6fa74066d5475abdb843ee61b97802de462 582/0
- review/a26-estimated-tax-evidence-20270101 4e04731870add284ec3fbce6aee937c235954f33 585/0
- review/ai-workforce-a10 82d7b1b6abf7b323d672f80c22952188c8cad657 57/140
- review/antigravity-sync-record-20261231 dd521c93b0fdbff41950a6bfa4873c9ce84918bf 9/0
- review/claude-sync-record-20261231 9758f9de825f88d16f31af2511e203b841606865 7/0
- review/unified-development-sync ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d 1/0

## Result — 2027-01-01

Code commit: 43dc03389f29c13a3b8c49d049a4b68c7f956e53 (one parent 6160cf49a26eba2dbc5d3b60e5476d9c2013371d, baseline 367652db7781abbdc45f2b6478112f244bff4054). Six code/test files verified byte-for-byte against published blobs; 413 additions, 74 deletions. No changes to shared CaseAiWorkforcePanel.tsx (PR #140 owns overlapping A09 changes), separate CasePlansPanel/calculation engine/DB/store, other agents, stage definitions, A39, workflow, SQL or settings.

### Executable functionality
- A27 computes each strategy's reported tax change, independent implementation cost, combined cost, net benefit, ties and unchanged-baseline comparison in safe integer cents. A maximum of ten scenarios; reject overflow, duplicate strategy names/calculation references (case-insensitive), malformed links, foreign/unselected source ids and wrong tax year.
- Optional `planning_evidence`: `baseline` has source_id, tax_year, calculation_ref, rule_set, total_tax_cents. `scenarios` contains the same fields plus strategy_name and optional cost_evidence { source_id, amount_cents }. `assumptions_source_id` and `rule_set_source_id` link the common context. All sources must be selected and scoped by the existing dispatcher. Store exact used document version/hash/record pins, reported facts, blockers and arithmetic through the existing advisory store and audit envelope. Missing or discrepant links withhold ranking and approval; no implicit zero costs. A selected generic document alone is not sufficient evidence.
- UI/API integration: A27 field list exposes planning_evidence in the current staff metadata form, which sends it to existing dispatcher API. Existing advisory UI displays the reported per-scenario amounts and ranking/withheld status via summary. No shared UI edits and no specialized A27 view or browser test in this slice.
- Independent CPA/EA approval of the **reported comparison only**; dispatcher re-derives full stored structured_data from recorded links and actual pins before granting APPROVE_PROPOSAL, and existing live stale-evidence, tenant, assignment, role and maker-checker guards still apply. Legacy outputs cannot approve. JSONB key order is immaterial. No claim that supplied metadata demonstrates actual calculations, baseline approval, rule-set approval, eligibility, presentation or filing authorization. The existing isolated planning engine/plan approval remains separate. A27 stage 8 in design vs implemented stages 9–11 remains an explicit integration decision; unchanged here.
- Existing idempotency, failed-job audit and corrected fresh-key retry path preserved.

### Evidence
- Fetched 125 source/test dependency files at immutable MD60 revision into isolated cloud scratch. Node v24.24.0 with experimental transform-types, extensionless import resolver, and Node test/it adapter for equivalent Vitest node:assert tests only.
- Red on unmodified MD60: final eleven new tests 2 pass / 9 fail (expected; missing A27 gates). Green: 16/16 focused (11 new + 5 amended existing). Regression: 200/200 across 20 files (including A10/A11–A14/A16/A18–A25/A27–A29). No failures or skips in executed subset. A15/A17 tests requiring Vitest expect not run, no full native Vitest/typecheck, DB/browser or deployment tests on A27. All harness storage and identities are synthetic; no actual database write.
- A27 exact code SHA push / pull_request queries returned zero hosted runs. A26 exact code SHA also zero.
- A10 exact original 82d7b1b6abf7b323d672f80c22952188c8cad657, claim 7b777d94c497b4219e8d2e355402c851bf6b3fd1, PR118 c8d3de073e8532c50a395f88c6dbd6486d74d4cf: zero exact hosted push/PR runs. **New integrated hosted synthetic evidence**: Claude MD60 367652db7781abbdc45f2b6478112f244bff4054, push 53094680248 job 164413906803 workforceBrowser.test.ts 1/1 (source explicitly tests stage-three A10 dropped receipt/retry, one job, matching groups with two pinned document records/version 2, actual React and Express loopback; synthetic sessions/evidence/store). Same run job 164413907028 database coverage passed; a10DuplicateReview.db.test.ts 11 tests passed, wider 925 + 223 tests passed. This is not a hosted acceptance of original/claim head, not staging or production acceptance. MD60 push and PR runs 53094680248 / 53094684808 still 6 success, 3 in progress each.
- Antigravity MD60 bbb6bf825dd52b26bd200e410525e7a2f206d4c2 push 53087221402 finished 7 success / 2 fail (AI workforce browser and production RPC/DB). PR #140 provider race fix 6a58aa9e4fad45799c69d805283a840b5e7beb7a push 53085649241 completed all 9 jobs successful.
- Main remained 2a63192bdf294de1d1508c0b366cffff1d3fdf93; rechecked 29 refs and active PRs before publishing; no tracked branch changed. Claude and Antigravity handoffs were read. A26 independent branch remains for Claude to integrate; A27 is based on MD60 exactly rather than stacking conflicting branch ancestry. Acknowledging Claude's request to base here. Antigravity latest handoff does not acknowledge MD60/A26/A27; both external agents' latest safe commits/cross-ack still pending. **Partial sync; staging, production and live filing NO-GO**.

### Handoff for Claude/Antigravity
Review/cherry-pick code commit 43dc03389f29c13a3b8c49d049a4b68c7f956e53 only after checking A26 integration changes in dispatcher/batch3/agentInputFields. The A27 edits are separate from A26 but common files require reconciliation rather than overwriting. Antigravity can build a narrow A27 comparison view from the exact contract, and/or exercise A27 browser with complete, missing and mismatched links, after acknowledging ownership; preserve #140 and independent planner. Never treat reported metadata as the actual approved tax engine output. A28 next workforce dependency slice: reconcile verified snapshot and component lineage, coordinate with calculation-engine owner before edits. Keep A39 reserved, R1 / D13 / CPA rule approvals/owner gates intact.
