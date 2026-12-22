# 1. Executive summary (MR36)

**Production: NO-GO. Staging: NO-GO until the owner authorizes it.** The code is a tested release candidate; the open gates need the owner, a CPA, counsel or a provider.

- Code commit verified: `08fbc12d655f71782797cc96b0e9912e729c3266`
- Tests: **5,150 passed, 0 failed**, 1 skipped in the unit run (the workforce browser test, which was then run separately and passed)
- Requirements: **99 of 172 complete and verified** (report 2 lists every one)

## Do this first

**Two Google API keys are public.** GitHub secret scanning has had two open alerts since 2026-09-27, both marked publicly leaked. They are not in the current code, but they stay readable in the Git history. The locations are in the repository's secret-scanning alerts, which only administrators can see. Only the owner can revoke them in Google Cloud. Rewriting history does not make a leaked key safe.

## What MR36 fixed

| Defect | Severity | Effect |
| --- | --- | --- |
| D38 | High | A super administrator with an authenticator could not finish signing in at `/admin/login` |
| D39 | Medium | 21 tax questionnaire checkboxes had no name for screen readers |
| D40 | Medium | A super administrator could not open their own account security page |
| O1 | Low | Signed-in staff could stay on the address `/staff/login`; the client pages had the same pattern |

## What MR36 added

- A super administrator browser suite (30 tests) and that session in the route audit (420 visits).
- A counter of which production database functions tests really run: 260 of 278 on real PostgreSQL. Fourteen that no suite had run there now have tests.
- A registry of 137 settings that generates `.env.example`; staging refuses 30 development-only settings (before: 15).
- Separate hosted jobs for the route audit, super administrator, workforce, database functions, migrations and security boundaries.
- A mapping of the 23 local-only tables for decision D13.

## What still blocks production

1. No database proposal is approved, so none of the 17 gated route groups is open in production (reports 4 and 6).
2. D13: the authoritative schema is not decided. Filing, notices, renewal and rollover have no production functions until it is.
3. There is no staging environment and no provider is commissioned.
4. Only 9 of 116 migration proposals have a rollback script.
5. The 2025 tax figures have no CPA sign-off, and there is no retention policy or outside security test.
