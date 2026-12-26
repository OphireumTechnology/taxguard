# 16. Requirements traceability matrix

22 requirements of MR44: verified locally: 15, blocked: outside person or provider: 3, blocked: owner: 4.

| Nr | Requirement | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 01 | MR43 finished; failed, skipped and interrupted kept apart; reports of MR41 to MR43 written | Verified locally | Report 2; `docs/release/mr41`, `mr42`, `mr43` |
| 01.4 | The result of MR42 stays 34 of 35 | Verified locally | Report 2 |
| 02 | D91 to D98 checked again | Verified locally | Report 3. Four were incomplete and led to new repairs |
| 03 | Clients never mixed on the screen | Verified locally | Report 4; all reachable screens that load data for a client were read |
| 03.2 | Server decides access without the screen | Verified locally | Report 4: 17,952 forbidden requests, 0 answered wrongly |
| 04.1 | Shared calculation, approval, records, simultaneous use | Verified locally | Report 5; development server |
| 04.2 | Tax rules, forms and states | Blocked: outside person or provider | Needs a CPA (R7). Company returns have no production function |
| 05 | Every production change has a record | Verified locally | Report 6; `database-function-inventory.csv` |
| 05.2 | New migration and its rollback reviewed | Verified locally | Report 8; disposable database only |
| 06 | Functions without evidence | Verified locally | Report 7. Unverified: None |
| 07 | 125, 126 and 127 together | Verified locally | Report 10; local branch, not pushed |
| 08.1 | Stages 1 to 8 and six portals | Verified locally | Report 9; local, synthetic data |
| 08.2 | Stages 9 to 18 in production | Blocked: owner | Closed on purpose: D13, tax rules, providers |
| 09.1 | Exposed Google keys | Blocked: owner | Report 11. **Open** |
| 09.2 | Real providers | Blocked: outside person or provider | Report 12. None is connected |
| 10 | Everything on drive D | Verified locally | Report 13, with the exceptions |
| 11 | Verify command survives interruptions | Verified locally | Report 14 |
| 12 | Last complete check on the final code | Verified locally | Reports 1 and 10 |
| 13 | 18 reports | Verified locally | docs/release/mr44 |
| 13.2 | Independent review and outside security test | Blocked: outside person or provider | Nobody is appointed (R6) |
| 14 | Staging release | Blocked: owner | Report 18: NO-GO |
| 15 | Production release | Blocked: owner | Report 18: NO-GO |

"Verified locally" means a repeatable check on the tested code, with synthetic data. The complete product list with 230 requirements is `docs/taxguard-master-traceability.json`. As a file: `requirements-traceability.csv`.
