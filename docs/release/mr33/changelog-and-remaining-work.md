# MR33 repair changelog and remaining work

## Changes on `claude/mr33-integration`

| Change | Regression test |
| --- | --- |
| Merged PR 115, 118, 123, 124 and the MR32 canonical candidate (reviewed production boundary restored) | `productionBoundary`, boundary smoke |
| Assignment, ownership, maker-checker, invoice states, idempotency binding, serialized audit chain, safe route errors | `mr33AccessControl` |
| Production refuses local passwords, registration, schema creation and demo accounts | `mr33ProductionRefusals` |
| 2025 tax tables corrected, other 1040 years refused, typed-in figures provisional, entity income from the ledger | `mr33TaxYearRules`, `taxguardWorkflowAndAccounting` |
| Approved returns are locked, and a new approval asks for a new signature | `mr33ApprovedReturnLock` |
| No demo client fallback, no invented calendar slots or holds; questionnaire and request answers need the version last read, are audited and close after Stage 03 or resolution | `mr33AccessControl` |
| Journal entries need a second person to post; reconciliations a second person to finalize | `mr33LedgerSecondPerson` |
| One refusal code for A10 | `aiWorkforcePerAgentValidation` |
| vite 6.4.6 | `npm audit`, build |
| CI: production boundary smoke and two browser jobs; evidence hashes refreshed | `releaseWorkflowContract`, traceability check |
| Raw PostgreSQL files no longer tracked | `git ls-files` |

Behaviour that users may notice: professionals no longer see unassigned clients; calendar screens show no times until a calendar is connected;
routes without a client id answer "not found" and routes without a tax year answer "invalid tax year"; returns for years other than 2025 are refused.

## Remaining work

| # | Work | Who | Blocks |
| --- | --- | --- | --- |
| 1 | Create a staging environment with its own database and secrets | Owner | Staging |
| 2 | Decide the authoritative schema and identity model (D13), then retire the other | Owner, engineering | Staging |
| 3 | Give read access to the hosted TaxGuard database and compare schema, grants and functions | Owner | Staging |
| 4 | Approve the migration set; check the 13 unvalidated constraints; rehearse restore on staging | Owner, database | Staging |
| 5 | Set up hosted identity with MFA and test sign-in, recovery and role changes there | Owner, engineering | Staging |
| 6 | Review, push and merge this branch; let the new CI jobs run | Owner | Staging |
| 7 | Remove the old database files from the git history (D23) | Owner approval | Production |
| 8 | CPA confirmation of the 2025 tables; rules for other years, qualified dividends, QBI wage limit and state returns | CPA, engineering | Production |
| 9 | Retention, legal hold, custody and consent policy (Stage 16) | Owner, counsel | Production |
| 10 | Commission malware scan, OCR, e-mail, payment, signature and filing providers in their sandboxes. Signature and e-file contracts and sandbox doubles exist since MR34 (`docs/release/mr34/external-integration-readiness.md`) | Owner, engineering | Production |
| 11 | Portal views for stages 9 to 18 and cut-over of legacy writes | Engineering | Production |
| 12 | Shared rate limits: built and tested in MR34; apply proposal `20261221090000_taxguard_shared_rate_limits.sql` after approval and set the key secret | Owner approval | More than one server |
| 13 | `review/workforce-a26-20261214` merged in MR34 with both sides' protections; the owner decides on closing the 55 other open pull requests (`docs/release/mr34/pull-request-reconciliation.md`) | Owner | No |
| 14 | Provider approval and specialist policy before any AI agent is commissioned | Owner | AI use |
