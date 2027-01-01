# Cloud workforce A22 — scoped intent (2027-01-01 Manila)

Protocol read/acknowledged `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`; functional design from `82d7b1b6abf7b323d672f80c22952188c8cad657`: A22 verified expense evidence, approved eligibility rules, deduction candidates and disallowance reasons, preparer review. New isolated baseline `57c47044f279711078a56f0c68fb2307247caf05` (Claude MD57), as requested in published handoff `46b500a8e3e07280c892cfc33af4b2c2561f3a73`. I acknowledge MD56 and MD57. Cloud A20/A21 retained in their own review ancestry; Claude owns combining these plus their page updates, not taken into this branch. No merge or rebase across histories. Cloud A21 `d191fb7822c1e00d76dc44fec677c68de14090d2` diverged from MD57 (833 ahead, 535 behind, common ancestor 92f779b755015203ca903c1cc058c01733361269). Intent expires at checkpoint.

Refs compared to main `2a63192bdf294de1d1508c0b366cffff1d3fdf93`:
- `antigravity/independent-audit-integration-03`: `97e18b2b1dedd443748023702796425612bf7fca` (+464/-0)
- `antigravity/master-development-57.0`: `52790a16bb443aa2a181c771694e7ed724110778` (+509/-0)
- `antigravity/master-development-58.0`: `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` (+512/-0)
- `antigravity/ui-ux-phase1`: `e9b78b001c3fcf78a9264731ff2e38b3e079b802` (+504/-0)
- `antigravity/ui-ux-phase2`: `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` (+505/-0)
- `antigravity/ui-ux-phase3`: `42fe8917e36bb35d171bf15ca664e989969c0ac4` (+508/-0)
- `claude/master-development-56.0`: `60116e8bc079256154337ef71666e659b4123101` (+548/-0)
- `claude/master-development-57.0`: `57c47044f279711078a56f0c68fb2307247caf05` (+570/-0)
- `claude/mr50-integration`: `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` (+516/-0)
- `review/a09-verified-collection-20261226`: `d2d3f738e1827b9a5426fca932ad9b17dd0307de` (+822/-0)
- `review/a10-processing-claim-authority-20261231`: `7b777d94c497b4219e8d2e355402c851bf6b3fd1` (+826/-0)
- `review/a21-individual-income-evidence-20270101`: `d191fb7822c1e00d76dc44fec677c68de14090d2` (+868/-0)
- `review/ai-workforce-a10`: `82d7b1b6abf7b323d672f80c22952188c8cad657` (+57/-140)
- `review/antigravity-sync-record-20261231`: `2c9021aae09b7674d167f396a8f112fb8dc95058` (+6/-0)
- `review/claude-sync-record-20261231`: `46b500a8e3e07280c892cfc33af4b2c2561f3a73` (+6/-0)
- `review/unified-development-sync`: `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` (+1/-0)

Inspected latest Claude/Antigravity handoffs, actual MD57/baseline/AG58 A22 handler/spec, exact MD57 deductionDetails validator, and MD57 vs cloud batch sources for A14/A15/A17/A18/A19: MD57 singular source_id + version/hash and JOURNAL_LINE_SUPPORT_REQUIRED, statement_checks with separate equity_rollforward, authority_versions/applicability_date vs candidate_versions/research_date, both eligibility flags, sorted state sources and preserved jurisdiction_evidence. Retain MD57 contracts and avoid changes to those slices. PR #138 draft; reviewed active PR file listings #118,126–130,134–138; comparison lists capped at 300, direct A22 source comparison confirms unchanged A22 MD57/AG58. No newer A22 branch. A10 exact original, claim and #118 heads have no runs. MD57 push 53059841244 and PR 53059848562 running, MD56 and AG58 earlier exact-head CI success synthetic only. AG record still predates MD56/57 acknowledgement. No hosted exact A10 acceptance.

Scope: only A22 handler/spec in src/server/ai/workforce/batches/batch3TaxPreparation.ts and new src/tests/a22DeductionEvidence.test.ts. Preserve MD57 2024/2025 reference computation, signed MAGI, missing versus zero and unresolved totals incl 2026+ (cloud older 2026 candidate remains on old branch; don't import unapproved rule). Support cloud legacy modified_agi_cents alias and deduction_evidence scalar IDs, new bounded lists for each supplied expense, filing status and MAGI; reject conflicting aliases/unclaimed inputs/out-of-scope IDs. Pin exact selected-source record/version/hash, per-candidate review reasons and linked/unlinked exact subtotals; never imply eligibility or rule approval. Preserve published MD57 output and existing regression status/error codes, remove approval decision from canonical A22 spec; ACK/REJECT/RETURN non-mutating. Focused red/green, production dispatcher with synthetic store, extracted MD57 validator and available MD57 regressions. No routes/UI/shared dispatcher/schema changes, no user-local access or deployment/PR changes. A39 unchanged.
