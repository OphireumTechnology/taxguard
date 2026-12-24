# 13. Checklist for the independent security review (MR39)

**No reviewer is appointed and nothing is reviewed.** The owner chooses someone who did not write this code. The background is in `docs/release/mr38/06-independent-review-package.md`.

| # | Question | Start here | Result |
| --- | --- | --- | --- |
| 1 | Can anyone read or change another client's data? | `evidence/authorization-replay.json` | |
| 2 | Are the exceptions in `scripts/release/authorization-report.mjs` acceptable? | Same | |
| 3 | Do all functions with owner rights check the caller? | `evidence/function-privileges.json` | |
| 4 | Is it safe to repeat a request after a duplicate-key error? | `src/server/databaseCallRepeat.ts` | |
| 5 | Can a payment be recorded without genuine provider evidence? | `src/server/routes/paymentEvents.routes.ts` | |
| 6 | Can a stored report be changed, or be shown after a change without a warning? | Proposal `20261224130000` | |
| 7 | Do security events hold personal data? Can events be lost? | `src/server/productionSecurityEvents.ts` | |
| 8 | Can text sent to an AI agent change what it may do? | `aiWorkforcePerAgentValidation.test.ts` | |
| 9 | Is the sensitive-data filter strict enough? | `src/server/ai/workforce/authority.ts` | |
| 10 | Do the rollback scripts refuse to delete real data? | `07-migration-rollback-evidence.md` | |
| 11 | Can an ended session or a removed member still act? | `staffSessionManagementHttp` | |
| 12 | Are the exposed keys revoked? | The owner's restricted package | |

Also needed: an outside penetration test on staging.

Commit reviewed: ____________ Findings: ____________ Name: ____________ Date: ____________
