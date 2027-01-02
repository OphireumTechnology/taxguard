# TaxGuard Master Development 63.0 — integration and traceability recovery candidate

Review only. No production application, legal approval, credential rotation, release or merge authorization.

## Provenance and decisions

- Claude PR #141 pinned at `9180d38d069d11b7ba6e10ffc17f3265d0bd01da` as the first-parent code baseline.
- MR62 PR #144 pinned at `300cf2dfa39b7ff9a7bb012d7df9dbf46a355fdf` provides the three review-only durable proposals, their routes/tests and migration dependencies, and the corrected concurrent verification test.
- Latest Claude A32/A33 UI, explicit null risk-score contract, repeated-requests proposal and its tests are preserved. Missing risk evidence is not zero risk.
- The Antigravity branch's historical competing version IDs 20270101090000 and 20270101100000 are not imported. The selected combined migration plan has unique effective versions. Do not later import competing SQL under the same version without a reviewed remap.

## Repairs

- Track the exact eligible committed Markdown and SQL inventory, independent of the report; reject missing, duplicate, unexpected, stale byte/hash/heading entries and missing canonical requirement IDs.
- Recalculate and verify the eight evidence dimensions against canonical requirements, route classifications and migration metadata. Does not change completion or acceptance status.
- CI rejects tracked PostgreSQL runtime/WAL paths by filename only, including force-added files. No file content accessed. Previous public history and credential incident still require owner-led assessment.
- Case resolutions require existing latest verified/clean documents scoped to the tenant, client, case, engagement and tax year and retain version/hash snapshots. Resolving requires evidence and revalidation, maker-checker and live reviewer/manager authority. All three creation RPCs serialize identical idempotency claims and reauthorize after waiting.
- Monitoring rechecks case authority after row locks; closed cases cannot create or update items. Integration stays gated; no owner-approved cutover is added.
- Regenerate migration composition, staging review and production version-map artifacts from the complete pinned SQL set. The forward and rollback proposals remain review-only.

## Bounded validation

- 11/11 independent Node guard regression checks with synthetic filesystem/Git fixtures.
- 21/21 isolated PGlite assertions/checks using synthetic prerequisite tables and authority stubs (not an independent production-schema authorization test); actual three proposal SQL scripts executed.
- The repository's offline migration audit composed 165 SQL files and evaluated replay behavior (14 core, 150 proposals, one separate draft) under both default-grant modes with PGlite 0.5.15 from the pinned lockfile. Regenerated the full catalog; no external database accessed.
- New full-repository PostgreSQL regression tests for concurrent retry, malformed/invalid evidence, reviewer permissions and stale evidence require hosted CI. The full fresh Git clone failed during transfer; full TypeScript/build/Vitest/real PostgreSQL/Edge/browser suites are not independently certified at this checkpoint.
- No changes to historical evidence claims, acceptance flags, or production approval lists.

## Unresolved domain ownership and external gates

The three proposals are retained as isolated, uncommissioned work-item slices. Canonical case exceptions and official notices remain authoritative for filing/notice gates; deadlines/task schedules remain authoritative for due dates; the document vault and communication/payment/signature services remain authoritative for their respective actions. A work-item status must not certify a completed filing, payment, signature, notice transmission or vault upload. Owner must approve a canonical linkage/transition and transactional reconciliation design before commission; the existing gate does not infer authority from these new tables.

The 32 partly built or absent canonical requirements remain individually classified in `remaining-requirements.json`. No CPA/EA tax approval, external provider access, legal policy, invented role or agent A39 definition is supplied by this candidate. All 230 acceptance rows remain unaccepted. Before acceptance: complete hosted CI, independent browser and review tests, decide canonical ownership, investigate the historical tracked database files and previously reported credential incident, obtain professional/regulatory and owner decisions, and commission only under a separate authorized plan.
