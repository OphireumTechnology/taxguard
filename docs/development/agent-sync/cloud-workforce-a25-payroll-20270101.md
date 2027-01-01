# Cloud workforce A25 intent (2027-01-01 Manila)

Protocol `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` read. Functional design A25 requires scoped payroll summaries/approved rules, wage/withholding discrepancies and affected periods, professional review. Sequential isolated A24 baseline `c190c14d4bbb042b2deae508c198cf098efe569a` (MD57 plus A22–A24 only); no cross-history merge. A20/A21 remain Claude integration responsibility. Main `2a63192bdf294de1d1508c0b366cffff1d3fdf93`.

Compared refs (ahead/behind main):
- `antigravity/independent-audit-integration-03` `97e18b2b1dedd443748023702796425612bf7fca` +464/-0
- `antigravity/master-development-57.0` `52790a16bb443aa2a181c771694e7ed724110778` +509/-0
- `antigravity/master-development-58.0` `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` +512/-0
- `antigravity/master-development-59.0-reconciled` `38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3` +571/-0
- `antigravity/master-development-59.0` `917fb86e82a952a131094610d57a66dc59456d6c` +513/-0
- `antigravity/master-development-60.0` `61c8c51943f0ca0ebfbac12a1d4249a9e76841e3` +573/-0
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
- `review/ai-workforce-a10` `82d7b1b6abf7b323d672f80c22952188c8cad657` +57/-140
- `review/antigravity-sync-record-20261231` `dd521c93b0fdbff41950a6bfa4873c9ce84918bf` +9/-0
- `review/claude-sync-record-20261231` `46b500a8e3e07280c892cfc33af4b2c2561f3a73` +6/-0
- `review/unified-development-sync` `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` +1/-0
- `review/workforce-a25-20261214` `01a15507e0628815b64b51a167d79350ae7bbacc` +111/-0
- `review/workforce-a25-panel-20261214` `1474219879afd55f174fd4b8a76878da72a5b908` +114/-0

Claude record `46b500a8e3e07280c892cfc33af4b2c2561f3a73` unchanged; Antigravity record `dd521c93b0fdbff41950a6bfa4873c9ce84918bf` acknowledges A17–A24, MD56/57; MD60 B1 `f9587be119bcdc00b6919df4847ca05580e4d3bd` published, actual latest MD60 B2 `61c8c51943f0ca0ebfbac12a1d4249a9e76841e3` adds A24 evidence view, adjusts A14/A17 views, docs/tests. Acknowledge exact newer MD60, no UI duplication or merge. Actual A25 handler and A25 per-agent tests identical in MD57 and MD60; December A25 panel handler same. Older A21 cloud A25 has different legacy quarterly field names and separate form/register references plus offset checks; do not merge old branch. Active PR heads and #118/#121–138 first file pages inspected; direct A25 files compared despite capped comparisons. No current A25-specific newer branch; no overlap with full-app automation. MD57 CI successful; AG59 53074875398 failed default synthetic browser, reconciled 53075436393 failed synthetic workforce browser; MD60 B2 53079428395 in progress. Exact A10 original, claim, PR118 and A24 HEAD have zero runs. Do not infer hosted acceptance.

Scope: A25 handler/spec only in src/server/ai/workforce/batches/batch3TaxPreparation.ts, A25 complete-evidence fixture/assertions only in src/tests/aiWorkforcePerAgentValidation.test.ts, new src/tests/a25PayrollEvidence.test.ts. Preserve MD57 payrollDetails strict UI projection and issues enum; add separately disclosed evidence gaps, annual fact pins and separate quarter form/register pins, legacy quarterly aliases, exact signed/gross/offset and annual-vs-quarter/register comparisons (no annual rollup from incomplete periods), missing vs zero, bounded input checks, no payment/filing/rule approval. Distinct role-specific selected evidence required before status ADVISORY; provisional comparisons remain displayable and reviewable; no shared dispatcher/route/UI/schema edits. Existing review actions remain ACK/RETURN/ESCALATE. New evidence rows summary/fields for Antigravity to wire later. Focused red/green and selected prior regressions, pure existing UI validator and A25 existing fixture logic. Re-fetch contributor/PR heads before commit; intent expires at checkpoint. A39 reservation unchanged. Partial sync/no deployment; no restricted actions.
