# 12. Decisions for the owner (MR39)

Nothing below was done or assumed. Each line needs its own answer.

| # | Decision | Where | Answer |
| --- | --- | --- | --- |
| 1 | **Revoke the two exposed Google keys** (most urgent) | Restricted package on the owner's computer | |
| 2 | D13: which database holds the official records | Below | |
| 3 | R17: how clients register | Below | |
| 4 | Merge 125, then 126, then 127 | `01-executive-completion-report.md` | |
| 5 | Create a staging database and host | `14-staging-deployment-recovery-runbook.md` | |
| 6 | Allow the migration proposals on staging, in batches | `07-migration-rollback-evidence.md` | |
| 7 | Store security events in production | `08-security-acceptance.md` | |
| 8 | Who may change roles and invite administrators | `docs/release/mr38/07-role-change-approval-matrix.md` | |
| 9 | May two reconciliations be open for one account at the same time? Today they may | `06-database-verification.md` | |
| 10 | Which providers to contract | `11-provider-readiness.md` | |
| 11 | Which CPA reviews the 2025 figures | R7 | |
| 12 | Retention, legal hold and consent, with counsel | R11 | |
| 13 | Who does the independent review and the outside test | `13-independent-review-checklist.md` | |
| 14 | Names and duties for 48 AI agents | `09-ai-agent-governance.md` | |
| 15 | Production release | `15-go-no-go.md` | Not before every gate passes |

## D13: the official database

| | A. Supabase (recommended) | B. The local schema | C. Both |
| --- | --- | --- | --- |
| Today | Production uses only this | Development only | Two copies of the same facts |
| Protection between clients | Enforced and tested in the database | Would have to be written | Only half protected |
| Missing work | Functions for filing, government answers, renewal and yearly rollover | All rules, history and separation | All of A, plus keeping both equal |
| Moving data | None; the local data is synthetic | Everything in the hosted project | Continuous |
| Going back | Each change only adds, and has a rehearsed rollback | Hard once data has moved | Hard |

The form with the other two D13 questions, `taxguard_users` and job applications, is `docs/release/mr38/03-d13-owner-decision-form.md`.

**Decision:** ☐ A ☐ B ☐ C

## R17: how clients register

Two earlier owner statements differ, so **nothing was changed: self-registration stays as approved on 2026-10-18.**

| | A. Self-registration (today) | B. Invitation only | C. Self-registration, then approval |
| --- | --- | --- | --- |
| What a new client does | Registers and confirms the email address | Opens a link sent by the practice | Registers, then waits for the practice |
| Unwanted accounts | Possible, but they see only their own empty account | Not possible | Possible, but closed until approved |
| Work for the practice | None | One invitation per client | One approval per client |
| To build | Nothing | Client invitations with expiry and withdrawal, a screen, and refusal of other registrations | A waiting state and an approval list |
| Tests | Exist | New browser and database tests | New browser and database tests |

Staff and administrators need an invitation in every case.

**Decision:** ☐ A ☐ B ☐ C

Name: ____________ Date: ____________
