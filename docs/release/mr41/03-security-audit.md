# 3. Security audit (MR41)

**An internal audit, not an independent one. Security readiness: NOT READY** while the exposed keys are open and no outside test exists.

New in MR41: `npm run test:security` attacks every route of the running server from outside: without sign-in, with forged sessions, wrong and very long values. Last run: 326 routes, 4,929 requests, no finding.

| Area | Result | How it was checked |
| --- | --- | --- |
| Exposed Google keys | **Open** | Report 4 |
| Sign-in, MFA, separate sessions | Passed | Browser and session suites; forged sessions refused |
| Rights of each role | Passed | 17,704 database requests repeated by people without the right, 0 answered wrongly |
| Separation of practices and clients | Passed | Same, and two clients in the browser |
| Row security; privileged functions | Passed | Report 7, read from the built database |
| Redirect to a foreign site | Passed | `legacyPortalRedirect` |
| Script injection | None found | Search of all screens for raw HTML; the page policy blocks foreign scripts |
| Forged requests from other sites | Not possible with this design | Sessions travel in a header, not in a cookie |
| Server calls to a chosen address | None found | Addresses come from the configuration; meeting links must be https |
| SQL injection | None found | Values are parameters; the only query run from text inside the database is fixed and takes its value as a parameter |
| Page policy | Active; blocked nothing the site needs | Every browser suite |
| Request limits | Passed; counted per process (R20) | `userRequestLimit`, `sharedRateLimit` |
| AI: hidden instructions, sensitive data | Passed with a stand-in model | AI suites |
| Uploads | Passed: type, size, name, content; no download before a virus check | Vault suites |
| Audit log | Cannot be changed or emptied, not even by the server's own role | Report 7 |
| Packages | No known vulnerability | `npm audit` |
| **Large bodies** | **Repaired (D82)** | Production boundary check |
| **Server mode** | **Repaired (D84)** | Production boundary check |
| **Wrong input shown as outage** | **Repaired (D81)** | `test:security` |
| **Server software named** | **Repaired (D83)** | Production boundary check |

## Open

| Item | Who |
| --- | --- |
| Revoke both keys | Owner |
| Outside penetration test and independent review | Owner |
| No approving review is required on main | Owner |
| Dependabot and code scanning are off | Owner |
| Inline styles are allowed by the page policy | Accepted; low risk |

Reviewer: ____________ Decision: ____________ Date: ____________
