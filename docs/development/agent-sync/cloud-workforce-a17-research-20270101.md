# Cloud workforce A17 — scoped intent

Run: 2027-01-01 Asia/Manila. Protocol acknowledged at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. Baseline `510c327d7202fb7230f7e50958bfa7fdf5fd6e3d` (A16), target `review/a17-research-evidence-integrity-20270101`. Intent expires at this checkpoint.

Remote refs inspected and compared against main:
- `main`: `2a63192bdf294de1d1508c0b366cffff1d3fdf93`
- `claude/mr50-integration`: `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` (+516/-0)
- `review/claude-sync-record-20261231`: `4fdf8ebf5fa3786191532aba11ed21b24384c195`
- `antigravity/ui-ux-phase1`: `e9b78b001c3fcf78a9264731ff2e38b3e079b802` (+504/-0)
- `antigravity/ui-ux-phase2`: `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` (+505/-0)
- `antigravity/ui-ux-phase3`: `42fe8917e36bb35d171bf15ca664e989969c0ac4` (+508/-0)
- `antigravity/independent-audit-integration-03`: `97e18b2b1dedd443748023702796425612bf7fca` (+464/-0)
- `antigravity/master-development-57.0`: `52790a16bb443aa2a181c771694e7ed724110778` (+509/-0)
- `antigravity/master-development-58.0`: `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` (+512/-0)
- `review/antigravity-sync-record-20261231`: `2c9021aae09b7674d167f396a8f112fb8dc95058`
- `review/a09-verified-collection-20261226`: `d2d3f738e1827b9a5426fca932ad9b17dd0307de` (+822/-0)
- `review/ai-workforce-a10`: `82d7b1b6abf7b323d672f80c22952188c8cad657` (+57/-140)
- `review/a10-processing-claim-authority-20261231`: `7b777d94c497b4219e8d2e355402c851bf6b3fd1`
- `review/a16-bridge-approval-evidence-20270101`: `510c327d7202fb7230f7e50958bfa7fdf5fd6e3d` (+853/-0)

Claude 56.0 remains unpublished; current Claude and Antigravity handoffs inspected. Antigravity MD58 Batch 3 acknowledges exact A16 final checkpoint, has published standalone A16 view and A13–A16 adapter; no mount or backend edits; Batch 3 CI 53020212301 in progress. Batch 2 53018669907 cancelled with a reported MFA DB test failure; no A10 acceptance. Exact A10 original, claim authority and #118 head have no returned push/PR runs. Open PRs/file lists #118, #130, #134–136 checked; #134 historically touches tax preparation/dispatcher but exact MR50 and MD58 A17 handlers have no candidate version evidence/split date logic, A09 has basic candidate dates only. No A17 review branch or current contributor claim found. Tax-engine foundation documentation states proposed source/approval registry not deployed, synthetic fixtures only; no approved source lookup established for this workforce handler, no database/authority/provider changes to duplicate Claude.

Scope: `src/server/ai/workforce/batches/batch3TaxPreparation.ts` (A17 only), `src/tests/a17ResearchScope.test.ts`. Add candidate-version-specific authorized document references, coverage for every citation (including missing version lists), explicit applicability date in case tax year with research date allowed later when explicit; preserve legacy same-year research date behavior. Validate inputs and distinguish candidate evidence from verified tax authority. A17 remains advisory: human acknowledgement/rejection/return-for-correction allowed, approval of an unverified proposal disallowed by current A17 decision spec (including legacy advertised approval). No new tax rules, no external source lookup or authoritative position approval; rely on existing canonical dispatcher authorization, persistence, current-pin review, retries, generic API. Tests: direct and dispatcher, case scope, date window, evidence links, owner gates, stale pins, replay and legacy approval refusal; regression A12–A16. No shared UI/API or migrations, no main, merge, deployment, manual rerun, secret change, user local drive. PARTIAL SYNC / NO-GO.
