# 9. Client portal

11 of 16 functions are built and verified on this computer. The browser tests of the complete check passed again on `4f1d6060`.

| Portal | Function | State | Note |
| --- | --- | --- | --- |
| Client | Sign in, sign out, expired session | Implemented and verified | - |
| Client | Authenticator | Implemented and verified | - |
| Client | Registration without invitation | Blocked, owner approval | Two owner statements differ (R17) |
| Client | Onboarding and tax questionnaire | Implemented and verified | - |
| Client | Upload, replace and download documents | Implemented and verified | Files stay locked until a virus check; no scanner is connected (R6) |
| Client | Document requests | Implemented and verified | - |
| Client | Status of the case, stages 1 to 8 | Implemented and verified | - |
| Client | Stages 9 to 18 | Blocked, owner approval | Shown as not available, without figures |
| Client | Messages | Implemented and verified | - |
| Client | Appointments | Implemented and verified | No video service and no calendar is connected |
| Client | Invoices, credits, balance | Implemented and verified | - |
| Client | Real online payment | Blocked, external dependency | Test card only |
| Client | Legal requests and change of advisor | Implemented and verified | - |
| Client | Notices and preferences | Implemented and verified | In the portal only; no email or SMS |
| Client | Sign a return | Blocked, external dependency | No signature provider |
| Client | Export of own data, account closure | Blocked, owner approval | Needs the retention policy (R11) |

Clients never see work papers, notes between staff or the list of what waits. No client has tried the portal.
