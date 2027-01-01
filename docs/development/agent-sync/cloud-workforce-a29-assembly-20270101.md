# Cloud workforce A29 — scoped intent (2027-01-01)

Protocol ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d; main 2a63192bdf294de1d1508c0b366cffff1d3fdf93; baseline Claude MD60 367652db7781abbdc45f2b6478112f244bff4054 (draft #141). Acknowledge Claude record 9758f9de825f88d16f31af2511e203b841606865, Antigravity record dd521c93b0fdbff41950a6bfa4873c9ce84918bf and A28 result 537735d77fdf96dfab2c19ab78046b33011cca80. A29 handler and authorized input list unchanged in Claude/Antigravity MD60 and A28; PR #140 changes shared workforce panel/provider browser race, not A29 handler. A28 normal push CI 53102197381 now 9/9 success; independent A26–A28 pending reconciliation.

Scope: A29 only — reported return assembly prerequisites, exact source/report/snapshot/approval/form mapping references and required-form coverage, dependency-chain diagnostics, validated input and durable evidence. Files: src/server/ai/workforce/batches/batch3TaxPreparation.ts (A29 handler/spec only), src/ai/agentInputFields.ts (A29 list only), src/server/ai/workforce/batches/returnAssemblyEvidence.ts (new validation/helper), src/tests/a29AssemblyChecklist.test.ts and src/tests/a29ReturnAssemblyEvidence.test.ts. Existing dispatcher tenant/assignment, evidence pinning, idempotency and independent preparer acknowledgement; no new authority. No shared panel, authoritative TaxEngineStore.prepareReturn, schema, workflow, tax rules or A39 changes. Metadata consistency only, never approval or return write. Intended tests: focused red/green + existing regression, synthetic CI if safe. End-of-run checkpoint. No main push/merge, manual CI, deployment, secrets, settings, migrations or local drive access.

Refs compared against main (ahead/behind):
- review/unified-development-sync: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d (1/0)
- claude/mr50-integration: c0c60522ce97e6132e0a973cc11eb3b2fceeca20 (516/0)
- antigravity/ui-ux-phase1: e9b78b001c3fcf78a9264731ff2e38b3e079b802 (504/0)
- antigravity/ui-ux-phase2: 82911647dfa150cc3497f6b11539b9a3e1ff3a8a (505/0)
- antigravity/independent-audit-integration-03: 97e18b2b1dedd443748023702796425612bf7fca (464/0)
- antigravity/ui-ux-phase3: 42fe8917e36bb35d171bf15ca664e989969c0ac4 (508/0)
- review/a09-verified-collection-20261226: d2d3f738e1827b9a5426fca932ad9b17dd0307de (822/0)
- review/ai-workforce-a10: 82d7b1b6abf7b323d672f80c22952188c8cad657 (57/140)
- review/claude-sync-record-20261231: 9758f9de825f88d16f31af2511e203b841606865 (7/0)
- review/antigravity-sync-record-20261231: dd521c93b0fdbff41950a6bfa4873c9ce84918bf (9/0)
- claude/master-development-60.0: 367652db7781abbdc45f2b6478112f244bff4054 (586/0)
- antigravity/master-development-60.0: bbb6bf825dd52b26bd200e410525e7a2f206d4c2 (575/0)
- review/a28-calculation-evidence-20270101: 537735d77fdf96dfab2c19ab78046b33011cca80 (590/0)
- claude/master-development-56.0: 60116e8bc079256154337ef71666e659b4123101 (548/0)
- claude/master-development-57.0: 57c47044f279711078a56f0c68fb2307247caf05 (570/0)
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

## Result — 2027-01-01

Code commit `c090d121f956b5ccfadb4d8e0290234bbef06af8`; intent parent `0f8755802e9d13cc29b00a58bae84f355f8f7219`; baseline `367652db7781abbdc45f2b6478112f244bff4054`. Exactly five code/test files (+331/-20), each remotely read back byte-for-byte before advancing the review ref with a non-force expected-head lease. Branch `review/a29-return-assembly-evidence-20270101`; CI-only alias `chatgpt/workforce-a29-review-20270101` pinned to exact code SHA. All relevant tracked refs and 71 active PR list entries were refreshed before publish; no recorded head or PR change (including #140/#141). Main rechecked unchanged.

### Executable A29 changes
- Added bounded `assembly_evidence` input with `tax_year`, `facts` (source, snapshot ref, reported completeness), `calculation` (source, snapshot/calculation/approval refs, reported approval), `case_approval` (source, snapshot/calculation/calculation-approval/case-approval refs, reported approval, exception count, required-form manifest), and `mappings` (form, source, schema version, mapping/snapshot/calculation refs and dependencies). Unknown fields, malformed values, duplicate mappings, cross-year and unselected/foreign/quarantined pins rejected. Prerequisite sources must be distinct by ID/record/hash; mapping sources cannot reuse a prerequisite document. Multiple forms may share a mapping packet with distinct mapping references.
- Compares required manifests, approval/context links, exception count, selected form/mapping source and per-form dependencies. Missing manifest and self-attested booleans now block assembly instead of returning READY. Existing graph/topological order and reported roots preserved; new evidence-chain boolean propagates missing/mismatched metadata through dependencies. Durable structured findings contain normalized report metadata, exact scoped document pins, gap codes, missing forms, and advisory-only readiness. Matching report links produce `REPORTED_LINKS_MATCH`, never authoritative approval or verified schema; `return_use=BLOCKED`, `return_written=false`, `filing_authorized=false`. No authoritative snapshot extraction, actual case approval lookup, schema lookup or tax-law decision claimed. Actual TaxEngineStore.prepareReturn and its approval/template gates untouched.
- Dispatcher spec and generic UI input field list include new input; no shared panel modifications. Existing scoped API and server dispatcher execute A29, enforce assigned staff/tenant, evidence selection/pins, retry/idempotency, atomic advisory/decision, stale evidence and maker-checker. Reviewer role PREPARER per existing role map, ACKNOWLEDGE and RETURN_FOR_CORRECTION only; specific assigned-preparer identity gating beyond existing checks not added, no approval permission. Existing stages 10–11 differ from design 09: preserved existing stage contract awaiting integration owner decision. Dedicated A29 linked-evidence view, authoritative prerequisite adapter and A29-specific browser/real DB acceptance pending. No A39 changes.

### Evidence
- Isolated cloud scratch: 123 immutable MD60 source/test dependency files (including new red test), Node 24.24.0 transform-types + extensionless loader mapping Vitest test/it to Node test. Red 0/11 passed, 11 expected failures on prior A29; green 17/17 (11 new + 6 updated legacy). Regression 200/200 across 20 files at MD60 (A10 A11 A12 A13 A14 A16 A18–A25 A27–A29; not latest independent A26–A28). No skips in selected subset. Actual dispatcher with synthetic identity and recording store; no live database, provider or production write, no native local TypeScript/Vitest claim. Remote patch whitespace no added-line whitespace findings. Generated traceability untouched; none of five paths present in MD60 evidence_versions.
- A29 automatic synthetic development CI [53108338047](https://github.com/OphireumTechnology/taxguard/actions/runs/53108338047), exact code SHA, 2/9 jobs successful, 0 non-success, remainder queued/running at this checkpoint. Confirmed workflow triggers before branch creation; no deployment trigger, no manual run. CI is not hosted staging acceptance; native typecheck/build and the exact new A29 test verdict pending.
- **A28 exact prior code SHA 5b3a0ba0573398e5f1843779bfd932e9f6d7d3e8 verified complete**: normal push CI [53102197381](https://github.com/OphireumTechnology/taxguard/actions/runs/53102197381) all 9/9 successful. Build job 164437455771 native TypeScript, A28-focused Vitest 12/12, full suite 6,491 passed / 1 skipped, database 925 passing. Browser job 164437456069 workforce 1/1 actual Chromium loopback synthetic sessions/store, including A10 receipt-loss retry and pinned duplicate documents. DB job 164437456000 A10 duplicate review 11/11, DB suites 925 + 223 pass. Integrated synthetic hosted evidence, not production or original A10 branch-specific acceptance. MD60 367652db7781abbdc45f2b6478112f244bff4054 push 53094680248 and draft PR 53094684808 9/9 success; original A10 82d7b1b6, claim 7b777d94, PR118 c8d3de07 no exact runs. Antigravity MD60 bbb6bf825dd52b26bd200e410525e7a2f206d4c2 run 53087221402 still 7/9 (workforce browser and RPC failures). PR140 exact 6a58aa9e 53085649241 9/9 success.
- **PARTIAL SYNC / staging, production, live IRS filing NO-GO.** Claude MD60 published and CI complete; Antigravity current record acknowledges older MD57 not MD60/new A26–A29. Two-way latest checkpoint acknowledgments and owner-approved integration still missing. No main push, merge, force push, PR change, manual CI, deployment, production settings, real migration, secret change or user local drive access.

### Handoff
Claude: reconcile A26–A29 by scope/patch, not whole-file replacement. A29 is staff-reported evidence consistency, not authoritative return assembly; integrate trusted case approval/form mapping snapshot and actual TaxEngineStore path only following owner review. Antigravity: dedicated A29 checklist/linked-evidence display and browser fixture when ownership agreed; generic field already exposed. Next cloud A30 form mapping evidence and versioned schema/line dependencies; do not infer approved tax rules. Remaining owner blockers R1/D13/migration approvals, CPA rules, A39 assignment, independent integration and acceptance authorization.
