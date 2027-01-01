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
