# 11. Pull request reconciliation (MR35)

**No pull request was closed, merged, commented on or changed.**

- Inventory: `gh pr list --repo OphireumTechnology/taxguard --state open --limit 200 --json number,title,isDraft,headRefName,updatedAt,mergeable`, run on 2026-12-22.
- Result: 56 open pull requests. One is #125, this integration. The other 55 are unchanged since the MR34 classification on 2026-12-21; no open pull request was updated after 2026-12-21.
- Mergeability is GitHub's own field: 38 CONFLICTING and 18 MERGEABLE.
- Per-PR commit evidence (from `git rev-list`, `git cherry` and `git merge-tree`) is in `docs/release/mr34/pull-request-reconciliation.md`. This report maps that evidence onto the MR35 categories.

| Category | Pull requests | Basis |
| --- | --- | --- |
| Ready for review | 67 | Mergeable. `scripts/verify-production.mjs` should be reviewed against `release:readiness` before it is adopted |
| Already integrated | 95, 107, 108, 115, 118, 123, 124 | 0 commits not in the integration result |
| Superseded | 24–34, 64, 92, 96, 103, 109, 110, 111, 113, 114, 117 | Reworked equivalents are in, with file-by-file evidence in MR34 |
| Superseded by later work (obsolete) | 6, 51, 52, 62, 70, 71, 99, 100, 106 | The problem they fix no longer exists. For example, the typecheck passes without 51 and 52, and the `browser` CI job replaces 106 |
| Requires conflict resolution | 50, 53, 54, 57, 58, 63, 73, 74, 81, 83, 101 (conflicting on GitHub) | Most of these are also in the rows below; resolving a conflict does not settle the decision |
| Requires additional development | 23, 121 | 23: rewrite the CI path-filter test for the current workflow. 121: rewrite the CI-status document from the current #125 results |
| Security-sensitive | 53, 81, 83, 101 | 53: session and authentication client services. 81: administrator recovery handling. 83: a new file under `supabase/migrations`. 101: fail-closed registration probes. Each needs review against current code by someone other than its author |
| Requires owner approval | 7, 47, 49, 50, 63, 72 (deployment rules against the manual exact-commit release decision); 54, 57, 58 (design and branding); 73, 74 (intellectual property records, with counsel); 83 (migration) | These are not engineering decisions |

Each PR has one primary category, except where a row says otherwise. In summary: 1 ready for review, 7 already integrated, 30 superseded (21 reworked, 9 obsolete), 2 needing more development, 3 security-sensitive (53, 81, 101) and 12 needing owner approval, which includes the security-sensitive 83. That makes 55. The conflict-resolution row lists GitHub state only and does not count toward the total.

## Requested decisions

1. Close the 37 already-integrated or superseded pull requests (7 + 30). They need the owner's approval before closing.
2. Decide on the 12 that need owner approval.
3. Assign reviewers for the 4 security-sensitive pull requests.
