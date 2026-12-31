# Cloud workforce A21 — scoped intent (2027-01-01)

Protocol read/acknowledged `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`; functional design from A10 `82d7b1b6abf7b323d672f80c22952188c8cad657`: A21 Individual Tax Agent, individual facts, approved return rules, unsettled inputs and review checklist; directive naming conflict still reserved. A20 baseline `2c3bea30ccebd05f51b583eaa35354ef5a5feca8`; branch `review/a21-individual-income-evidence-20270101`; intent expires at this checkpoint. Tax-engine foundation explicitly says no official rules shipped/approved.

GitHub refs compared to main `2a63192bdf294de1d1508c0b366cffff1d3fdf93`:
- `antigravity/independent-audit-integration-03`: `97e18b2b1dedd443748023702796425612bf7fca` (+464/-0)
- `antigravity/master-development-58.0`: `8f7acb6a6af7caef705f92dbd1c2ab9f2dfe4534` (+512/-0)
- `antigravity/ui-ux-phase1`: `e9b78b001c3fcf78a9264731ff2e38b3e079b802` (+504/-0)
- `antigravity/ui-ux-phase2`: `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` (+505/-0)
- `antigravity/ui-ux-phase3`: `42fe8917e36bb35d171bf15ca664e989969c0ac4` (+508/-0)
- `claude/master-development-56.0`: `60116e8bc079256154337ef71666e659b4123101` (+548/-0)
- `claude/mr50-integration`: `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` (+516/-0)
- `review/a09-verified-collection-20261226`: `d2d3f738e1827b9a5426fca932ad9b17dd0307de` (+822/-0)
- `review/a10-processing-claim-authority-20261231`: `7b777d94c497b4219e8d2e355402c851bf6b3fd1` (+826/-0)
- `review/a20-entity-election-evidence-20270101`: `2c3bea30ccebd05f51b583eaa35354ef5a5feca8` (+865/-0)
- `review/ai-workforce-a10`: `82d7b1b6abf7b323d672f80c22952188c8cad657` (+57/-140)
- `review/antigravity-sync-record-20261231`: `2c9021aae09b7674d167f396a8f112fb8dc95058` (+6/-0)
- `review/claude-sync-record-20261231`: `6786f42e804dc1186cfb3aebd1715f7dbf971901` (+5/-0)
- `review/unified-development-sync`: `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d` (+1/-0)

MD56 remotely published; I acknowledge it. Claude sync record reports MD57 local only (A17 last acknowledged), Antigravity acknowledges A16 but record predates MD56. Inspected actual A21 handler/spec on A20, MD56 and MD58: MD56/58 equivalent A21; 2025 net SE earnings screen and null schedule_se_required; cloud 2026 line 4c screen returned boolean as schedule_se_required, incomplete subtotals and no fact pins. Compared actual UI individualDetails validator on MD56. Reviewed open PRs and inspected #118,126-130,134-137 file listings (300-file comparisons are capped; direct handler inspection authoritative). No newer A21 branch or conflicting cloud-full intent visible. A10 original, claim and PR118 exact HEAD have no run; MD56 push/PR runs 53026941485/53026950424 success, MD58 53020212301 success; synthetic integration is not exact hosted A10 acceptance. A20 HEAD no hosted workflow. Partial sync.

Scope: only A21 handler/spec in src/server/ai/workforce/batches/batch3TaxPreparation.ts and src/tests/a21IndividualIncome.test.ts. Retain exact signed reported subtotal and comparison; separate net SE earnings (2025) from Schedule SE line 4c (2026), not aliases or double-counting; retain previously coded candidate threshold screens in independent reference-only field, no official applicability; null schedule_se_required for all years. Project MD56 fields precisely; no shared UI edits. Separate missing/zero, bounds, authorized per-input evidence pins, unresolved checklist and independent non-mutating acknowledgements/corrections; refuse approval including legacy permitted action. No new tax rules, no filing, no invalid use of selected but uncited documents. Focused baseline red and combined regression, real dispatcher synthetic store, actual pure MD56 validator. No shared routes/DB/schema/main/PR changes, local user drive or deployment.
