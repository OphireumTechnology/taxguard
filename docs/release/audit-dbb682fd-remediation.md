# Source audit remediation: baseline `dbb682fd`

This document covers the remediation of the source audit taken at `main` `dbb682fd13f83b3b266796b122467d071d1f8db5`. Everything here was implemented and verified locally only. Nothing was pushed, deployed or migrated, and no hosted configuration was changed.

## 1. Production routing boundary (High)

**What changed**
- `src/server/productionRoutingBoundary.ts`: `isProductionDispatchPath()` matches `/api`, `/webhooks` and `/healthz` without regard to case, the same way Express mounts do.
- `server.ts`: in production, every request on those paths goes to `productionApp`. That app is terminal: released routes, `503 API_NOT_RELEASED`, `404 WEBHOOK_NOT_FOUND`, and its own error handlers.
- The development API and its pre-parsers are now registered on two routers, `devPreParsers` and `devApi`. These routers are mounted only when `NODE_ENV !== 'production'`, so a production request cannot reach a development router through any spelling of the path.
- The `/api` error handler stays on the app itself. A body-parser error never enters a mounted router.

**Evidence**
- `npm run smoke:production-boundary` runs against the built `build/server.cjs` and must report "All production boundary checks passed".
- The same smoke run against a bundle built from the baseline `server.ts` failed 22 checks. For example, `/API/CASES` reached the development case router (`CASE_STORE_UNAVAILABLE`), and `/API/HEALTH` returned the development health payload.
- Unit tests: `src/tests/productionRoutingBoundary.test.ts`.

## 2. Built server fails closed on runtime mode (Medium)

`src/server/runtimeModeGuard.ts` is the first import of `server.ts`. The compiled artifact (`build/server.cjs`) behaves as follows:
- It runs in production when `NODE_ENV` is unset or set to `production`.
- For any other value, it exits with status 1 before any development initialization. It writes one fixed, non-sensitive line to stderr:

  > `[startup] Refusing to start: the compiled production server (build/server.cjs) requires NODE_ENV=production or no NODE_ENV. Use \`npm run dev\` for local development.`

`npm run dev` (the `tsx server.ts` entry point) is unchanged. The smoke script checks the unset, `production`, `development`, `test` and `staging` cases against the built artifact.

## 3. Release gate for dependency readiness (Medium)

- `/api/health` stays a lightweight liveness probe. `railway.json` `healthcheckPath` is unchanged.
- `scripts/release/readiness-gate.mjs` (`npm run release:readiness -- <origin> [--expect-commit=<sha>] [--timeout-ms=] [--request-timeout-ms=] [--interval-ms=]`) works as follows:
  - It polls `GET <origin>/api/ready` until it gets 200 `{"status":"ready"}` or the bounded deadline passes.
  - Default deadline: 60 s. Allowed range: 1 s to 10 min. Each request is bounded to between 0.5 s and 30 s.
  - It accepts only HTTPS targets, or HTTP on loopback. It rejects URLs that contain credentials.
  - It prints a JSON report containing only the result, HTTP status, number of attempts, elapsed time and endpoint. Response bodies are never printed.
  - Exit codes: 0 means `READY`. 1 means `NOT_READY`, `TIMEOUT`, `UNREACHABLE`, `INVALID_RESPONSE` or `COMMIT_MISMATCH`. 2 means a usage error.
- Tests: `src/tests/releaseReadinessGate.test.ts` covers ready, degraded, recovering, timeout, invalid responses, unreachable, the commit check, target validation and CLI output.

**Remaining operator step (needs approval, not done here).** Before promoting a deployment, the release operator runs:

```
npm run release:readiness -- https://api.destriataxservices.com --expect-commit=<release sha>
```

Promotion is blocked unless the result is `READY`. To make this automatic, add the command as a required step in the hosted promotion pipeline, after the deployment and before traffic is switched. That is a hosted configuration change for the owner or operator to approve. Until then, the operator runs the command by hand at release time. A matching item for `docs/RELEASE_CHECKLIST.md` §7 is left for the owner to add, because that checklist is an inventoried governance document and is not edited here.

## 4. Consultation UI aligned with the release gate (Medium)

- The production API stays closed. `public-consultations` is not in `OWNER_APPROVED_PROPOSALS` (`src/server/routeCutover.ts`), so `/api/public/consultation-requests/*` answers `503 API_NOT_RELEASED` in production.
- `ConsultationRequestForm` shows the existing telephone and e-mail fallback (`ConsultationFallback`, from `COMPANY_CONTACT`) in two cases:
  - the intake answers 503 or `API_NOT_RELEASED` while the form loads;
  - a submission is refused for that reason.
- Validation and rate-limit errors are still shown on the form.
- Tests:
  - `src/tests/consultationFallback.test.tsx`.
  - E2E `src/tests-e2e/12-consultation-legal-reassignment.e2e.test.ts`. It covers: closed before load, closed on submit, and a successful submission against the local fixture server with disposable PostgreSQL.

**Release requires, in order. Only the owner can approve the cutover.**
1. Owner approval of each proposal that the route depends on:
   - `20261012250000_taxguard_practice_management`
   - `20261012270000_taxguard_document_vault`
   - `20261014400000_taxguard_appointments`
   - `20261014430000_taxguard_consultation_requests`

   These are recorded by adding their IDs to `OWNER_APPROVED_PROPOSALS`, together with the owner's sign-off in `docs/RELEASE_CHECKLIST.md` §8.
2. Migration evidence:
   - The four migrations are applied to the production Supabase project, in the manifest's dependency order.
   - The schema probe confirms that the sentinel RPC `taxguard_consult_submit` exists and that the readiness probe reports `ready`.
3. A release build containing the cutover is deployed, and `npm run release:readiness -- <origin> --expect-commit=<sha>` reports `READY`.
4. Deployment verification on the hosted site:
   - `POST /api/public/consultation-requests` with a synthetic request returns `201`.
   - `/book-consultation` shows the form, not the fallback.
   - Manager review in the staff portal lists the synthetic request, which is then withdrawn.

## 5. Initial browser bundle (Low)

The entry chunk is measured from `dist/index.html`, counting the entry script and modulepreloads, with gzip at level 9.

| | Entry JS raw | Entry JS gzip | Modulepreloads |
|---|---|---|---|
| Before (`dbb682fd`) | 1,209,809 B | 308,932 B | none |
| After | 929,214 B | 242,142 B | none |

The entry chunk is 23% smaller raw and 22% smaller gzipped. CSS is unchanged at 277,248 B raw and 35,630 B gzip.

**Changes**
- The client and staff login and registration pages (`AuthPages`) and `AdminPasswordResetPage` now use the existing `lazy()` + `Suspense` pattern in `App.tsx`.
- `validateRegistrationInput` moved to `src/supabase/registrationValidation.ts`. `registerWithEmail` loads `utils/phoneFormat` on demand, so `libphonenumber-js` is no longer in the entry chunk.

The Supabase client and the pricing catalog stay in the entry chunk because `AppContext` needs them at startup to restore the session and set the initial state.
