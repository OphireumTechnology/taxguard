# 6. Package for the independent reviewer (MR38)

**No reviewer is appointed and nothing here is a review.** The owner chooses someone who did not write this code.

## What to review

| Area | Start here |
| --- | --- |
| Who may do what | `evidence/authorization-replay.json`, `src/tests-db/authorizationReplay.ts`, `src/tests-db/functionPrivileges.db.test.ts` |
| Payments | `src/server/integrations/stripeSignature.ts`, `src/server/routes/paymentEvents.routes.ts`, proposal `20261224100000`, `engagementBilling.service.ts` |
| Calendar tokens and sign-in | `src/server/integrations/calendarSync.ts` |
| Staff access, super administrator | `src/server/routes/staff-access.routes.ts`, `superAdminConsole.routes.ts`, `src/server/routeCutover.ts` |
| Error answers | `src/server/apiErrorHandler.ts`, `src/server/middleware/routeSafety.ts` |
| Database changes | `docs/proposed-migrations/`, `migration-rollback-verification.csv` |
| Open risks | `gap-register.csv` |

## Questions to answer

1. Are the exceptions listed in `scripts/release/authorization-report.mjs` acceptable? In particular, any accountant or reviewer of the practice may draft shared tax rules; a second reviewer approves them.
2. Are the 20 functions without an acting person safe when only the server role can call them?
3. Can a payment be recorded without genuine provider evidence?
4. Is the calendar sign-in safe against a forged or repeated return?
5. Can any error answer or log line reveal personal data?
6. Do the rollback scripts refuse when they would lose data?

## How to repeat the checks

Synthetic data and local databases only; no credentials are needed.

```
npm ci
npm run typecheck
npm run build
npm run smoke:production-boundary
npm test
npm run test:db
npm run test:db:authorization -- <new folder>
E2E_PROFILES=default,provider,superadmin,audit npm run test:e2e
```

## Sign-off (reviewer only)

Commit reviewed: ____________ Findings: ____________ Name: ____________ Date: ____________
