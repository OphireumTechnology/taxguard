# 05 — Expanded Source Code Audit

Prioritized files audited across backend routers, auth/security modules, tax engine, accounting ledger, AI governance, migrations, and frontend utilities:

- **Authorization & scoping:** `portalAndWorkflowRoutes.ts`, `adminAndAiRoutes.ts`, `practice-operations.routes.ts`, `vaultAndOperationsRoutes.ts`, `clientScope.ts`, `authMiddleware.ts`, `stage-two-three.routes.ts`.
  - Confirmed & fixed: `AG-D001` (onboarding/stage-one queues), `AG-D002` (AI control center decisions & security-events), `AG-D008` (staff recovery UID & dev rollover tenant scope).
- **Authentication & crypto:** `authSecurity.ts`, `authRoutes.ts`, `src/server/auth.ts`, `src/server/middleware/auth.ts`, `src/server/routes/auth.routes.ts`, `authMiddleware.ts`.
  - Confirmed & fixed: `AG-D004` (`MAX_PASSWORD_LENGTH = 1024` in `authSecurity.ts`/`authRoutes.ts`), `AG-D012` (same bound extended to `pbkdf2Sync` in `src/server/auth.ts`, `scryptSync` in `src/server/middleware/auth.ts`, and `change-password`/`reset-password` in `auth.routes.ts`), `AG-D009` (non-finite session expiry fail-closed + `x-powered-by` disabled).
  - Documented for owner: `AG-D014` (minimum password length is `8` on `auth.routes.ts`/`authRoutes.ts` vs `12` on `clientRegistration.routes.ts`/`staffAccess.routes.ts`/`localExperimentalAuth.routes.ts`).
- **Sensitive data protection:** `src/server/ai/sensitiveContent.ts`, `GovernedAIGateway.ts`, `authMiddleware.ts`.
  - Confirmed & fixed: `AG-D003` (case-insensitive/hyphenated IBANs, alphabetic secrets with `=`/`:`, 13–14 digit card numbers), `AG-D011` (strip query strings from denial event paths).
- **Financial & PDF correctness:** `ledgerService.ts`, `accountingAndBillingRoutes.ts`, `taxCalculationEngine.ts`.
  - Confirmed & fixed: `AG-D006` (`toCents` strict decimal parsing, exact half-up rounding, safe-integer bounds, invoice `quantity: 0` rejection), `AG-D010` (valid PDF `/Length`, escaping, `xref`, `startxref`).
- **Workflow concurrency & reliability:** `postgresWorkflow.repository.ts`, `readTimeLimit.ts`, `sessionEnd.ts`, `postgresStageEvidence.ts`, `signatureAndFiling.ts`.
  - Confirmed & fixed: `AG-D007` (abort listener cleanup), `AG-D013` (`getOrCreateCase` re-reads persisted row after `ON CONFLICT DO NOTHING`).
  - Deferred to PR #126: `signatureAndFiling.ts` ambiguous reservation persistence and `postgresStageEvidence.ts` `requireNoExternalReservation`.
- **Legacy hardcoded tax-year fallbacks:** 26 remaining `|| 2025` occurrences exist on secondary/dev routers (`bookkeeping.routes.ts`, `case-authority.routes.ts`, `casesWorkflow.routes.ts`, `clientRegistration.routes.ts`, `onboardingAndCollection.routes.ts`, `practiceOperations.routes.ts`, `stage-two-three.routes.ts`, `vaultAndLedger.routes.ts`), aligned with MR47 gap `R29`.
- **Frontend XSS scan:** Single `document.write` occurrence (`src/public-v2/assistant/PublicV2AssistantPage.tsx`) already escapes all interpolated fields via `escapeHtml(...)`; added `printWindow.opener = null` (`AG-H001`). All `window.open` URL calls use `noopener,noreferrer`.
