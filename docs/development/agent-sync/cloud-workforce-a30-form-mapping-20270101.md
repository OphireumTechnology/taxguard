# Cloud workforce A30 — scoped intent (2027-01-01)

Protocol ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d; main 2a63192bdf294de1d1508c0b366cffff1d3fdf93; baseline Claude MD60 3f715bd7229cec1a405a38994fb5ec6792507596 (draft #141). Read Claude record ab1bba9128198547980f36d38400a736e3307fcc, Antigravity record dd521c93b0fdbff41950a6bfa4873c9ce84918bf, A29 record 7ae64e18afa472cd6fb0e3626fdce1f58169dac9. Claude explicitly requests A30 on current MD60, acknowledges A28/A29 pending integration and owns A19 browser readiness fix. A30 handler and input fields byte-identical across current MD60, AG60 and independent A29. Current MD60 incorporates A26/A27 changes and case exceptions; no new A30 logic in delta. PR140 touches shared panel/provider browser, not A30. Historical block67 is ancestor of main and actual authoritative TaxEngineStore/CaseFormMappingPanel already implement approved rule mappings. Do not duplicate or touch those, shared UI, A28/A29, A19, schemas, migrations or A39.

Scope A30 only: versioned reported schema, mapping-rule approval and snapshot/line-level evidence linkage; staged canonical mapping diff with explicit gaps, prior-value provenance, guard approval of incomplete/legacy/stale proposals both at output and review. Approval of a complete linked draft is non-authoritative, not tax rule approval or mutation. Files: src/server/ai/workforce/batches/batch3TaxPreparation.ts (A30 handler/spec), src/ai/agentInputFields.ts (A30 list), src/ai/formMappingEvidence.ts (new pure validation/revalidation), src/server/ai/workforce/WorkforceDispatcher.ts (A30-only condition at creation and decision), src/tests/a30FormMapping.test.ts and src/tests/a30FormMappingEvidence.test.ts. Existing scoped dispatcher, API and generic UI; no schema expansion, new tax rates or mapping lines. Focused synthetic red/green, regression, normal automatic synthetic CI only if workflows safe, next checkpoint end of run. No main push, merge, rerun, deployment, secret/settings/migration/local drive changes.

Refs compared against main (ahead/behind):
- review/unified-development-sync: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d (1/0)
- claude/mr50-integration: c0c60522ce97e6132e0a973cc11eb3b2fceeca20 (516/0)
- antigravity/ui-ux-phase1: e9b78b001c3fcf78a9264731ff2e38b3e079b802 (504/0)
- antigravity/ui-ux-phase2: 82911647dfa150cc3497f6b11539b9a3e1ff3a8a (505/0)
- antigravity/independent-audit-integration-03: 97e18b2b1dedd443748023702796425612bf7fca (464/0)
- antigravity/ui-ux-phase3: 42fe8917e36bb35d171bf15ca664e989969c0ac4 (508/0)
- review/a09-verified-collection-20261226: d2d3f738e1827b9a5426fca932ad9b17dd0307de (822/0)
- review/ai-workforce-a10: 82d7b1b6abf7b323d672f80c22952188c8cad657 (57/140)
- review/claude-sync-record-20261231: ab1bba9128198547980f36d38400a736e3307fcc (8/0)
- review/antigravity-sync-record-20261231: dd521c93b0fdbff41950a6bfa4873c9ce84918bf (9/0)
- claude/master-development-60.0: 3f715bd7229cec1a405a38994fb5ec6792507596 (597/0)
- antigravity/master-development-60.0: bbb6bf825dd52b26bd200e410525e7a2f206d4c2 (575/0)
- review/a28-calculation-evidence-20270101: 537735d77fdf96dfab2c19ab78046b33011cca80 (590/0)
- review/a29-return-assembly-evidence-20270101: 7ae64e18afa472cd6fb0e3626fdce1f58169dac9 (592/0)
- claude/master-development-56.0: 60116e8bc079256154337ef71666e659b4123101 (548/0)
- claude/master-development-57.0: 57c47044f279711078a56f0c68fb2307247caf05 (570/0)
- claude/taxguard-block67-deterministic-form-mapping: 011e9d46e1e9eb4eeed1a17b598af577a8db06fb (0/376)
- antigravity/master-development-4.1: 6b869a64a3ee58cce5c1ba1ec30cc20046228dc8 (495/0)
- antigravity/master-development-57.0: 52790a16bb443aa2a181c771694e7ed724110778 (509/0)
- antigravity/master-development-58.0: 8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534 (512/0)
- antigravity/master-development-59.0-reconciled: 38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3 (571/0)
- antigravity/master-development-59.0: 917fb86e82a952a131094610d57a66dc59456d6c (513/0)
- review/a20-entity-election-evidence-20270101: 2c3bea30ccebd05f51b583eaa35354ef5a5feca8 (865/0)
- review/a21-individual-income-evidence-20270101: d191fb7822c1e00d76dc44fec677c68de14090d2 (868/0)
- review/a22-deduction-evidence-20270101: c051a54f28c6972cd1c82f5d4e9c7087866915af (573/0)
- review/a23-credit-evidence-20270101: 14a0a78be47dc387cecd36d899453f4a008a7d42 (576/0)
- review/a24-depreciation-evidence-20270101: c190c14d4bbb042b2deae508c198cf098efe569a (579/0)
- review/a25-payroll-evidence-20270101: 063ad6fa74066d5475abdb843ee61b97802de462 (582/0)
- review/a26-estimated-tax-evidence-20270101: 4e04731870add284ec3fbce6aee937c235954f33 (585/0)
- review/a27-planning-evidence-20270101: 802001ab3a00b2452e9ec89eeac5339ae4f4ada5 (589/0)
- chatgpt/fix-provider-a09-advisory-race-20270101: 6a58aa9e4fad45799c69d805283a840b5e7beb7a (575/0)


## Result — A30 code published
- Baseline 3f715bd7229cec1a405a38994fb5ec6792507596; intent 9f9b61a088415d7e91b5f3c7a8641b9fdc7fd4f0; code 0f4278b811599f30a4916136fadac2878614dd1b (six scoped files, +415/-18 lines). Re-fetched all tracked refs and active PRs immediately before publication: all 33 tracked refs matched the expected SHAs; 71 open PRs, no new overlapping A30 branch. All six published blobs independently fetched and byte-compared to the tested content. Non-force ref update with exact expected parent.
- Branch: review/a30-form-mapping-evidence-20270101. CI-only branch chatgpt/workforce-a30-review-20270101 pins the exact code SHA. Normal automatic push Development CI [run 53114756500](https://github.com/OphireumTechnology/taxguard/actions/runs/53114756500) observed in_progress; no manual workflow dispatch or rerun. Reviewed all four workflow triggers, no deployment trigger for this branch. No PR created or modified.
- A30 now validates a versioned mapping report (current snapshot, schema source/version, reported rule-approval source/version/ref, distinct verified pins, per-line fact/value/target/version/hash/snapshot linkage, optional prior snapshot with explicit missing/disagreement gaps). Legacy line preview remains but cannot independently qualify for approval. Existing 2024/2025 FORM_1040 map and runtime stages 10/11 retained; design states stage 09, pending owner reconciliation.
- Approval requires complete linked persisted report revalidation, recomputed evidence fingerprint, strictly VERIFIED live pins (not RELEASED), current stage and authorized role, independent assigned reviewer and existing maker-checker/audit controls. Existing dispatcher provides tenant scoping, idempotent job/retry behavior and durable output/advisory persistence. Evidence linkage is not proof of authoritative tax-rule approval or schema validity; output explicitly marks schema_approval_verified=false and return_use=BLOCKED. Actual TaxEngineStore authoritative mapping, UI mapping panel, tax rules, migrations, other agents including A39 were untouched. Generic workforce staff fields expose mapping_evidence; no new dedicated UI/browser acceptance for A30.
- Local cloud scratch, Node 24.24.0 transform-types with node:test adapter for Vitest and synthetic recording store: initial twelve new tests failed against baseline; after implementation all 20 A30 tests (13 new +7 existing) passed; 23 test files, 231 passed / 0 failed / 0 skipped, approximately 3 seconds. Thirteenth test added after red run, covers release downgrade/stale stage/substituted fingerprint. Native npm/Vitest/tsc unavailable in this scratch; hosted CI required for native types/build/browser/database. No real client data or live provider. The generated traceability baseline JSON references none of the six scoped paths; no hand-edit.
- Hosted evidence, separately: Claude MD60 exact 3f715bd7229cec1a405a38994fb5ec6792507596, push [53109226645](https://github.com/OphireumTechnology/taxguard/actions/runs/53109226645), 9/9 jobs successful, 6514 unit passed/1 skipped, 939 DB and 223 RPC coverage passed; A10 exact DB suite 11/11 and opt-in workforce browser 1/1 including synthetic A10 committed receipt-loss retry, pinned documents, recorded advisory. PR run 53109230087 also success. A28 independent exact 5b3a0ba0573398e5f1843779bfd932e9f6d7d3e8 run 53102197381: 9/9 jobs, 6491 unit passed/1 skipped, workforce browser 1/1. A29 independent c090d121f956b5ccfadb4d8e0290234bbef06af8 run 53108338047: 8/9 jobs; focused 17/17, 6490 unit passed/1 skipped, 925 DB + 223 RPC passed, A10 DB 11/11; A19 browser expected count 2 received 0, Claude owns repair. None is hosted staging/live IRS evidence or proof of acceptance for original standalone A10 SHA.
- AG MD60 bbb6bf825dd52b26bd200e410525e7a2f206d4c2 run 53087221402: 7/9, RPC coverage and A19 browser failed. Latest AG record acknowledges older MD57, not Claude's newest MD60 or this A30 SHA; status PARTIAL. No A39 changes or owner decision, main remains 2a63192bdf294de1d1508c0b366cffff1d3fdf93. Staging/production/live IRS filing NO-GO.
- Handoff to Claude: review/cherry-pick the scoped A30 code only after hosted result, reconcile alongside latest independent A28/A29 without taking their older baseline over newer integrated files; preserve authoritative mapping controls and A19 ownership. Antigravity: no design-system change; generic mapping_evidence field only; any dedicated UI expansion should coordinate against newest published MD60 and this contract. Next cloud slice A31 only once dependencies and new handoffs rechecked. No merge/push to main, force push, unauthorized deployment, secret/settings change, migration or local drive access. 
