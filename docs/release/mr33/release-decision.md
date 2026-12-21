# MR33 release decision

**Decision: NO-GO for staging and for production.**

The repaired branch passes its local checks (see `verification-results.md`), but the directive allows readiness
only with matching hosted-staging evidence, and none can exist yet:

1. There is no staging environment. The hosting project has a production environment only.
2. The hosted TaxGuard database could not be inspected, so its schema, grants and functions are unverified.
3. The authoritative schema and identity model have not been chosen (D13).
4. No provider is commissioned: identity with MFA, malware scan, OCR, e-mail, payment, signature, filing.
5. This branch has not been reviewed, pushed or run by GitHub Actions, including its two new CI jobs.
6. Professional approvals are missing: CPA confirmation of the tax tables, attestation policy, retention and legal hold.

## What would change the decision to GO for staging

| Condition | Evidence |
| --- | --- |
| Branch reviewed and merged by pull request | Green CI run on the merge commit, including both browser jobs |
| Staging environment created | Its own database, secrets and domain; production untouched |
| Schema chosen and applied to staging only | Comparison report, restore drill, 13 constraints validated |
| Hosted identity with MFA | The browser suites passing against staging |
| Owner sign-off | Recorded approval of the migration set and of this decision |

## Rollback readiness

- Code: Railway deploys exact commits; the previous known-good commit is dbb682fd. Roll back by redeploying it. Do not redeploy current main: it contains D1 to D3.
- Database: the logical recovery rehearsal passes locally (195 tables, 7,219 rows). The physical backup rehearsal did not run (needs PostgreSQL 17 tools). No hosted restore has been tested.
- Writes: production serves only released routes; everything else answers "not released", so a rollback needs no data repair for those routes.

## Approvals required

| Approval | Owner |
| --- | --- |
| Merge of `claude/mr33-integration` | Repository owner |
| Creation of staging and its secrets | Owner |
| Choice of schema and migration set | Owner and database reviewer |
| History rewrite for D23 | Owner |
| 2025 tax tables and later-year rules | Licensed CPA or EA |
| Retention, legal hold, consent | Owner and counsel |
| Any AI agent commissioning | Owner |

No deployment, push, merge or hosted change was made during this audit.
