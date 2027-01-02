# TaxGuard Master Development 58.0 — Integration Ownership Matrix

- **Protocol:** `docs/development/unified-agent-sync.md` (`ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`)
- **State:** `PARTIAL SYNC` | **Staging / Production / Live IRS Filing:** `NO-GO`
- **Updated:** 2027-01-01T02:55+08:00

## Active Contributor Ownership

| Contributor | Active Branch / Latest Verified SHA | Owns | Must NOT Overwrite |
| --- | --- | --- | --- |
| **Claude** | `claude/mr50-integration` (`c0c60522`); `claude/master-development-56.0` *(not yet published on GitHub)* | Backend architecture, PostgreSQL durable persistence, authentication/MFA/RBAC/RLS, security remediation, integrated release candidate | Antigravity UI/UX phases, Cloud AI Workforce agent branches |
| **Antigravity** | `antigravity/master-development-58.0` *(Batch 1 `48da06c9`, Batch 2 `27576771`, Batch 3 candidate)* | Frontend & UX, `src/components/ui/`, responsive & WCAG 2.2 AA accessibility, standalone advisory views (`A13`–`A16`) + `AccountingWorkforceAdvisoryView` adapter, browser E2E & regression | `src/server/*`, `supabase/*`, `docs/proposed-migrations/*`, `AdminPasswordResetPage.tsx` logic, `CaseAiWorkforcePanel.tsx` (until coordinated) |
| **Cloud AI Workforce** | `review/a13-*` (`012073b1`), `review/a14-*` (`7623d619`), `review/a15-*` (`a8a3ca67`), `review/a16-*` (`510c327d`) | A00–A60 domain logic (`batch2Accounting.ts`, `WorkforceDispatcher.ts` agent-specific hooks), agent unit tests & evidence harnesses | Unrelated UI/CSS, auth/RLS core, reserved **`A39`** |
| **Cloud Full App** | Non-overlapping product defect branches | Unclaimed functional defects | Shared files claimed above |

## Shared / Conflicted Files & Resolution Sequence

| File | Modified By | Conflict Strategy |
| --- | --- | --- |
| `docs/taxguard-master-traceability.json` | All | **Never hand-merge.** Always regenerate via `node scripts/build-local-traceability.mjs` after integration. |
| `src/components/workspace/CaseAiWorkforcePanel.tsx` | `mr50` (`c0c60522`) & `a15` (`a8a3ca67`, `+96/-11`) | Mount **`AccountingWorkforceAdvisoryView`** (`A13`–`A16` unified adapter) in one controlled PR **after** `claude/master-development-56.0` publishes and `a13`–`a16` reconcile. |
| `src/components/documents/StaffDocumentReviewPanel.tsx` | `mr50` (`saveBlob`) | Skipped in Antigravity Batches 1–3. Re-sync post-56.0. |
| `src/public-v2/assistant/PublicV2AssistantPage.tsx` | `mr50` (`printWindow.opener = null`) | Skipped in Antigravity Batches 1–3. Re-sync post-56.0. |
| `src/components/admin/AuditCenterPanel.tsx` | Antigravity (`42fe8917`) | Claude to pull 1-line `Apply filters` fix (hosted CI 9/9 green on `42fe8917`, `52790a16`, `48da06c9`). |
| `src/server/ai/workforce/batches/batch2Accounting.ts` | Cloud Workforce (`a13`→`a14`→`a15`→`a16`) | Integrate sequentially by targeted cherry-pick/merge (NOT entire `a09`–`a16` ancestry carrying unapproved 2026 rules). |
| `src/server/ai/postgresWorkforceEngine.ts` / `workforceEngine.ts` (**`A39`**) | **OWNER RESERVED** | **Fail-closed `403`/`503` preserved.** Do not implement, rename, or infer `A39`. |

## Controlled Integration Sequence (Requires Owner Authorization for Shared/Main Merges)

1. Claude publishes `claude/master-development-56.0` on GitHub (incorporating `42fe8917` `AuditCenterPanel.tsx` fix).
2. Reconcile Cloud Workforce targeted commits `a13` (`012073b1`) → `a14` (`7623d619`) → `a15` (`a8a3ca67`) → `a16` (`510c327d`) onto integration candidate.
3. Rebase `antigravity/master-development-58.0` onto the reconciled candidate and mount `<AccountingWorkforceAdvisoryView />` into `CaseAiWorkforcePanel.tsx` (1-line import + 1-line JSX).
4. Regenerate `docs/taxguard-master-traceability.json`, run full unit + DB/RPC + full `default`/`provider`/`audit`/`superadmin` browser E2E, and promote exact canonical requirement statuses only with reproducible evidence.
5. Resolve owner gates (`R1`, `R2`/`D13`, `AG-D014`, `A39`, CPA 2025/2026 tax rules, migration approvals) before any staging/production cutover.
