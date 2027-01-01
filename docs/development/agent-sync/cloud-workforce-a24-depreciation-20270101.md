# Cloud workforce A24 intent (2027-01-01 Manila)

Protocol `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` read. A24 design: verified asset facts, elections and approved depreciation rules; compare treatments with calculation references; preparer. Sequential isolated A23 baseline `14a0a78be47dc387cecd36d899453f4a008a7d42` (Claude MD57 + A22/A23 only); no integration merge. A20/A21 remain Claude's integration scope. Main `2a63192bdf294de1d1508c0b366cffff1d3fdf93`.

Compared refs (ahead/behind main):
- `antigravity/independent-audit-integration-03` `97e18b2b1dedd443748023702796425612bf7fca` +464/-0
- `antigravity/master-development-57.0` `52790a16bb443aa2a181c771694e7ed724110778` +509/-0
- `antigravity/master-development-58.0` `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` +512/-0
- `antigravity/master-development-59.0-reconciled` `38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3` +571/-0
- `antigravity/master-development-59.0` `917fb86e82a952a131094610d57a66dc59456d6c` +513/-0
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
- `review/ai-workforce-a10` `82d7b1b6abf7b323d672f80c22952188c8cad657` +57/-140
- `review/antigravity-sync-record-20261231` `f563c2b7d2355aa236a491982100a85882b3d3f3` +8/-0
- `review/claude-sync-record-20261231` `46b500a8e3e07280c892cfc33af4b2c2561f3a73` +6/-0
- `review/unified-development-sync` `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` +1/-0
- `review/workforce-a24-20261214` `38c77445cc911f8f6c56fc0588f2e314ad035aeb` +103/-0
- `review/workforce-a24-panel-20261214` `8264fb11d7e61450078809e5a08b0cd715d5b682` +108/-0

Claude record `46b500a8e3e07280c892cfc33af4b2c2561f3a73` acknowledges A20/21; Antigravity record `f563c2b7d2355aa236a491982100a85882b3d3f3` now explicitly acknowledges MD56/57 and A17–A23, reconciliation branch `38dffbe1c14f4f35e5ccdfc3b06d8aa97bf3aad3` mounts A13–A16. Acknowledge both new AG59 heads and AG record. No merge of UI changes; Claude has not yet acknowledged AG59 or A22/23; partial sync. A24 handler same in MD57, AG59, AG59-reconciled, December A24 panel; older A21 cloud has different reference calculation and aliases, not adopted wholesale. Actual A24 approval validator, relevant dispatcher and per-agent tests are identical in MD57 and AG59-reconciled; AG59 older standalone has differing dispatcher/test sources, no duplicate edit. Open PRs checked (all heads, #118 and #121–138 first file page; direct A24 source checks as comparison lists capped); #118 dispatcher change is A10. No newer A24 branch. MD57 CI 9/9 on both runs 53059841244, 53059848562; AG59 run 53074875398 and reconciled run 53075436393 in progress. Exact A10 original/claim/PR118 and A23 HEAD have zero runs. Do not infer hosted acceptance; no workflow dispatch or PR update.

Scoped intent: edit A24 only in batch3TaxPreparation.ts, A24-specific src/ai/depreciationReview.ts (keep old pure UI projection), two A24-only review gate calls/import in WorkforceDispatcher.ts, corresponding A24 legacy acceptance fixture in aiWorkforcePerAgentValidation.test.ts, new a24DepreciationEvidence.test.ts. No other dispatcher, route, DB, schema or shared UI changes. Preserve MD57 narrow 2025 five-year full-year HY reference options and rounding, including display of selected-only provisional estimates; actual proposal review requires exact per-fact scoped evidence pins (not just any document), safe legacy date/convention aliases, separately reported business-use basis check, explicit approval limits, optional like-for-like reported engine estimates with discrepancy checks. No election or tax-rule approval; no bonus/179 computations or unsupported year/class estimates. Legacy persisted unlinked proposal approvals fail closed; valid reviewer can still approve only comparison. New detailed worksheet projection deferred to Antigravity; current summary/validator compatibility tested. Focused red/green, existing adjacent regression, actual dispatcher with synthetic recording store, existing A24 validator. Intent expires at checkpoint. Re-fetch contributor heads before publish. A39 reserved, owner gates unchanged.
