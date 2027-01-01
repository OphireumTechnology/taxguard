# 15. Pull request reconciliation (MR36)

**No pull request was closed, merged or commented on.**

56 are open: #125 and 55 others. None of the 55 changed since the MR35 review (the latest update was on 2026-12-18), so the classification still holds. GitHub reports 38 as conflicting and 18 as mergeable.

| Group | Count | Pull requests |
| --- | --- | --- |
| Ready for review | 1 | 67 |
| Already in the integration branch | 7 | 95, 107, 108, 115, 118, 123, 124 |
| Superseded | 30 | 6, 24–34, 51, 52, 62, 64, 70, 71, 92, 96, 99, 100, 103, 106, 109, 110, 111, 113, 114, 117 |
| Needs more work | 2 | 23, 121 |
| Security-sensitive | 3 | 53, 81, 101 |
| Needs the owner's approval | 12 | 7, 47, 49, 50, 54, 57, 58, 63, 72, 73, 74, 83 |
| **Total** | **55** | |

Nothing was taken over from these in MR36. The reasons per pull request are in `docs/release/mr35/11-pull-request-reconciliation.md`.

## Decisions for the owner

1. Close the 37 that are already integrated or superseded.
2. Decide the 12 that need approval.
3. Name a reviewer other than the author for 53, 81, 83 and 101.
