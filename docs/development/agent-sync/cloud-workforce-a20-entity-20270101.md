# Cloud workforce A20 — scoped intent (2027-01-01)

Protocol read/acknowledged `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. Baseline `db65372ba15103e7b4b854529ce5b41f1991752d` (A19); target `review/a20-entity-election-evidence-20270101`. Intent expires at this checkpoint. Functional design retrieved from A10 branch `82d7b1b6abf7b323d672f80c22952188c8cad657`: A20 verified entity classification, elections and approved rules; proposal tied to return family. Tax-engine foundation explicitly blocks official rule use.

Remote refs compared to main:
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
- `review/a19-state-jurisdiction-evidence-20270101`: `db65372ba15103e7b4b854529ce5b41f1991752d` (+862/-0)
Claude MD56 published; MD57 not remotely retrievable, acknowledged A17; A18/A19 not yet acknowledged. Antigravity MD58 record unchanged, acknowledges A16, not MD56. No A20-specific review branch; compared actual A20 handlers cloud baseline, Claude MD56, Antigravity MD58. Cloud has election effective-date checks but missing input spec and MD56 UI projection; MD56/AG require appropriate election source, form/version, reported_classification and different issue labels. MD56 actual entityDetails validator reviewed, rejects an otherwise valid future-date null family; preserve the cloud future-election refusal, and flag the UI needs explicit future-election support rather than bypassing. PRs #118,130,134–137 changed filenames checked; #134/#137 historical shared batch overlap but no current field-evidence slice. A10 original, claim and #118 exact heads no push/PR runs; Claude MD56 runs 53026941485/53026950424 success (synthetic integrated browser evidence only). No integration, PR changes or main changes.

Scope only `src/server/ai/workforce/batches/batch3TaxPreparation.ts` A20 handler/spec and `src/tests/a20EntityElections.test.ts`. Bind classification, owners, compensation/distributions and election to actually selected authorized evidence. Add bounded optional entity_fact_evidence fields, reject inappropriate election links, emit exact doc/version/hash; preserve effective-date timing and structural checks, existing case-year proposal family except future refusal. MD56-compatible reported classification/form/version and issue aliases; distinguish explicit zero from missing amount. Unverified status always review-required, no official classification approval, keep ACK and escalation, allow correction/rejection. No new tax rules or official determination; tests direct and canonical dispatcher, evidence/replay/tenant/stale review and prior A12–A19 regression; test actual MD56 pure UI validator on normal outputs and future refusal. No shared routes/UI or dispatcher edits, migrations, user-local drive, deployment, rerun or protected refs.