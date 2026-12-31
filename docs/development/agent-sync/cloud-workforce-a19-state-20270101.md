# Cloud workforce A19 — scoped intent (2027-01-01)

Protocol read/acknowledged at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. Baseline `a6ebf0a1a1f3b241549511c38ca3470798083d35` (A18); target `review/a19-state-jurisdiction-evidence-20270101`; intent expires at this checkpoint. Design read at A10 branch commit `82d7b1b6abf7b323d672f80c22952188c8cad657`: A19 verified jurisdiction facts and approved state rules; reviewable treatment proposal. Tax-engine foundation says official rule use blocked. Do not add law or claim approved state rules.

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
- `review/a18-federal-fact-evidence-20270101`: `a6ebf0a1a1f3b241549511c38ca3470798083d35` (+859/-0)
Claude MD56 acknowledged and published; MD57 remains local-report only, acknowledged A17; no A18 acknowledgement yet. Antigravity MD58 Batch 3 handoff unchanged, acknowledges A16, not MD56. No A19-specific review branch; actual A19 handler read on cloud baseline, Claude MD56 and Antigravity MD58. Claude and AG use aggregate state_adjustments and jurisdiction_checks; cloud uses per-line evidence-linked proposals/checklist. Claude's existing UI StateChecklist verifies jurisdiction_checks, state_rules_verified and filing_obligation_determined, exact standard review_items; it accepts aggregate payload. Preserve both contracts without editing shared UI. PRs #118,130,134–137 changed filenames checked: #134 and #137 historically touch shared batch and harness; no A19 evidence-link slice in MD56. Antigravity phase3->MD58 four commits, workforce UI adapter only. Claude MR50->MD56 32 commits, A19 direct code compared. A10 original, claim and #118 exact heads no push/PR runs, Claude MD56 runs 53026941485/53026950424 success (integrated synthetic browser evidence, not exact A10 or live acceptance). No integration/merge or PR changes.

Scope only `src/server/ai/workforce/batches/batch3TaxPreparation.ts` A19 handler/spec and `src/tests/a19StateAdjustments.test.ts`. Support explicit row and legacy aggregate inputs, distinguish absent from zero, refuse double-counting/mixed formats for one jurisdiction, validate bounded source and adjustment evidence against selected authorized documents, emit state-specific facts/adjustment pins and missing evidence. Preserve cloud checklist and proposals fields; add compatible MD56 jurisdiction_checks, with unchanged exact checklist vocabulary. State applicability and tax position stay unverified; always review required, acknowledge/reject/correct only; reuse dispatcher scope, evidence and replay. Test direct plus dispatcher, tenant/stale/retry and A12–A18 regression. No tax rules, shared contracts, routes, UI, migrations, user-local drives, deployment, manual rerun or protected ref changes.

## Result — published A19 checkpoint

Code/tests committed atomically at `afdc2c1cb4b5173f16e0e6b9e17125c2c6418c1c`; parent intent `17659ca2810c084f33263ecdcb0005a544a62bca`; baseline `a6ebf0a1a1f3b241549511c38ca3470798083d35`. Every listed ref and contributor handoff head was refreshed without movement immediately before publication. Remote retrieval matched the exact tested source and tests byte-for-byte. Compare to baseline shows only this handoff and two scoped files.

### Contract

