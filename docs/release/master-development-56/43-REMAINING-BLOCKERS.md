# 43. What is still open

27 gaps, sorted by weight.

| Gap | Weight | What | What is needed | From |
| --- | --- | --- | --- | --- |
| R1 | P0 | Two exposed Google API keys are not revoked | Only the owner of the Google project can revoke a key | Owner |
| R2 | P1 | D13: authoritative database not decided | Three answers from the owner | Owner |
| R3 | P1 | 20 production route groups closed | No migration proposal is approved | Owner |
| R4 | P1 | Filing and the answer of the tax office have no production function. Letters, renewal and the seal of a case file are built, but not approved | D13, IRS permission and a transmitter; approval of five proposals | Engineering, after the owner |
| R5 | P1 | Staff access API is closed in production | Release approval; policy HC7 (who may invite administrators); identity is not hosted | Owner |
| R6 | P1 | No staging, no provider, no outside security test | Accounts, contracts and budget | Owner |
| R7 | P1 | 2025 tax figures not confirmed | Signed professional review | CPA |
| R8 | P2 | Super administrator console is closed in production | Release approval for 20261224110000 | Owner |
| R9 | P2 | No function changes a member role | The rule who approves a role change | Owner |
| R10 | P2 | Dependabot and code scanning are off | Repository settings | Owner |
| R11 | P2 | Retention, legal hold and consent policy missing | Policy text | Owner and counsel |
| R17 | P2 | Clients can register without an invitation | Two owner statements differ: self-registration allowed (2026-10-18), invitation-only (Master Completion 34.0) | Owner |
| R18 | P2 | The main branch needs no approving review before a merge | Repository setting | Owner |
| R21 | P2 | A second website at /public-v2 can be opened by address. Its forms say now that nothing is sent | Decision needed | Owner |
| R23 | P2 | The audit log screen once gave no answer for 20 seconds. The cause is not proven | Did not happen again | Engineering |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | Legal wording | Owner and counsel |
| R30 | P2 | There are no tax rules and forms for 2026 yet | IRS figures and forms for 2026, checked by a CPA | CPA, then engineering |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | The migration proposal needs approval | Owner |
| R15 | P3 | The browser test runner accepts only a local server | No staging address and no hosted synthetic users | Owner, then engineering |
| R16 | P3 | Calendar sync is not connected (split out of D52) | A Google OAuth client; durable token storage waits for D13 | Owner, then engineering |
| R20 | P3 | The request limit for each person counts in each process | A shared counter table is a migration proposal that is not approved | Owner, then engineering |
| R22 | P3 | Managers and bookkeepers are refused in the forms library, although the list of its readers names them | Two access rules disagree; widening access needs the owner | Owner |
| R24 | P3 | Old screens with simulated text for stages 4 to 8 and others are still in the code. Nothing opens them | Removing source needs approval | Owner, then engineering |
| R29 | P3 | The server takes tax year 2025 if a request names no year | An earlier decision: a test asks for exactly this. All pages send the year | Owner, then engineering |
| R31 | P3 | Practice managers cannot read AI advice, because two access rules disagree. The page says so in plain words now | The owner has not decided which rule is right | Owner |
| R34 | P3 | Only an accountant and a reviewer can be assigned to a case. So other roles named by the agents can never run one, and nobody can decide on the results of A34, A35, A37 and A38 | The owner has not decided who else may be assigned | Owner |
| R36 | P3 | The shortest allowed password differs: 8 characters on old development pages, 12 for invitations, recovery and registration | The owner has not chosen one rule (AG-D014) | Owner |

## Could development do more without a decision?

- R23, the old stall of the audit page: it did not happen again. Without a new case there is nothing to repair.
- The older open pull requests in report 4. The owner decides which are still wanted.
- Unfinished work of others, once they have stored it in a branch.

Everything else waits for a decision, a contract or a CPA.
