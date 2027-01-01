# 21. What blocks a release

| Order | Blocker | Blocks | Who |
| --- | --- | --- | --- |
| 1 | Two exposed Google keys (R1) | Staging, production | Owner |
| 2 | D13, the database design (R2) | Staging, production | Owner |
| 3 | No migration approved: 20 route groups and staff access closed (R3, R5, R13) | Staging, production | Owner |
| 4 | No staging, no provider (R6) | Staging, production | Owner |
| 5 | No functions for tax office letters, renewal and the new year in this version; filing stays closed (R4) | Production | Engineering; the filing part after D13 |
| 6 | Tax rules for 2025 not confirmed, none for 2026 (R7, R30) | Production | CPA |
| 7 | No security test by an outside person (R6) | Production | Owner |
| 8 | Policies: storage, consent, registration, wording (R11, R17, R25) | Production | Owner, counsel |
| 9 | 125, 126 and 127 not reviewed and merged (R14, R18) | Staging, production | Owner, a second person |

Only number 5 is work for us. Tax office letters, renewal and the new year are being built in MR48 and are not part of this version. All others need a decision or a person from outside.
