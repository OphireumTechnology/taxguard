# Backend recovery report — 2026-12-03 (MASTER RECOVERY 3.3)

Branch: recovery/claude-backend. Intake commit: 7acab08 (main). Nothing was merged, pushed, deployed or run against a hosted database.

## Phase 01 — root cause and baseline

d5670e7 and 7acab08 ("refactor") replaced working source in 89 files with reduced stand-ins: for example, stageThreeValidationService.ts went from 4,787 to 111 lines, persistence.types.ts from 928 to 23 and supabase/auth.ts from 1,300 to 356. Most backend files (db.ts, authority.repository.ts, the route files) were not edited. They failed to compile because the shared modules they import (src/types, src/services, src/supabase, src/taxForms, src/utils) had lost their exports. A per-file export comparison found no newly approved functionality in either commit; the only added exports were simplified replacements for removed ones.

ChatGPT's origin/chatgpt/master-recovery-1.0 (895600b, PR #92, CI green) restores those 89 files to the last deployed tree (df98dc8) and differs from it in 8 reviewed files: the CI workflow runs on every pull request (no path filter), server.ts loads Vite only outside production, webkitdirectory typings were added, the lockfile was refreshed, and a trailing blank line was removed from main.tsx. To avoid a duplicate restoration, this branch fast-forwards to 895600b. origin/fix/revert-d5670e7 reverts d5670e7 only and does not address 7acab08.

The earlier uncommitted work on this branch was superseded. The restored server.ts and taxguard files were identical to df98dc8; the PR #92 server.ts is preferred. The local copy of the permission scopes in db.ts was removed because the shared export is restored.

## Phases 02–08 — verification on the restored tree

- TypeScript: 0 errors (`tsc --noEmit`), down from 197 at intake with the earlier partial restorations, and 252 in the independent QA run on main.
- persistence.types.ts exports all 41 entity, status and provider-readiness types named in the directive. ReviewerDecision, the taxForms types (CapabilityState, ReadinessLabel, SourceVerification, EntityCategory, FederalForm, FormClassification, CATALOG_TAX_YEARS, CategoryApplicability) and TaxQuestionnaireEngine are present. StateJurisdiction.categories is a Record again, so the record-versus-array mismatch is resolved. No types, enum values or tax rates were invented.
- A39 remains reserved and excluded from batch requests. The route cutover gate has no owner-approved proposals. No provider, filing or payment path was activated.

## Change in this commit

src/server/observability/health.ts: a dependency probe that throws synchronously or rejects now reports its unavailable result, and a settled probe clears its timeout. Public readiness stays fail-closed. Regression test: src/server/observability/health.test.ts. The file's evidence hash in docs/taxguard-master-traceability.json was refreshed, following the precedent in 490cf57.

## Phase 09 — validation (Windows, local)

- Unit suite: 2,638 of 2,648 tests passed in the full run. Nine of the 10 failures were 5-second timeouts in subprocess-heavy files (integrationGuard, releaseWorkflowContract, legacyRouteRetirement, aiGovernanceControlPlane); all 192 tests in those files pass with a 60-second timeout. The tenth was the traceability hash drift fixed above (19 of 19 tests pass after the refresh).
- Isolated PostgreSQL suite (embedded server): 395 of 396 tests passed in the full run. The single failure, a 60-second timeout in composition.db.test.ts, passed (6 of 6) when the file was rerun alone.
- The production build (`npm run build`) passed.

## Open items

- PR #92 must be merged to main by the owner; this branch depends on it.
- The ledger UI contract (Idempotency-Key, 8–128 characters; clientId and taxYear in the body or query) still needs frontend confirmation with Cline.
- Owner policy decisions (QC and authorization policy, retention, providers) still gate the remaining features.
