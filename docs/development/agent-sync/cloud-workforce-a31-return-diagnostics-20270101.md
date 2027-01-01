# Cloud workforce A31 — scoped intent, 2027-01-01

Protocol ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d; main 2a63192bdf294de1d1508c0b366cffff1d3fdf93; baseline Claude MD60 3f715bd7229cec1a405a38994fb5ec6792507596 (#141, 9/9 synthetic CI). Design read from review/ai-workforce-a10 82d7b1b6abf7b323d672f80c22952188c8cad657 (design absent from main and MD60), A31 requires draft snapshot, diagnostic rules/workpapers and severity/blocking grouping. Actual A31 handler byte-identical across Claude MD60, Antigravity MD60, A30 and newly published #142. #142 26fa48bc81aed88a0e9d1e502f461404d736a22e modifies only caseExceptionsResolutions.db.test.ts and workforceBrowser.test.ts; do not touch either; Claude owns A19 in integration. Claude record ab1bba9128198547980f36d38400a736e3307fcc, AG record dd521c93b0fdbff41950a6bfa4873c9ce84918bf read; AG record older, partial. A30 code 0f4278b811599f30a4916136fadac2878614dd1b, exact CI 53114756500 now 9/9. A30 changes in same shared batch file and input list but different named function and spec; no overwrite, no merge. Current authoritative TaxEngineStore diagnostics/RPC already perform actual case diagnostics; untouched.
 
Scope: A31 advisory only. Add a versioned snapshot/rule-profile/workpaper report binding explicit submitted facts to verified case document pins; reconcile W2 wage/count/withholding and Schedule C workpaper net/count, with incomplete/unsupported evidence explicitly blocking diagnostic readiness. Preserve existing baseline checks and severity codes; no authority to clear official diagnostics, approve or file; report linkage is not source content verification. Existing tenant-scoped dispatcher, retry/audit and advisory persistence; preserve no APPROVE_PROPOSAL. Exact files: src/server/ai/workforce/batches/batch3TaxPreparation.ts (A31 handler/spec plus import only), src/ai/returnDiagnosticEvidence.ts (new), src/ai/agentInputFields.ts (A31 field only), src/tests/a31ReturnDiagnostics.test.ts (legacy compatibility updated), src/tests/a31ReturnDiagnosticEvidence.test.ts (new). Focused red/green and existing workforce regression; native synthetic CI if safe. No A39, authoritative engine, schema, global UI, existing A30, A19 changes. No main push, merge, force push, manual CI, deployment, secrets/settings/migrations/local drive access. Next checkpoint end of run.

Refs checked against main (ahead/behind):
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
- review/a30-form-mapping-evidence-20270101: c5ad9cbd4d532a891e7f09c973e487db9b9da2f8 (600/0)
- review/a29-return-assembly-evidence-20270101: 7ae64e18afa472cd6fb0e3626fdce1f58169dac9 (592/0)
- review/a28-calculation-evidence-20270101: 537735d77fdf96dfab2c19ab78046b33011cca80 (590/0)
- claude/taxguard-block70-return-diagnostics: 3b4916c7421a706bc36ee27e0f9b6fc9521eea67 (0/345)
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
- review/mr60-batch4-ci-closure-20270101: 26fa48bc81aed88a0e9d1e502f461404d736a22e (577/0)
Active PRs: 72; latest #142 scoped test-only, #141 Claude MD60; no separate A31 active PR identified. 
