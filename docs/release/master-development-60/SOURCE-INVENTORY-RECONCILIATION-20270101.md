# TaxGuard source inventory and integration reconciliation — 2027-01-01

**Review only. Staging and production remain NO-GO.** No protected branch, database, migration execution, credentials, live filing, or production deployment is changed or approved.

## Reconciled inventory

All counts exclude Git tree/directory entries; they count tracked leaf paths at pinned commit SHAs. A rename is represented as one added and one removed path. Changed-file counts are not feature completion.

| Pinned snapshot | Tracked files | Directories (not files) |
|---|---:|---:|
| main `2a63192bdf294de1d1508c0b366cffff1d3fdf93` | 2,002 | 166 |
| Claude MR60 initial `3f715bd7229cec1a405a38994fb5ec6792507596` | 3,297 | 218 |
| Antigravity MR60 `bbb6bf825dd52b26bd200e410525e7a2f206d4c2` | 3,267 | 215 |
| Claude MR60 updated `9c9d1dd78bcef0ee28032961f16f95aa4ef43872` | 3,302 | (not counted in the file total) |

The earlier 2,168 main paths included 166 directories and was not comparable to the MR60 file-only count. Initial MR60 added 1,300 paths, removed 5 and modified 518 (net +1,295; 597 commits ahead, none behind). Updated MR60 added 1,305, removed 5 and modified 518 (net +1,300; 605 ahead, none behind). The five removed paths are legacy tracked PostgreSQL data-directory entries; they must not be restored. The GitHub compare endpoint returned only 300 path records; complete untruncated recursive trees were used instead.

## Integration decisions

The latest Claude MR60 commit became the base after the branch advanced eight commits during reconciliation. It includes A28 and A29, including additional recorded-fact controls and newer case/review changes; no obsolete A28/A29 files replace it.

| Source | Candidate disposition |
|---|---|
| Claude `9c9d1dd7` | Exact parent: preserve all existing files, including the newer A28/A29 handlers and tests. |
| A30 `0f4278b811599f30a4916136fadac2878614dd1b` | Three-way reconciliation of mapping input, handler, dispatcher authority checks and tests; exact added source/evidence files. Original push CI run 53114756500 passed. |
| A31 `4b44f239fcebf869ba66f4784a3361f3fb4267d6` | Three-way reconciliation of diagnostic input, handler and tests; exact new source/evidence files. Original push CI run 53120695963 was in progress when checked; not claimed as accepted. |
| Antigravity review PR #142 `26fa48bc81aed88a0e9d1e502f461404d736a22e` | Port only the narrowly applicable A19 readiness wait for two rows, retaining the latest Claude assertions. The alternative DB test belongs to a different unadopted proposal. |
| A09 PR #140 | Already present in the Claude MR60 synchronization report; do not replace the newer provider journey. |
| Antigravity MR60 | No wholesale merge. Preserve its branches and retain the Claude migration/authority design pending separate reconciliation. |

The shared-field and import conflicts were resolved additively. A static function-boundary comparison confirmed all latest Claude tax-preparation handlers were unchanged except A30/A31; both reconciled handler bodies match the respective reviewed source branches exactly. A30 dispatcher changes were reviewed separately. No migration file or release-control configuration is changed in this candidate.

## Remaining Antigravity conflicts

Thirteen overlapping divergent paths (both sides changed relative to MR57 `57c47044f279711078a56f0c68fb2307247caf05`) were identified. They are not equivalent to thirteen textual Git merge conflicts. They include function-access inventory, six migration execution/review manifests, canonical JSON traceability, workforce UI, cutover, provider journey and browser tests, and the A17 view. A19 is reconciled narrowly; the others require semantic review, not a wholesale overwrite.

Two exact proposed migration-version collisions:
- `20270101090000`: Claude profile changes vs. Antigravity profile amendments.
- `20270101100000`: Claude ledger evidence vs. Antigravity case exceptions/resolutions.

The Antigravity legal-hold/archive variant also requires policy and authority reconciliation, even though its proposal number does not collide. Do not mix proposal sets or regenerate approval manifests until those designs are separately resolved. Keep `OWNER_APPROVED_PROPOSALS` unchanged and empty.

## Reproducible guard

Run from a complete Git clone:

```sh
node scripts/source-inventory.mjs main claude/master-development-60.0
node scripts/source-inventory.mjs claude/master-development-60.0 antigravity/master-development-60.0
node --test scripts/source-inventory.test.mjs
```

The guard pins commit IDs, counts files consistently, identifies divergent path edits and proposed migration-number collisions without checkout or writes. The synthetic Git-history test passed locally. Full repository CI/typecheck and PostgreSQL/browser acceptance on the candidate remain mandatory. The repository was accessed via the GitHub connector; a complete authenticated local checkout was unavailable, so no full suite is claimed here.

## Approval boundary

Do not merge or deploy this candidate merely because of a larger file count or green development tests. Current MR60 reports 198/230 built, 168/230 locally verified, and 0/230 hosted accepted; its reported latest local validation is 8,072 tests passing, 0 failing, 1 skipped at `2536b628`. The updated head and the combined candidate need their own exact-head CI. Owner decisions remain required for the official database, credential incident resolution, migration application/rollback, CPA rule approval and staging/production acceptance. A39 remains reserved.