- Detailed rows keep adjustment_id, state, kind, amount_cents and selected authorized source_id; emit server-resolved document/version/hash pins. Preserve gross overflow, duplicate ID, foreign document and unrelated jurisdiction refusals. Bound lists and reject sparse arrays.
- Accept MD56/AG aggregate `{state, additions_cents, subtractions_cents, evidence_source_ids?}` as a separate aggregate proposal. Explicit zero differs from absent. Reject duplicates, mixed-field rows and aggregate-plus-detail in the same jurisdiction; allow different formats across disjoint jurisdictions. Unlinked legacy aggregates remain review-required, not verified.
- Optional `jurisdiction_evidence` list of `{state, residency_source_ids?, income_source_ids?}` links only selected authorized documents to claimed facts. Reject duplicate states, malformed/foreign/unclaimed links, bound and deduplicate lists; expose per-state fact/adjustment pins and missing gaps. Findings cite linked documents only. Distinguish missing income-source list from explicit empty list.
- Retain cloud checklist/proposals/filing_determined, add aggregate_proposals and compatible MD56 jurisdiction_checks (same validated totals, exact expected review_items, nullable absent amounts). Legacy checklist zero placeholders marked adjustments_supplied false. No tax rules or official determination.
- Always REVIEW_REQUIRED, state_rules_verified/filing_obligation_determined/filing_determined/facts_verified/position_approved false, return_use BLOCKED. ACKNOWLEDGE/REJECT_PROPOSAL/RETURN_FOR_CORRECTION only; canonical dispatcher rejects legacy advertised approval. Existing scope, advisory, evidence/review pins, retries, audit/storage interfaces reused. No shared dispatcher, API or UI edits.

### Tests and evidence

- Isolated cloud scratch, Node v24 native node:test runner, minimal Vitest test-export shim and extension resolver, 93 fetched source/test files (one type-only directory not materialized); synthetic in-memory recording store. No user-local drive.
- Red on baseline with expanded test: 5 pass / 7 fail; green: 88/88 across A12 8, A13 12, A14 11, A15 9, A16 12, A17 12, A18 12, A19 12. Seven new tests, five original unchanged. Direct and production dispatcher code: exact pins, both adjustment formats, malformed/mixed refusal, zero vs missing, tenant assignment, stale pin/replay, independent correction, legacy approval refusal.
- Command: `node --experimental-transform-types --disable-warning=ExperimentalWarning --import ./register.mjs --test src/tests/a19StateAdjustments.test.ts src/tests/a18FederalDeduction.test.ts src/tests/a17ResearchScope.test.ts src/tests/a16BridgeEvidence.test.ts src/tests/a15StatementComparisons.test.ts src/tests/a14JournalEvidence.test.ts src/tests/a13RowMatching.test.ts src/tests/a12BookkeepingIntegrity.test.ts`.
- Separate scratch-only compatibility execution: extracted unchanged actual MD56 `stateRows` validator from `src/components/workspace/CaseAiWorkforcePanel.tsx` at `60116e8bc079256154337ef71666e659b4123101`, ran with A19 output; 4/4 pass (aggregate and null amount, detailed row, unresolved residency, empty states). Not a React/browser/API-transport test; committed tests assert exact projection too.
- SHA-256 handler `133e8c58c42986d43a8ade8cd9d82127e668888365929a09c546d949522f9b6d`; test `28be34afc915d6b6459d5c2c8b69b92000cf9b12735f93e75ae18fa22a118c14`.
- Full Vitest, repository typecheck/build, real DB/RPC, API/browser not run for A19. Exact-head push/PR runs absent when checked. Claude MD56 CI 53026941485/53026950424 green (each previously verified 9/9 with synthetic workforce browser including A10 intercepted route and recording store); A10 original, claim and PR118 exact heads again no push/PR runs. Antigravity MD58 Batch 3 run 53020212301 previously verified 9/9 separate head. No hosted A19 or live acceptance.

### Handoff

Claude: acknowledge A18/A19 exact checkpoints and adapt A19 onto your approved future integration, preserving StateChecklist and distinct A17 authority_versions. Antigravity: MD56 StateChecklist exists; avoid duplicate view, surface new evidence/missing gaps and blocked approval only after handoff. MD57 remains local report; Antigravity handoff still predates MD56. A20 next subject to refreshed scope. A39 owner reservation preserved. Official DB, CPA-approved rules, owner-approved integration and exact hosted acceptance remain blockers. No protected changes, manual reruns, merges, deployments, secrets, production settings, migrations or user-local drive access. PARTIAL SYNC / NO-GO.
