# 9. The 18 workflow stages (MR36)

No stage has been verified on a hosted system. No filing, signature or acknowledgment was simulated as real.

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 06.01 | 01 Onboard | PARTIALLY IMPLEMENTED | Gate verified; hosted identity and consent policy missing |
| 06.02 | 02 Collect | PARTIALLY IMPLEMENTED | Gate verified; scanner and private storage not commissioned |
| 06.03 | 03 Validate | PARTIALLY IMPLEMENTED | Gate verified; OCR not commissioned |
| 06.04 | 04 Record | PARTIALLY IMPLEMENTED | Gate verified; extraction-to-fact adapter incomplete |
| 06.05 | 05 Reconcile | COMPLETE AND VERIFIED | Second person finalizes |
| 06.06 | 06 Review | COMPLETE AND VERIFIED | Reviewer is never the preparer |
| 06.07 | 07 Report | PARTIALLY IMPLEMENTED | Statements verified; no stored report history |
| 06.08 | 08 Plan | PARTIALLY IMPLEMENTED | Review gate verified; advisory policy not approved |
| 06.09 | 09 Prepare | BLOCKED BY PROFESSIONAL APPROVAL | 2025 Form 1040 only; figures need a CPA |
| 06.10 | 10 Approve | COMPLETE AND VERIFIED | Sealed and immutable |
| 06.11 | 11 Sign | BLOCKED BY PROVIDER | Fails closed |
| 06.12 | 12 File | BLOCKED BY PROVIDER | Fails closed |
| 06.13 | 13 Government feedback | BLOCKED BY PROVIDER | Fails closed; nothing fabricated |
| 06.14 | 14 Resolve | BLOCKED BY ARCHITECTURAL APPROVAL | Rule only; no canonical notice table |
| 06.15 | 15 Monitor | PARTIALLY IMPLEMENTED | Rule verified; unreachable behind stage 12 |
| 06.16 | 16 Archive | BLOCKED BY PROFESSIONAL APPROVAL | Closed; no custody authority or retention policy |
| 06.17 | 17 Renew | BLOCKED BY ARCHITECTURAL APPROVAL | Verified in isolation in the local application |
| 06.18 | 18 Repeat | BLOCKED BY ARCHITECTURAL APPROVAL | Same |

"Gate" means the stored evidence the application demands before a case may leave the stage. The gates and professional controls are listed in `docs/release/mr33/verification-matrices.md` and did not change.

Stages 11–18 form a chain: 12 needs 11, 13 and 14 need 12, and 15–18 follow. One commissioned signature provider and one filing provider open most of it. Stages 14, 17 and 18 also need the functions in report 4.
