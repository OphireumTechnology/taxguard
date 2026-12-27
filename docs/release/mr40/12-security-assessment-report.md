# 12. Security assessment (MR40)

**This is an internal check by the team that wrote the code. It is not an independent assessment, and none was made.**

| Area (OWASP) | Result | Evidence |
| --- | --- | --- |
| Access control, privilege escalation | No access without the right | 17,704 replayed requests; `functionPrivileges.db` |
| Separation of practices and clients | Passed | Same; browser suites |
| Authentication and sessions | Passed locally | MFA, recovery and session suites |
| SQL injection | None found; values are passed as parameters | Code review |
| Script injection | **Repaired (D75).** The page policy is a second barrier (D76) | `assistantPrintEscaping`, `contentSecurityPolicy` |
| Forged requests from other sites | Not possible with this design: no cookies; other origins are refused | Code review, boundary check |
| Server calls to a chosen address | None found; addresses come only from the configuration | Code review |
| **Redirect to a foreign site** | **Repaired (D72)** | `legacyPortalRedirect` |
| Secrets | Files, new commits and build are clean. **Two exposed keys are open** | Report 3 |
| Package vulnerabilities | None known | `npm audit` |
| Uploads | Type, size, name and content are checked; no download before a virus check | Vault suites |
| Too many requests | **Added (D74):** a limit for each signed-in person | `userRequestLimit` |
| Audit log | Cannot be changed or deleted | Database suites |
| AI agents | Advice only; report 7 | AI suites |

## Open

| Item | Who |
| --- | --- |
| Revoke the two keys | Owner |
| Outside penetration test on staging | Owner |
| Independent review; questions in `docs/release/mr39/13-independent-review-checklist.md` | A person who did not write this code |
| The main branch needs no approving review before a merge | Owner: require at least one |
| Dependabot and code scanning are off | Owner |
| The page policy allows inline styles, which the screens need | Accepted; low risk |

Reviewer: ____________ Decision: ____________ Date: ____________
