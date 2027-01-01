# Open gaps

31 gaps are open. Full list with cause and repair: `data/gaps.csv`.

| Gap | Severity | What | Waits for |
| --- | --- | --- | --- |
| R1 | P0 | Two exposed Google API keys are not revoked | Only the owner of the Google project can revoke a key |
| R2 | P1 | D13: authoritative database not decided | Three answers from the owner |
| R3 | P1 | 20 production route groups closed | No migration proposal is approved |
| R4 | P1 | Filing and the answer of the tax office have no production function. Letters, renewal and the seal of a case file are built, but not approved | D13, IRS permission and a transmitter; approval of five proposals |
| R5 | P1 | Staff access API is closed in production | Release approval; policy HC7 (who may invite administrators); identity is not hosted |
| R6 | P1 | No staging, no provider, no outside security test | Accounts, contracts and budget |
| R7 | P1 | 2025 tax figures not confirmed | Signed professional review |
| R8 | P2 | Super administrator console is closed in production | Release approval for 20261224110000 |
| R9 | P2 | No function changes a member role | The rule who approves a role change |
| R10 | P2 | Dependabot and code scanning are off | Repository settings |
| R11 | P2 | Retention, legal hold and consent policy missing | Policy text |
| R13 | P3 | taxguard_assign_staff trusted its caller and wrote no audit entry | The migration proposal needs approval |
| R15 | P3 | The browser test runner accepts only a local server | No staging address and no hosted synthetic users |
| R16 | P3 | Calendar sync is not connected (split out of D52) | A Google OAuth client; durable token storage waits for D13 |
| R17 | P2 | Clients can register without an invitation | Two owner statements differ: self-registration allowed (2026-10-18), invitation-only (Master Completion 34.0) |
| R18 | P2 | The main branch needs no approving review before a merge | Repository setting |
| R20 | P3 | The request limit for each person counts in each process | A shared counter table is a migration proposal that is not approved |
| R21 | P2 | A second website at /public-v2 can be opened by address. Its forms say now that nothing is sent | Decision needed |
| R22 | P3 | Managers and bookkeepers are refused in the forms library, although the list of its readers names them | Two access rules disagree; widening access needs the owner |
| R23 | P2 | The audit log screen once gave no answer for 20 seconds. The cause is not proven | Did not happen again |
| R24 | P3 | Old screens with simulated text for stages 4 to 8 and others are still in the code. Nothing opens them | Removing source needs approval |
| R25 | P2 | Pages say "IRS Circular 230 Compliant" and similar. Nothing in the repository proves it | Legal wording |
| R29 | P3 | The server takes tax year 2025 if a request names no year | An earlier decision: a test asks for exactly this. All pages send the year |
| R30 | P2 | There are no tax rules and forms for 2026 yet | IRS figures and forms for 2026, checked by a CPA |
| R31 | P3 | Practice managers cannot read AI advice, because two access rules disagree. The page says so in plain words now | The owner has not decided which rule is right |
| R36 | P3 | The shortest allowed password differs: 8 characters on old development pages, 12 for invitations, recovery and registration | The owner has not chosen one rule (AG-D014) |
| R34 | P3 | Only an accountant and a reviewer can be assigned to a case. So other roles named by the agents can never run one, and nobody can decide on the results of A34, A35, A37 and A38 | The owner has not decided who else may be assigned |
| R37 | P3 | The careers page shows built-in job openings. Only the owner knows whether they are real | The owner has not confirmed the openings |
| R38 | P3 | Which document proves which correction of a client profile is not confirmed | The owner has not confirmed the list |
| R39 | P3 | A ledger entry without a document is reported, not refused | The owner has not decided whether it may be posted |
| R40 | P3 | A client cannot ask to change the date of birth or the kind of taxpayer | The owner has not decided; both can mean another person or another return |

## What was searched

| Question | Answer |
| --- | --- |
| Does a page that people can open call an address that production refuses? | No. 13 such calls are still written in `src/services/api.ts`: 7 unreached context action, 1 local console not released, 5 development only feature |
| Is there stored data that a client or an employee could not correct? | Yes: the approved profile. Built (D193) |
| Is there a record that other systems of this kind have and ours lacked? | Yes: an open point of a case that stops the return. Built (D199) |
| Do the lists of allowed addresses match the pages? | Not for managers: three lists of a case were refused. Repaired (D200), and a test now compares them |
| Is there a stored reference that nobody checked? | Yes: the documents of a ledger entry. Built (D194) |
| Do page and server judge a result of an agent by the same rule? | Not for A14 and A24 to A27. Repaired (D195, D197, D198, D201) |
| Does an agent believe a typed statement that the database could contradict? | Yes: A29, A33, A35 and A36 took the number of open points from the person. Repaired (D203). A34 to A38 did the same with diagnostics, approvals and signatures. Repaired (D205) |
| Can a repeated request bring back an old result or hide a correction? | Yes, in two places: agents that read the records of the case (D206) and seven functions of the database (D207). Repaired. Two more compare less than the whole content and stay as they are: opening a case does not compare the kind of return, and the public consultation form compares only the e-mail address. No page reaches the first with an old key, and the form makes a new key after every change |

A search never proves that nothing is left.
