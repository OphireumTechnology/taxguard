# 8. Stages 01 to 18 verification report (MR43)

**Stages 1 to 8 work locally. Stages 9 to 18 are closed in production on purpose**, and the portal says so without inventing figures.

| Stage | Name | Needed to finish it | Who | State |
| --- | --- | --- | --- | --- |
| 01 | Onboard | Client profile and an active engagement for the year | System check | Verified complete |
| 02 | Collect | Documents received or waived, kept in private storage | Reviewer confirms both points | Verified complete |
| 03 | Validate | Documents checked; differences recorded or solved | Reviewer confirms both points | Verified complete |
| 04 | Record | Entries recorded for the year | System check | Verified complete |
| 05 | Reconcile | Accounts reconciled | System check | Verified complete |
| 06 | Review | Work papers checked; no entry waits for review | Reviewer, never the preparer | Verified complete |
| 07 | Report | Reports checked for release | Reviewer | Verified complete |
| 08 | Plan | Planning points written down | Reviewer | Verified complete |
| 09 | Prepare Taxes | Approved tax rules | Blocked: CPA (R7) | Blocked by owner approval |
| 10 | Approve | Approved return, current calculation | Blocked: stage 9 | Blocked by owner approval |
| 11 | Sign | Signature provider | Blocked: provider | Blocked by external dependency |
| 12 | File | IRS authorization, transmitter | Blocked: authorization | Blocked by external dependency |
| 13 | Government feedback | Answer of the authority | Blocked: stage 12 | Blocked by external dependency |
| 14 | Resolve | Accepted return, no open notice | Blocked: D13 (R4) | Blocked by owner approval |
| 15 | Monitor | No open item | Blocked: D13 (R4) | Blocked by owner approval |
| 16 | Archive | Retention policy, storage | Blocked: policy (R11) | Blocked by owner approval |
| 17 | Renew | Consent of the client and approval by another person | Blocked: D13 (R4) | Blocked by owner approval |
| 18 | Repeat | New year opened | Blocked: D13 (R4) | Blocked by owner approval |

## Rules for every stage

| Rule | How it works | Test |
| --- | --- | --- |
| Order | Only the current stage can be finished; none can be skipped | `caseWorkflowHttp` |
| Human approval | The reviewer confirms each point and writes a statement. The preparer cannot | `caseWorkflowHttp`, `03-ledger-b2t-cases` |
| Two people at once | The case is locked and has a version; the second person gets a conflict | `caseWorkflowHttp`, races |
| Going back | Reviewer or manager, with a reason. Later approvals are withdrawn and later stages locked | `caseWorkflowHttp` |
| Hold | Nothing moves while a case is on hold | `caseWorkflowHttp` |
| Change after approval | Refused. Return the case first; then a new approval and a new signature are needed | `mr33ApprovedReturnLock`, `mr43EntityCalculation` |
| History | Every step is kept and cannot be changed | `stageGateEngineSecurity` |
| Interruption | One transaction for each step: all or nothing. Data survives a restart | Recovery check |
| Damaged reasons for blocking | Stop the stage (D88) | `stageGateBlockingReasons` |

## Stages 9 to 18 on the development server

The rules exist there and are tested with stand-in providers: approval only with a current calculation, signature only for the approved version, filing only after the signature, a rejected return blocks the next stage, renewal needs the client's consent and another person's approval. This does not replace production functions (R4).
