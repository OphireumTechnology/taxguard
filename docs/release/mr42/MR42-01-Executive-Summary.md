# 1. Executive summary (MR42)

**34 of 35 suites passed; failed: races, on one commit. Staging and production: NO-GO**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T09:36:57 UTC on one local computer, with synthetic data.

## Repaired in MR42

| Id | Priority | Cause | Repair | Tests | Remaining risk |
| --- | --- | --- | --- | --- | --- |
| D88 | P2 | 17 of 18 stage gates treated a damaged list of blocking reasons as empty | One shared check in all 18 gates (`stageBlockingReasons.ts`) | `stageGateBlockingReasons` (235) | Pull requests 124 and 128 repair stages 4 and 5 in their own way; they are no longer needed and will conflict |
| D89 | P2 | On the PostgreSQL development server ten kinds of change were saved before their audit entry; ending several sessions wrote none | One transaction for both | `mr42AuditTogether` (9) | None known; production uses database functions that already do this |
| D90 | P2 | Browser tests looked at a screen before it had loaded, or found two elements for one name | New wait `loaded()`, exact names | All browser suites | None known |

| | |
| --- | --- |
| Expected | All checks pass on one commit; the exposed keys are revoked |
| Found | 34 of 35 suites passed. Repeated after a failure or interruption: db1, db2, db3, functions, relcand, backup, recovery, workforce, e2e-devonly, e2e-default. The keys are not revoked |
| Evidence | `docs/release/mr41/evidence/`, and the record on drive D |
| Still open | 25 gaps: 1 P0, 6 P1, 10 P2, 8 P3 |
| Meaning for a release | Staging and production stay NO-GO |
| Next step | The owner revokes the two Google keys |
