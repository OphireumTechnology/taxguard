# Master Recovery 7.8 — consolidated integration candidate

Branch `recovery/master-7.8-consolidated`, local worktree `D:\TaxGuard\Development\taxguard-master-7.8`.
Validated candidate commit: `faae1544ecfb86d50181320bb12ac9ae9ba98508` (this report is committed on top of it and changes no source).
Not merged, not deployed, no hosted database or Supabase setting touched. All data used was synthetic.

## Release readiness classification

**NOT RELEASE-READY: candidate for owner review.** The local CI-equivalent run on the exact candidate passed every step except the integration guard, which correctly requires an owner decision (below). Browser acceptance, production schema comparison and provider commissioning remain open.

## Sources incorporated

| Source | Commit(s) | How |
| --- | --- | --- |
| Master Recovery 5.4–6.5 + Railpack fix (PR #93 line) | `adee8cd9` … `6e15ab61` | base (via 7.6) |
| Master Recovery 7.6 | `6e82691d` | base |
| PR #94: main `e901c878` + 7.5 patch CI | `dc7cdec8`, `36a8f842` | merge `2d5a7092` |
| Claude backend recovery (health probes) | `43c2e198` | cherry-pick `b4a745fb` |
| recovery/accounting-security-pr92 (DEF-014..018) | `8dce1609`, `9933b4a1`, `0012c1ff` | cherry-picks `21af04c5`, `a33b3167`, `ca378150` |
| recovery/qa-pr92-validation | `2d164eb5`, `8186122c` | cherry-picks `eab4a350`, `192f84ea` |
| Master Recovery 7.7 registration | `b59cbed6` (hosted CI run 47084271095: success) | cherry-pick `0e55cf75` |

PR #92 (`895600b`) is contained through the 5.4 restoration. Changes: 168 files against main `e901c878`; 122 against PR #92; 88 against 7.6.

## Conflict decisions

- `src/server/app.ts` (experimental app, not used by production `server.ts`): kept the 5.4 isolation of the alternate auth router (`localExperimentalAuth.routes`) and added main's client registration router.
- Accounting sync: took the durable DEF-014..018 implementation over the 5.7/5.8 in-memory containment. It keeps every 5.8 guard: provider validation, role denial (now with a security event), header-only Idempotency-Key and an ignored caller-supplied preparer. It adds persisted executions, fingerprint-bound keys, OUTCOME_UNKNOWN reconciliation and 503 for an uncommissioned provider. Commit and confirm now require reviewer roles: maker-checker on the stored preparer.
- Traceability: regenerated with `scripts/build-local-traceability.mjs` after each integration step; only hashes, the accounting evidence rows and the moved file's inventory entry changed.

## Defects repaired in this consolidation

1. **Migration plan coverage (blocked main CI, every PostgreSQL test and the migration tooling).** Main's AI Studio commit `e901c878` added `docs/proposed-migrations/20261203000000_master_recovery_7_1_reconciliation.sql` with no execution-plan entry, and reused version `20261203000000`, which the reviewed accounting proposal also uses. Moved byte-for-byte to `docs/recovery/master-recovery-7-1/unreviewed-proposed-migration/` (see its README); never applied. → **owner decision required** (integration guard, below).
2. Production-dependency smoke test could not spawn `npm` on Windows (`npm.cmd`); now uses the shell on win32 with constant arguments.
3. The QA accounting contract called the removed process-local `executeWriteBack`; ported to the durable API with the same guarantee: in production no provider adapter exists, no process-local write path remains, and neither idempotency nor the network is touched.
4. `publicConsultationsAndAuth` teardown hung on keep-alive sockets (deterministic, not load); it now closes them instead of the timeout being raised.
5. Railway runtime unpinned: `engines.node` set to `22.x`, the version CI and the smoke test validate (Railpack honours it). `railway.json` builds with `npm run build` only, so npm install is not duplicated.
6. Health probes that throw synchronously or reject now report unavailable; public readiness stays fail-closed (from `43c2e19`).
7. From 7.7: client email confirmation redirect without a fragment (`/portal/login`), browser refusal of server-only Supabase keys, cryptographic ledger idempotency keys.

## Raw validation (fresh run on `faae1544`, Windows, Node 22.23.2, npm 10.9.8, 2026-12-03 10:17–10:39 UTC)

| Step | Result |
| --- | --- |
| npm ci | pass |
| git diff --check | pass |
| integration guard (base main `e901c878`) | **fail**: 1 violation, `PROTECTED_DELETION R docs/proposed-migrations/20261203000000_master_recovery_7_1_reconciliation.sql` |
| lint, typecheck | pass (0 errors) |
| build | pass |
| production-only dependency startup | pass (no Vite or PGlite installed; `/api/health` served) |
| unit (`npm run test -- --run`) | **167/167 files, 2,805/2,805 tests** |
| branding | pass |
| migration manifest, review bundle, release candidate, local recovery, remaining work, AI readiness | pass (generated manifests byte-identical to committed) |
| traceability | pass (230 requirements, 61 agents, 18 stages; browser acceptance NOT VERIFIED) |
| secret scan | pass |
| isolated PostgreSQL (`npm run test:db`) | **69/69 files, 399/399 tests** |

The full run had no retries. The first full run (on `72a80d6a`, before the repairs) failed: unit 4 tests / 41 files, PostgreSQL 69 files (all from defect 1), smoke (defect 2). Targeted reruns after the repairs: 41 previously failing files 412/412 tests excluding the two fixed tests; the five affected files 38/38.

## Security, authorization and agents

- A39 remains reserved: the dispatcher rejects it with 503 `AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION`. The route cutover gate has no owner-approved proposals.
- `aiWorkforceBatches` executes all 60 active canonical agents through the real dispatcher with authorization and evidence, asserting advisory-only output (no authoritative mutation, no external submission, human review required), then records an independent reviewer decision bound to the evidence fingerprint. Kill switches, cross-tenant denial, unauthorized roles, raw SSN/secret payload blocking and domain invariants (A07, A14, A17/A18, A33, A38, A43, A47, A55) are tested on representative agents, not on every agent individually.
- No provider, filing, payment or AI material action was enabled. Accounting providers answer `ACCOUNTING_PROVIDER_NOT_COMMISSIONED`.

## Remaining operational defects and blockers

1. **Owner decision:** approve the protected move of the 7.1 proposal (add its exact path to `docs/development/approved-deletions.json`), or decide otherwise. Until then, CI fails on the integration guard.
2. **Registration in production:** `/api/auth/supabase-session` establishes the identity and session, but with the durable (Supabase) authority it returns `onboardingAvailability: DURABLE_ONBOARDING_PROVIDER_REQUIRED`, so onboarding dossier creation and Stage 01 initialisation are not provisioned durably in production. Another session is working on a Stage 01 atomic RPC in `taxguard-registration` (uncommitted, not included).
3. Session establishment failures log the raw error object without a correlation identifier.
4. The experimental registration router (main `e901c878`) issues `TG-YYYY-XXXXXX` client IDs, which the canonical identity rule (`^[A-Z0-9]{3,9}$`) rejects; it is mounted only by the experimental `src/server/app.ts`.
5. **Production schema compatibility not verified:** the repository targets Supabase project `cvrlhixxczerytiocxid`; the available connector reaches only a different project, which was not queried.
6. Proposed migrations (including accounting `20261203000000`) await owner review; none applied anywhere.
7. Not executed here: authenticated browser acceptance, end-to-end registration against hosted Supabase and Resend, hosted CI on this branch.
