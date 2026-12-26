# 11 — Tax Workflow Coverage (Stages 01–18)

All 18 stage server gates (`src/server/taxguard/stage*ServerGate.ts`) enforce `suppliedBlockingReasons(...)` to fail closed on malformed blocking evidence (making PR #128 redundant on PR #125).

Full stage-by-stage matrix: [tax-stages.csv](tax-stages.csv).

## Summary by Stage Group

- **Stages 01–03 (Onboard, Collect, Validate):** Verified locally; production cutover gated (`R3`, `R5`, `R6`, `R12`, `R17`). `AG-D001` closes queue scoping gap on `/onboarding/queue` & `/stage-one/queue`.
- **Stages 04–08 (Record, Reconcile, Review, Report, Plan):** Verified locally; MR47 added idempotency proposals `20261226090000` & `20261226100000`. `AG-D005` adds strict `:tenantId` and `taxYearFrom` checks on all `caseBase` routes; `AG-D013` eliminates stale default case state on concurrent `getOrCreateCase`.
- **Stage 09 (Prepare Taxes):** Calculation engine uses exact integer arithmetic, returns `PROVISIONAL` when inputs lack certified evidence or high-income taxes apply. Blocked on **R7** (CPA 2025 sign-off) and **R30** (2026 tax rules).
- **Stage 10 (Approve):** Maker-checker separation verified locally. External reservation guard exists in unmerged **PR #126**.
- **Stage 11 (Sign):** Sandbox-only (`PROVIDER_BLOCKED`). Awaits Form 8879 provider (**R6**) and **PR #127**.
- **Stage 12 (File):** Strictly fail-closed by design (`NOT_CONFIGURED`). No IRS MeF/ERO credentials.
- **Stage 13 (Government Feedback):** Depends on Stage 12 commissioning (**R4**, **R6**).
- **Stages 14, 15, 17, 18 (Resolve, Monitor, Renew, Repeat):** Development server only; missing canonical production RPCs awaiting **D13** (**R4**). `AG-D008` closes cross-tenant dev rollover gap.
- **Stage 16 (Archive):** Closed awaiting firm retention, legal hold, and consent policy (**R11**).
