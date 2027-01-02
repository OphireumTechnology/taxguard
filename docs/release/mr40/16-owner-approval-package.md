# 16. Decisions for the owner (MR40)

Nothing below was done or assumed. Each line needs its own answer.

| # | Decision | Where | Answer |
| --- | --- | --- | --- |
| 1 | **Revoke the two exposed Google keys** (most urgent) | Restricted package; `03-security-incident-remediation.md` | |
| 2 | D13: which database holds the official records. We recommend Supabase | `04-database-architecture-decision.md` | A ☐ B ☐ C ☐ |
| 3 | R17: how clients register: themselves (today), by invitation, or with approval | `docs/release/mr39/12-owner-approval-package.md` | |
| 4 | Merge 125, then 126, then 127 | `14-pr-integration-assessment.md` | |
| 5 | Require at least one approving review on main | `14-pr-integration-assessment.md` | |
| 6 | Create and pay for staging | `10-staging-commissioning-report.md` | |
| 7 | Allow the migration proposals on staging, in batches | `09-migration-and-rollback-verification.md` | |
| 8 | Which CPA checks the 2025 rules | `15-cpa-validation-package.md` | |
| 9 | Who does the independent review and the outside security test | `12-security-assessment-report.md` | |
| 10 | Which providers to contract | `08-provider-integration-verification.md` | |
| 11 | Who may change roles and invite administrators | `docs/release/mr38/07-role-change-approval-matrix.md` | |
| 12 | Retention, legal hold and consent, with counsel | R11 | |
| 13 | May two reconciliations be open for one account? Today they may | | |
| 14 | Store security events in production | Setting `TAXGUARD_SECURITY_EVENTS` | |
| 15 | Turn on Dependabot and code scanning | Repository settings | |
| 16 | Names and duties for 48 AI agents | `07-ai-agent-governance-audit.md` | |
| 17 | Is 600 requests a minute for each person right? | `11-performance-and-resilience-report.md` | |
| 18 | Production release | `18-final-go-no-go-decision.md` | Not before every gate passes |

## Open gaps

| Id | Priority | Gap | Waits for |
| --- | --- | --- | --- |
| R1 | P0 | Two Google API keys are public in Git history | Owner |
| R2 | P1 | D13: authoritative database not decided | Owner |
| R3 | P1 | 20 production route groups closed | Owner |
| R4 | P1 | No production functions for filing, acknowledgment, notices, renewal and rollover | Engineering, after the owner |
| R5 | P1 | Staff access API is closed in production | Owner |
| R6 | P1 | No staging, no provider, no outside security test | Owner |
| R7 | P1 | 2025 tax figures not confirmed | CPA |
| R8 | P2 | Super administrator console is closed in production | Owner |
| R9 | P2 | No function changes a member role | Owner |
| R10 | P2 | Dependabot and code scanning are off | Owner |
| R11 | P2 | Retention, legal hold and consent policy missing | Owner and counsel |
| R12 | P2 | Recording a reviewed extraction as a fact has no button and no production function | Engineering, after the owner |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | Owner |
| R14 | P3 | A production server with development settings still starts | Owner |
| R15 | P3 | The browser test runner accepts only a local server | Owner, then engineering |
| R16 | P3 | Calendar sync is not connected (split out of D52) | Owner, then engineering |
| R17 | P2 | Clients can register without an invitation | Owner |
| R18 | P2 | The main branch needs no approving review before a merge | Owner |
| R19 | P3 | 144 foreign keys have no index of their own | Engineering, after staging |
| R20 | P3 | The request limit for each person counts in each process | Owner, then engineering |

Full list with action and acceptance rule: `gap-register.csv`.

Name: ____________ Date: ____________
