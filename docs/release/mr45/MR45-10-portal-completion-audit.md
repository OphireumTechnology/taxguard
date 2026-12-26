# 10. Portals and stages

| Check | Result |
| --- | --- |
| Menu entries and tabs opened, all roles | 170, 0 with a problem |
| Page visits by role and screen width | 480, 0 with an error, an accessibility finding or sideways scrolling |
| Buttons without a function, addresses without a page | None found |
| Invented numbers | Three demonstration forms, repaired (D114) |

## Features

57 features. Implemented and verified: 38, Blocked, owner approval: 10, Blocked, external dependency: 5, Implemented, partially verified: 4. Each feature with its test and what it needs: `portal-features.csv`.

| Not complete | State | Needs |
| --- | --- | --- |
| Client: Registration without invitation | Blocked, owner approval | Two owner statements differ (R17) |
| Client: Stages 9 to 18 | Blocked, owner approval | Shown as not available, without figures |
| Client: Real online payment | Blocked, external dependency | Test card only |
| Client: Sign a return | Blocked, external dependency | No signature provider |
| Client: Export of own data, account closure | Blocked, owner approval | Needs the retention policy (R11) |
| Accountant: Use a reviewed value as a tax fact | Blocked, owner approval | R12, waits for D13 |
| Accountant: Company returns 1120-S and 1065 | Implemented, partially verified | Development server only; simple share by percentage |
| Accountant: Electronic filing | Blocked, external dependency | No IRS authorization, no transmitter |
| Bookkeeper (accountant portal): Bank and accounting connection | Blocked, external dependency | No provider account |
| Bookkeeper (accountant portal): Forms library | Blocked, owner approval | Two access rules disagree (R22) |
| Administrator: Change the role of a member | Blocked, owner approval | R9; a new invitation is the way today |
| Administrator: Reports on duration and deadlines | Implemented, partially verified | Shown as unavailable; needs approved rules |
| Super Administrator: Console with a stored entry for each view | Blocked, owner approval | Works locally; closed in production (R8) |
| Public Website: Contact form | Implemented, partially verified | Says honestly that it sends nothing; no email provider |
| Public Website: Assistant | Implemented, partially verified | Fixed answers; no AI model |
| Public Website: Second website /public-v2 | Blocked, owner approval | Demonstration (R21) |
| Public Website: Compliance wording | Blocked, owner approval | No proof for some claims (R25) |
| AI Workforce: Agents that answer with a real model | Blocked, external dependency | Tested with a stand-in only |
| AI Workforce: Releasing an agent for use | Blocked, owner approval | No agent has an approved evaluation |

## Stages

| Stage | Name | Local | Production needs |
| --- | --- | --- | --- |
| 1 to 5 | Onboard, Collect, Validate, Record, Reconcile | Verified | D13, approved changes |
| 6 to 8 | Review, Report, Plan | Verified, with a second person | D13, approved changes |
| 9 | Prepare taxes | Rules provisional | CPA (R7) |
| 10 | Approve | With stand-ins | Stage 9 |
| 11 | Sign | With a stand-in | Signature provider |
| 12, 13 | File, Government answer | With a stand-in | IRS authorization, transmitter, new function (R4) |
| 14, 15 | Resolve, Monitor | On the development server | New functions (R4) |
| 16 | Archive | Closed | Retention policy (R11) |
| 17, 18 | Renew, Repeat | On the development server | New functions (R4) |

Stages 9 to 18 are closed in production, and the portal says so.
