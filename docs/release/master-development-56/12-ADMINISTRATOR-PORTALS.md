# 12. Administrator, super administrator, website and AI pages

13 of 22 functions are built and verified on this computer. The browser tests of the complete check passed again on `4f1d6060`.

| Portal | Function | State | Note |
| --- | --- | --- | --- |
| Administrator | Engagements, assignments, workload, deadlines | Implemented and verified | Used by managers and administrators |
| Administrator | Staff invitations, activation, suspension | Implemented and verified | Open question who may invite administrators (R5) |
| Administrator | Recovery of a lost authenticator by two people | Implemented and verified | - |
| Administrator | Change the role of a member | Blocked, owner approval | R9; a new invitation is the way today |
| Administrator | Audit log and security events | Implemented and verified | - |
| Administrator | Prices, credits, refunds recorded by two people | Implemented and verified | - |
| Administrator | Jobs: list, cancel, retry | Implemented and verified | - |
| Administrator | Reports on duration and deadlines | Implemented, partially verified | Shown as unavailable; needs approved rules |
| Super Administrator | Console with a stored entry for each view | Blocked, owner approval | Works locally; closed in production (R8) |
| Super Administrator | Own security page and authenticator | Implemented and verified | - |
| Public Website | Pages on desktop and phone, page policy | Implemented and verified | - |
| Public Website | Consultation request without an account | Implemented and verified | Shows phone and email while closed |
| Public Website | Contact form | Implemented, partially verified | Says honestly that it sends nothing; no email provider |
| Public Website | Career application | Implemented and verified | Repaired in MR43 (D97). No file can be sent |
| Public Website | Assistant | Implemented, partially verified | Fixed answers; no AI model |
| Public Website | Second website /public-v2 | Blocked, owner approval | Demonstration (R21) |
| Public Website | Compliance wording | Blocked, owner approval | No proof for some claims (R25) |
| AI Workforce | List of 61 agents with their limits | Implemented and verified | Shows that none is in use |
| AI Workforce | Emergency stop | Implemented and verified | - |
| AI Workforce | Refusal of agents that are not released | Implemented and verified | - |
| AI Workforce | Agents that answer with a real model | Blocked, external dependency | Tested with a stand-in only |
| AI Workforce | Releasing an agent for use | Blocked, owner approval | No agent has an approved evaluation |

The console of the super administrator stays closed in production (R8).
