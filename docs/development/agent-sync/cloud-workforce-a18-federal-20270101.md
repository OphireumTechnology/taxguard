# Cloud workforce A18 — scoped intent (2027-01-01)

Protocol acknowledged at ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d. Baseline `6206fde62081ba4bdcfe5904d8c65c0d3d76b656`; target `review/a18-federal-fact-evidence-20270101`. Intent expires at this checkpoint. Design read from `82d7b1b6abf7b323d672f80c22952188c8cad657` (functional design absent on main and A17). A18: verified case facts, approved federal rule set, cited proposal, preparer/CPA review. The tax engine foundation declares official rule commissioning unavailable. No new tax rules, rates or claims of approval.

Remote snapshot (main comparisons):
- `main`: `2a63192bdf294de1d1508c0b366cffff1d3fdf93`
- `review/unified-development-sync`: `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`
- `claude/mr50-integration`: `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` (+516/-0)
- `claude/master-development-56.0`: `60116e8bc079256154337ef71666e659b4123101` (+548/-0)
- `antigravity/ui-ux-phase1`: `e9b78b001c3fcf78a9264731ff2e38b3e079b802` (+504/-0)
- `antigravity/ui-ux-phase2`: `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` (+505/-0)
- `antigravity/ui-ux-phase3`: `42fe8917e36bb35d171bf15ca664e989969c0ac4` (+508/-0)
- `antigravity/independent-audit-integration-03`: `97e18b2b1dedd443748023702796425612bf7fca` (+464/-0)
- `antigravity/master-development-58.0`: `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` (+512/-0)
- `review/claude-sync-record-20261231`: `6786f42e804dc1186cfb3aebd1715f7dbf971901`
- `review/antigravity-sync-record-20261231`: `2c9021aae09b7674d167f396a8f112fb8dc95058`
- `review/a09-verified-collection-20261226`: `d2d3f738e1827b9a5426fca932ad9b17dd0307de` (+822/-0)
- `review/ai-workforce-a10`: `82d7b1b6abf7b323d672f80c22952188c8cad657` (+57/-140)
- `review/a10-processing-claim-authority-20261231`: `7b777d94c497b4219e8d2e355402c851bf6b3fd1` (+826/-0)
- `review/a17-research-evidence-integrity-20270101`: `6206fde62081ba4bdcfe5904d8c65c0d3d76b656` (+856/-0)
Claude MD56 is now published, acknowledged here; draft PR #137, push 53026941485 and PR 53026950424 success. Claude handoff `6786f42e804dc1186cfb3aebd1715f7dbf971901` reports MD57 local only and acknowledges A17 (different authority_versions/research date contract), A14 per-line source/version/hash, A15 statement_checks. A18 is specifically requested as independent branch. No attempt to reconcile unpublished MD57. Antigravity MD58 Batch 3 has no A18 ownership; acknowledges A16, lacks MD56 acknowledgement yet. Current A18 implementation compared on MD56 and MD58, same legacy baseline comparison with no per-fact evidence; A17 lineage includes separate tie and taxable-difference behavior, preserve both. Active PRs checked (#118,130,134–137 actual file names); #134/#137 historical shared batch overlap but no new A18 evidence logic in MD56. No new A18 review branch found. A10 original, claim and PR118 exact heads return no push/PR workflow run; MD56 green CI is not exact A10 acceptance. No main, merge, manual rerun or deployment.

Scope only `src/server/ai/workforce/batches/batch3TaxPreparation.ts` A18 handler and its spec, `src/tests/a18FederalDeduction.test.ts`. Add bounded optional `fact_evidence` keyed by existing case-fact input names, validate links against selected authorized documents, emit per-fact evidence pins, missing input/evidence gaps, distinguish omitted amounts from explicit zero. Existing reference-only year arithmetic remains an illustrative scenario, not approved law; always route to review and limit decisions to acknowledgement, rejection or correction until official approved rule execution available. Maintain existing result fields, tie/negative-AGI arithmetic, legacy missing authority outcome and dispatcher case scope. No user local drive, no shared dispatcher/UI/API edits, no migrations, no force push. Test direct and canonical dispatcher, pending approvals, foreign/stale evidence and retry plus related A17 regression. Handoff to Claude/Antigravity for integration and UI display.