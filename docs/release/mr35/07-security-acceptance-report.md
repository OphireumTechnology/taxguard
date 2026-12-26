# 7. Security acceptance report (MR35)

All results come from local processes on synthetic data. **No hosted system was tested. No outside penetration test or independent human review has happened**; both remain release gates (checklist gate 12). The 12-row control matrix from MR34 (`docs/release/mr34/security-acceptance-matrix.md`) still applies. This report adds the directive's other areas and MR35's evidence. The suite results at the final MR35 commit are in report 10.

## Scans run in MR35

| Check | Command | Commit | Result | Evidence |
| --- | --- | --- | --- | --- |
| Dependency vulnerabilities | `npm audit --json` | `956a95dc` | 0 info, 0 low, 0 moderate, 0 high, 0 critical | `scratchpad/logs/mr35-npm-audit.json` |
| Secret scan, workspace | `npm run security:secrets` | `956a95dc` | PASS: 1,848 files scanned, 224 binary skipped, 0 findings | `scratchpad/logs/mr35-secrets.log` |
| Secret scan, unpushed history | `node scratchpad/histscan.mjs origin/claude/mr33-integration..HEAD` | 5 commits after `018a3250` | 12 rules, 0 findings | this session |

## Controls by area

| Area | Evidence (file › test) | Status |
| --- | --- | --- |
| Authentication and authorization | MR34 matrix rows 1, 2, 10 and 11; `staffAccessHardening.test.ts`; `caseAuthorityHttp.test.ts` | Pass (local) |
| **Local sign-in in production (MR35 defect D37)** | `localAuthProductionRefusal.test.ts`: refused in production for `true`, `false` and unset. `stagingEnvironmentValidator.test.ts` › "refuses the development setting %s" | **Fixed in `956a95dc`**; pass |
| MFA and session security | `staffSessionManagementHttp.test.ts`, `mfaRecoveryCompletion.test.ts`, `mfaRecoveryHistory.test.ts`, `providerOnlyIdentityFlow.test.ts`, `mfaRecovery.db.test.ts`; production requires Supabase AAL2 | Pass (local); hosted AAL2 untested (gate 9) |
| RLS | `schemaReconciliation.db.test.ts`: all 196 Supabase tables have RLS. `composition.db.test.ts`, `functionAccessInventory.db.test.ts` | Pass (migration-built database) |
| Tenant isolation | MR34 row 11; `taxReturnSignaturePackage.db.test.ts` › "…another tenant sees nothing"; per-agent "cross-tenant refusal" for 61 agents (report 6) | Pass |
| Shared rate limiting | `sharedRateLimit.db.test.ts` (60 concurrent requests → exactly 25 allowed). MR35: the staging validator refuses unknown stores and a database store without a 32-character key | Pass; migration not applied |
| API request validation | `mr33AccessControl.http.test.ts` (`INVALID_TAX_YEAR`, `VERSION_REQUIRED`); per-agent "invalid input" (report 6); `AI_INVALID_REQUEST` in `aiA00Orchestration.test.ts` | Pass |
| Callback signatures | `mr34SignatureAndFiling.test.ts` and `.http.test.ts`: HMAC over the raw body, 5-minute freshness, tampering, replay. MR35: the validator refuses secrets shorter than 32 characters or reused | Pass |
| Audit integrity | `mr33AccessControl.http.test.ts` › "the audit chain stays linear under concurrent writers"; `aiA00Orchestration.test.ts` › "does not return success if result audit fails", "stores immutable correlation/history…" | Pass |
| Separation of duties | MR34 rows 3 and 4; `aiA00Orchestration.test.ts` › "requires maker-checker separation"; `taxReturnFinalAuthorization.db.test.ts` › "independence is checked again at decision time…" | Pass |
| Approved-return immutability | `taxReturnPreparation.db.test.ts` › "…frozen once submitted", "…the records are immutable and unreachable through the API"; `taxReturnSignaturePackage.db.test.ts` › "history is immutable…"; MR34: a new approval voids the signature | Pass |
| Production boundaries | `npm run smoke:production-boundary` (built server); `productionRoutingBoundary.test.ts`; the sandbox doubles and development settings are refused by the staging validator | Pass; see report 10 for the run at the final commit |
| Taxpayer information protection | `clientDocumentConfidentiality.db.test.ts`; E2E `18-client-confidentiality-sweep`; MR34 row 9 (no sensitive data in logs). MR35 E2E diagnostics record request paths only, never query strings or bodies | Pass |

## Defect fixed in MR35

**D37: local sign-in could be enabled in production by configuration.** `isLocalAuthAuthorized()` returned `true` in production when `TAXGUARD_ALLOW_LOCAL_AUTH=true`.

- `productionApp.ts` does not mount the routes that use it, so no production path was open (checked: `server.ts` serves the API only through `createProductionApp`).
- Even so, a single setting was all that separated a misconfiguration from password sign-in without AAL2.
- Production now always returns `false`. The staging validator refuses that setting, the diagnostics setting and the seven `TAXGUARD_BOOTSTRAP_*_PASS` settings.
- Regression tests: `src/tests/localAuthProductionRefusal.test.ts` and the validator cases.

## Not established

- Hosted configuration, hosted RLS state, the hosted bucket policy and hosted identity settings: no read access.
- An outside security review and penetration test.
- Old database files in Git history (D23) still need the owner's approval for a history rewrite.
