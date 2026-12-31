# MR33 security, database, AI and CI findings

Findings about hosted systems are in the owner's private report, because this repository is public.

## Security

| Topic | Result |
| --- | --- |
| Access control | Repaired: firm roles see the firm, professionals see assigned clients, clients see themselves (D5, D14 to D18). Refusals are logged as security events |
| Authentication | Production accepts provider tokens with MFA only; local password sign-in and registration answer 410 (D3, D4) |
| Injection | Queries are parameterised; values that PostgreSQL refuses return 400 without its text (D10) |
| Uploads | Content is required, checked against its file signature, and kept in quarantine until a clean scan. No scanner is commissioned |
| Secrets | The high-confidence scan of 1,807 workspace files found nothing. The git history was not cleaned (D23) |
| Dependencies | `npm audit` reports 0 known vulnerabilities after vite 6.4.6 (D24) |
| Build output | Server bundle, source maps and dot files are not served; 91 boundary checks pass |
| Open | Rate limits live in one process and reset at restart; the local application has no second factor |

## Database

| Topic | Result |
| --- | --- |
| Schemas | The Supabase proposal (129 files) and the PostgreSQL application (53 tables) share 30 table names with different columns. They must never be installed in one database (D2, D13) |
| Migration candidate | Builds from empty on a disposable server; 43 files classified replay-safe; nothing was applied to a hosted database |
| Row security | Every public table has row security enabled; every security-definer function has a fixed search path |
| Constraints | 13 constraints are declared NOT VALID and need a data check before validation |
| Functions | The readiness probe checks exact signatures and permissions |
| Transactions | Audit chain, idempotency, reversal, invoice and case changes take locks (D12, D19, D29) |
| Backup and rollback | See the rehearsal result in `verification-results.md`. No hosted restore has been tested |
| Not possible | Hosted schema, grants and advisors could not be read: the connected database account holds no TaxGuard project |

## AI system

| Topic | Result |
| --- | --- |
| Agents | 61 identities; three bounded handlers (A00, A10, A34); none commissioned; material actions disabled |
| Concurrency | A job is claimed once; result and advisory are saved in one transaction; serialization conflicts are retried three times (PR 118) |
| Provenance | Advisories are bound to the selected evidence and its fingerprint; stale evidence blocks a decision |
| Human control | The person who asked cannot decide; only the options of the agent are accepted (D31) |
| Reporting | Invented token counts, agent counts and test results were removed (D21) |
| Not merged | `review/workforce-a26-20261214` (119 commits for agents A16 to A26) conflicts with five files here, has no pull request and no CI run. It needs its own review |

## GitHub Actions

| Run | Branch | Root cause | Action |
| --- | --- | --- | --- |
| 48971722195 | main 2a63192b | Passed, although D1 was present: no CI step tested the built server's routes and no browser test ran | The boundary smoke and a browser job were added |
| 47711383380 | PR 110 | The guard refused the deletion of protected services | Guard is right; the branch is out of date |
| 47773341495, 47958994429, 48441213516, 48967058726 | PR 111, 113, 114, 117 | Type errors inherited from an older main (`EmptyStateCard`, `AccountantDashboard`, `CaseAiWorkforcePanel`) | Fixed on main and in this branch; those branches need an update |
| none | PR 118 | No validation run was found; its unit failure (D31) was unknown | Merged here and repaired |

No test or gate was weakened. The value 60 in `securityAndHttpRoutes` became 3 because 60 was not true, and
the live-workflow smoke check now expects "sign-in required" because that read route is released.
The new CI steps have not run on GitHub: nothing was pushed.

## Other open pull requests

| Pull request | Finding | Recommendation |
| --- | --- | --- |
| 95, 108 | Every commit is already in this branch | Close as merged |
| 109 | The durable live-workflow reads it adds are already mounted | Close as superseded |
| 49, 72 | Deployment rules that main has since replaced with the manual exact-commit workflow | Close as superseded |
| 99, 100, 121 | Formatting or documentation of an older state | Close, or rebase if still wanted |
| 67 | Adds a one-command production verification script | Rebase and review separately |
| 106, 113 | Conflict with this branch | Rebase or close |
| 110, 111, 114, 117 and older drafts | Out of date; fail on type errors fixed since | Close or rebase |

Nothing was closed or commented on GitHub; that needs the owner.
