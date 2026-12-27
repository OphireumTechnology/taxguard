# 9. Security assessment (MR43)

**An internal check, not an independent one. Security readiness: NOT READY**, because of the exposed keys and the missing outside test.

| Area | Result | How it was checked |
| --- | --- | --- |
| Exposed Google keys | **Open** | Report 10 |
| Sign-in, authenticator, sessions | Passed | Browser and session suites; forged sessions refused |
| Rights of each role; separation of practices and clients | See evidence | 17,968 database requests repeated by people without the right; one function was reported (`taxguard_create_session`): no rule, not a hole; see report 5 |
| Row security, privileged functions | Passed | Report 11 |
| SQL injection | None found | Values are parameters; attack test |
| Script injection | None found | No raw HTML from users; page policy |
| Forged requests from other sites | Not possible with this design | Sessions travel in a header |
| Server calls to a chosen address | None found | Addresses come from the configuration |
| Redirects | Passed | `legacyPortalRedirect` |
| Uploads | Passed | Type, size, name, content; locked until a virus check |
| Page policy and headers | Passed | Blocked nothing the site needs |
| Request limits | Passed; per process (R20) | `userRequestLimit`, `sharedRateLimit` |
| AI: hidden instructions, sensitive data | Passed with a stand-in model | Report 15 |
| Audit log | Cannot be changed or emptied. More changes are recorded (D95, D96) | `mr42AuditTogether`, `draftChangeAudit` |
| Attack test of every route | 326 routes, 4,929 requests, no finding | `npm run test:security` |
| Packages | No known vulnerability | `npm audit` |

## The eight MR40 repairs

| Id | Protection | Test, passed again |
| --- | --- | --- |
| D71 | Secret scanner finds Google keys | `secretScan.test.ts` |
| D72 | No redirect to a foreign site | `legacyPortalRedirect.test.ts` |
| D73 | One filter for sensitive AI input | `aiSensitiveInput.test.ts` |
| D74 | Request limit for signed-in people | `userRequestLimit.test.ts` |
| D75 | Assistant print page escapes text | `assistantPrintEscaping.test.ts` |
| D76 | Content security policy | `contentSecurityPolicy.test.ts` |
| D77 | Time limit for database calls | `databaseCallTimeout.test.ts` |
| D78 | Exact cents | `moneyPrecision.test.ts` |

## Open

| Item | Who |
| --- | --- |
| Revoke both keys | Owner |
| Outside penetration test and independent review | Owner |
| Require an approving review on main; turn on Dependabot and code scanning | Owner |
| Inline styles are allowed by the page policy | Accepted by engineering, low risk; the owner may decide otherwise |

Independent reviewer: ____________ Decision: ____________ Date: ____________
