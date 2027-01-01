# TaxGuard Master Development 59.0 — Consolidated D13 & Owner Decision Package

- **Date:** 2027-01-01
- **Branch:** `antigravity/master-development-59.0` (from `8f7acb6a`, hosted CI `53020212301`: **9/9 `success`**)
- **Release Posture:** **Staging: NO-GO | Production: NO-GO | Live IRS Filing: NO-GO | Sync: PARTIAL**
- **Purpose:** Consolidate every owner, CPA, security, and external-authorization decision currently blocking canonical completion, without interrupting independent engineering work.

---

## 1. D13 — Permanent Database & Migration Architecture (Unlocks `14/146` → Up to `146/146` & `30` `DURABLE_GATED` API Routes)

- **Current Verified State (from `docs/development/migration-execution-manifest.json` & `docs/release/master-dev-58/outstanding-db-api-classification.json`):**
  - **Total DAG entries:** `147` files (`14` core in `supabase/migrations/`, **`132` proposals already authored on disk** in `docs/proposed-migrations/`, `1` separate audit draft excluded from execution authority).
  - **Classification of the `132` proposals:**
    - `128` — `DEPENDENT_ON_PRIOR_MIGRATION_AND_OWNER_APPROVAL_D13`
    - `4` — `AWAITING_OWNER_AUTHORIZATION_D13`
    - `1` — `EXCLUDED_DRAFT_OR_AUDIT`
  - **Schema totals (across full DAG):** `207` tables, `577` functions (`457` `SECURITY DEFINER`), `0` client-executable functions with/without Supabase defaults.
  - **Security posture:** `tablesWithoutRls: []` on core schema; disposable PostgreSQL tests execute cleanly (`100/101` passed on `27576771`, and the sole `mfaRecovery.db.test.ts:43` `SKIP LOCKED` race is fixed in `antigravity/master-development-59.0`).
- **Exact Decision Needed:**
  1. Confirm the authoritative production/staging PostgreSQL database target (Project `yialkjanoxqrlcsbykzc` or fresh dedicated staging instance).
  2. Authorize staged DAG execution order (starting on isolated staging, **never** directly on production).
  3. Authorize flipping the `DURABLE_GATED` route switches (`30` API routes with adapters already written) only after staging migration replay + RLS verification passes.
- **Options:**
  - **A (Recommended):** Provision isolated staging DB, replay `14` core + `132` approved proposals in strict manifest DAG order, run rollback/interruption smoke tests and full RPC/RLS suite, then issue separate production cutover approval.
  - **B:** Hold proposals in `docs/proposed-migrations/` (keeps permanent DB at `14/146` and `30` durable-gated routes refused with `503`).
- **Security & Data Impact:** Additive migrations only; non-destructive rollback guards in place; zero real taxpayer data required for staging validation.
- **Independent Work Continuing:** Frontend/UI/adapter testing, `mfaRecovery` concurrency verification, `A13`–`A17` client-side integrity contracts, deterministic E2E fixtures.

---

## 2. Complete Owner Decision Register

| ID | Decision Needed | Current Status | Recommended Option | Impacted Dependencies |
| --- | --- | --- | --- | --- |
| **R1** | Two open Google API key alerts (values never printed/logged) | Open security alert; treat as potentially active | Owner manually audits affected GCP project, revokes/rotates keys, restricts HTTP/API scope, updates server env vars in Railway/Supabase, verifies old keys return `401/403` | Security acceptance, Document AI / hosted commissioning |
| **R2 / D13** | Official database selection & phased migration approval | `132` proposals authored on disk; `14` core in repo | Option A above (staging replay first, separate prod approval) | `14/146` DB metric, `30` `DURABLE_GATED` APIs, `CONTROL-DURABILITY` |
| **AG-D014** | Centralized minimum password length policy (proposed `12` chars min, `1024` max) | Pre-hashing max-length defense live (`AG-D012`); new min policy held inactive | Approve `12`-char minimum for all new passwords/resets without invalidating existing hashes | Auth security consistency across registration/invites/resets |
| **R7 / R30** | External signature & provider commissioning agreements | Fail-closed (`PROVIDER_REFUSED` / `503`) | Keep closed until vendor contracts, webhook signing keys & sandbox acceptance exist | `STAGE-11` / signature release, `1` `PROVIDER_REFUSED` route |
| **R32 / R33 / A09** | Reconcile `A09` verified collection stage assignment & approve hosted `A10` pilot | `6` `A10` commits integrated by Claude locally; no hosted `A10` run on original/claim-authority heads | Owner approves canonical stage mapping + targeted cherry-pick sequence | `AGENT-A10`, `STAGE-02`/`03` |
| **A39** | Authoritative functional definition & implementation ownership for Agent `A39` | **Reserved & fail-closed (`403`/`503`)** across backend and `AccountingWorkforceAdvisoryView` | Owner issues written spec + role/approval gate before any code is written | `A00`–`A60` completeness (`60/61` max until defined) |
| **CPA-2025/2026** | Professional sign-off on 2025 and 2026 tax rates, brackets, credits & Form 1040/1065/1120-S rules | `OWNER_APPROVED_PROPOSALS` empty; `A16` explicitly warns of unapproved legacy assumptions | Retain provisional-only blocking until CPA signs versioned rule packages + test cases | Final authorization, Stage 09–13 tax compliance |
| **CLAUDE-56.0** | Publish Claude's local `claude/master-development-56.0` (`0412d13a`/successor) to GitHub | Not yet visible on `origin` | Claude publishes after full check completes; integrate `42fe8917` + targeted `A13`–`A17` + mount `AccountingWorkforceAdvisoryView` | `19/47` frontend integration, unified release candidate |
| **A11Y-MANUAL** | Manual Windows Narrator / NVDA screen-reader walkthrough | Automated audits pass (`16-staff-accessibility` `15/15`); manual AT testing pending | Schedule operator walkthrough across Public, Client, Accountant, Reviewer, Admin portals | Full WCAG 2.2 AA conformance claim |
| **CLEANUP-C** | Authorize deletion of legacy `C:\Users\USER\.gemini\antigravity\scratch\taxguard` | Preserved untouched (`C:` has `6.07 GB` free) | Verify zero unique commits/untracked files, then authorize deletion to recover disk space | Local disk headroom on `C:` |
| **VOLATILE-145** | Prioritize phased conversion of `145` `VOLATILE_REFUSED` routes (`36` groups) to durable adapters | Refused fail-closed in production after auth & scope checks | Convert in dependency order after `D13` selects staging DB: Workflow/Cases → Document Intelligence → Bookkeeping/B2T → Tax Engine → Billing/Scheduling → Operations | `59/235` → `235/235` API metric |
| **SRC-DEMO** | Disposition of `src/demo/` (`421` untyped buttons, zero non-demo imports) | Confirmed 100% isolated from production bundle | Keep isolated for sales/sandbox demos OR move to separate package/build flag | Codebase cleanliness & maintenance |

---

## 3. Approval Safety Guarantee

No item in this document authorizes:
- Direct pushes to `main` or merging protected PRs.
- Applying migrations to live Supabase `yialkjanoxqrlcsbykzc`.
- Deploying to production Railway/GitHub Pages.
- Rotating/disclosing credentials or enabling live IRS MeF filing.
