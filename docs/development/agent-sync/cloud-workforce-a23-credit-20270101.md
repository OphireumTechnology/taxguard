# Cloud workforce A23 — intent (2027-01-01 Manila)

Read protocol at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`; design A23: verified qualifying facts, approved credit parameters/carryovers, phaseouts, candidate estimates with deterministic engine references, preparer review. Claude MD57 `57c47044f279711078a56f0c68fb2307247caf05` acknowledged; isolated sequential branch from A22 `c051a54f28c6972cd1c82f5d4e9c7087866915af` (MD57 + A22 only). A20/A21 remain Claude's separately acknowledged integration responsibility, no cross-history merge. A23 does not consume outputs of those agents. Claude handoff `46b500a8e3e07280c892cfc33af4b2c2561f3a73`; Antigravity handoff `2c9021aae09b7674d167f396a8f112fb8dc95058` (ack through A16, predates MD57). Main `2a63192bdf294de1d1508c0b366cffff1d3fdf93`.

Compared refs (ahead/behind main):
- `antigravity/independent-audit-integration-03` `97e18b2b1dedd443748023702796425612bf7fca` +464/-0
- `antigravity/master-development-57.0` `52790a16bb443aa2a181c771694e7ed724110778` +509/-0
- `antigravity/master-development-58.0` `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` +512/-0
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
- `review/ai-workforce-a10` `82d7b1b6abf7b323d672f80c22952188c8cad657` +57/-140
- `review/antigravity-sync-record-20261231` `2c9021aae09b7674d167f396a8f112fb8dc95058` +6/-0
- `review/claude-sync-record-20261231` `46b500a8e3e07280c892cfc33af4b2c2561f3a73` +6/-0
- `review/unified-development-sync` `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` +1/-0

Inspected all open PR heads and files for #118 and #121–138 (first page used for larger PRs; direct source comparison independently checked A23). No newer A23 branch; A23 contents identical in MD57, AG58 and A22. Prior cloud A21 A23 contains child-only 2026 reference and legacy engine-source comparison; preserve MD57 combined child/other-dependents semantics and do not import unapproved 2026 figures. MD57 push 53059841244 and PR 53059848562 now successful (synthetic CI, not real hosted acceptance). Exact A10 original, claim, PR118 and A22 final HEAD have zero workflow runs. A39 remains reserved. Read workflow triggers: review branch not in push CI allowlist, Pages manual-main-only; no PR modifications, no deployment/reruns.

Scope for this checkpoint: only A23 handler and spec in `src/server/ai/workforce/batches/batch3TaxPreparation.ts`, new `src/tests/a23CreditEvidence.test.ts`. Preserve existing MD57 UI/issue enum and 2024/2025 reference arithmetic; explicit unknown/zero distinctions, canonical and legacy MAGI (never generic AGI), selected fact evidence pins, exact arithmetic, separate disclosed review blockers and reported carryover not applied, deterministic reference metadata, same-basis comparison against explicitly selected reported engine evidence (not underlying engine execution or verification); reject malformed inputs and foreign/unselected evidence. No proposal approval where rules aren't owner/CPA approved. No shared route/dispatcher/UI/schema edits; coordinate detail projection with Antigravity/Claude. Tests: red/green handler + production dispatcher synthetic evidence/store, actual MD57 pure creditDetails output validation, A22 regression plus adjacent prior tests as available. Intent expires at published checkpoint. No main push/merge/deployment/migrations/secrets/local user drive access; partial sync NO-GO.
