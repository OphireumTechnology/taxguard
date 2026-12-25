# 17. Release authorization checklist (MR41)

For the owner. Nothing here was done or assumed. Each line needs its own answer.

| # | Decision | Read first | Answer |
| --- | --- | --- | --- |
| 1 | **Revoke both exposed Google keys** (most urgent) | Report 4 | |
| 2 | Merge 125, then 126, then 127 | Report 12 | |
| 3 | Require at least one approving review on main | Report 13 | |
| 4 | D13: which database holds the official records. We recommend Supabase | `docs/release/mr40/04-database-architecture-decision.md` | A ☐ B ☐ C ☐ |
| 5 | How clients register (R17) | `docs/release/mr39/12-owner-approval-package.md` | |
| 6 | Create and pay for staging; allow migrations there | Report 15 | |
| 7 | Name the CPA who checks the 2025 rules | Report 5 | |
| 8 | Name the independent reviewer and the outside security tester | Report 3 | |
| 9 | Choose the providers | Report 8 | |
| 10 | Second website `/public-v2`: keep, connect or remove (R21) | Report 6 | |
| 11 | May managers and bookkeepers read the forms library (R22)? | Report 14 | |
| 12 | May we delete seven unused old screens (R24)? | Report 14 | |
| 13 | Compliance wording on the pages (R25), with counsel | `docs/development/compliance-claims-review.md` | |
| 14 | Retention, legal hold and consent (R11), with counsel | Report 14 | |
| 15 | Turn on Dependabot and code scanning | Report 3 | |
| 16 | Production release | Report 18 | Not before every gate passes |

Name: ____________ Date: ____________
