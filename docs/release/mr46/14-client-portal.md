# 14. Client portal

11 of 16 features are finished and verified locally.

| Feature | State | Note |
| --- | --- | --- |
| Sign in, sign out, expired session | Implemented and verified | - |
| Authenticator | Implemented and verified | - |
| Registration without invitation | Blocked, owner approval | Two owner statements differ (R17) |
| Onboarding and tax questionnaire | Implemented and verified | - |
| Upload, replace and download documents | Implemented and verified | Files stay locked until a virus check; no scanner is connected (R6) |
| Document requests | Implemented and verified | - |
| Status of the case, stages 1 to 8 | Implemented and verified | - |
| Stages 9 to 18 | Blocked, owner approval | Shown as not available, without figures |
| Messages | Implemented and verified | - |
| Appointments | Implemented and verified | No video service and no calendar is connected |
| Invoices, credits, balance | Implemented and verified | - |
| Real online payment | Blocked, external dependency | Test card only |
| Legal requests and change of advisor | Implemented and verified | - |
| Notices and preferences | Implemented and verified | In the portal only; no email or SMS |
| Sign a return | Blocked, external dependency | No signature provider |
| Export of own data, account closure | Blocked, owner approval | Needs the retention policy (R11) |

## Stages

| Stage | State |
| --- | --- |
| 1 to 8 | Verified locally with synthetic data |
| 9 Prepare taxes | Rules provisional; a CPA must confirm them (R7) |
| 10 to 13 Approve, Sign, File, Answer | Only with stand-ins; no provider, no permission to file |
| 14, 15, 17, 18 | On the development server only (R4) |
| 16 Archive | Closed until there is a storage policy (R11) |

Stages 9 to 18 are closed in production, and the portal says so.

**New:** 45 different buttons on 15 pages were pressed. Every one did something. 3 asked for a part that is switched off in this test, and the page said so.
