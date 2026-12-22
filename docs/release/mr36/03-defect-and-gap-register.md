# 3. Defect and gap register (MR36)

Continues `docs/release/mr33/defect-register.md` (D1–D36) and the MR35 register (D37).

## Fixed

| ID | Severity | Defect and root cause | Commit | Regression test |
| --- | --- | --- | --- | --- |
| D38 | High | The administrator sign-in page was replaced by the loading screen during sign-in. The authenticator step and every error were lost, and some failures left the loading screen up | `93b3b153` | Super administrator suite: 27 of 30 failed before (some tests were also moved off retired routes), all pass now |
| D39 | Medium | 21 questionnaire rows were clickable `div`s, so the checkboxes had no accessible name | `d42f47bf` | `taxQuestionnaireAccessibility.test.tsx`: failed before |
| D40 | Medium | The route guard sent super administrators away from `/staff/account-security`, the only page with their own sessions | `ea4cb53b` | Super administrator suite: failed before; session sign-out on real PostgreSQL |
| O1 | Low | The lazily loaded staff sign-in page put its address back after the redirect | `17eddc53` | `staffLoginUrlOwnership.test.tsx`, `staff-login-redirect.e2e.test.ts` |
| O2 | Low | The client sign-in and registration pages had the same pattern | `321bb313` | Same unit file: failed before |

## Open

| # | Severity | Gap | Who | What closes it |
| --- | --- | --- | --- | --- |
| 1 | **High** | Two Google API keys are public in Git history; alerts open since 2026-09-27 | Owner | Revoke both keys in Google Cloud, check their usage, then close the alerts |
| 2 | High | No database proposal is approved: 17 route groups stay closed in production | Owner | Approve proposals in batches, staging first |
| 3 | High | D13, the authoritative schema | Owner | Decision on report 4 |
| 4 | High | No canonical functions for filing, acknowledgment, notices, renewal and rollover | Engineering, after 3 | Report 4, design contracts |
| 5 | High | The staff access API (invitations, MFA recovery, sessions) is development-only and has no production route | Owner, engineering | Integration review, then a cut-over entry |
| 6 | High | No staging environment, no provider, no outside security test | Owner | Reports 11, 13, 16 |
| 7 | High | 2025 tax figures not confirmed | CPA | Signed review |
| 8 | **High** | Of 116 migration proposals only 9 have a rollback script. 87 describe the rollback in a comment and 20 say nothing. The MR35 plan wrongly said that every proposal has one | Engineering | Write and rehearse the rollback of each batch before it is proposed for staging |
| 9 | Medium | The super administrator API is not released in production; its inspection audit is memory-only (500 entries) | Owner, engineering | Decide whether to release it; durable audit needs a schema proposal |
| 10 | Medium | No function changes a member's role | Owner, engineering | Decide the rule (who approves), then a proposal |
| 11 | Medium | Dependabot is off and there is no code scanning | Owner | Turn both on in the repository settings |
| 12 | Medium | `taxguard_assign_staff` trusts its caller's authority and writes no audit entry. Only the server role can call it, and the durable path uses `taxguard_practice_assign` | Engineering | Retire it with the legacy route |
| 13 | Medium | No circuit breaker for providers | Engineering | Build it with the first commissioned provider |
| 14 | Medium | Retention, legal hold and consent policy | Owner, counsel | Policy |
| 15 | Low | A legacy local route lets an administrator suspend a super administrator if another is active. It answers 410 in durable mode | Engineering | Remove with the local application |
| 16 | Low | A production server reports development-only settings but still starts | Owner | Decide whether it should refuse |
| 17 | Low | Two manual workflows use actions on Node 20 | Engineering | Upgrade when a run can be checked (report 14) |
| 18 | Low | The browser runner accepts only a local server | Engineering | Staging runner, once staging exists |
