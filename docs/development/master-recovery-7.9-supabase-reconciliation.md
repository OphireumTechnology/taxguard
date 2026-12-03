# Master Recovery 7.9, Phase 05: Supabase project reconciliation (read-only evidence)

**Status:** partial. Public and repository evidence only. No Supabase, Railway, Render or GitHub
account was read, and no production schema, credential, setting or record was touched.
Collected 2026-12-04.

## 1. What is established

| Source | Evidence | Project / host |
|---|---|---|
| Live site `https://destriataxservices.com/version.json` | Built from `df98dc85b202…` on `main`, workflow run 46769670606, 2026-12-01 | n/a |
| Live bundle `/assets/index-Cr59_2cg.js` | One Supabase URL; the browser key is a legacy JWT with `role: anon` and `ref: cvrlhixxczerytiocxid`. This is a public key, as it should be. | `cvrlhixxczerytiocxid` |
| Live bundle | One API origin | `https://api.artaxserv.com` |
| Public DNS | `api.artaxserv.com` is a CNAME for `taxguard-h8w9.onrender.com` (216.24.57.16), behind Cloudflare | **Render**, not Railway |
| `GET https://api.artaxserv.com/api/health` | First request timed out (consistent with a cold start); retry returned `200 {"status":"available","provider":"supabase","documentIntakeEnabled":false}`. Response sends `X-Powered-By: Express`. | Project not disclosed (correct) |
| Repository (22 files) | `cvrlhixxczerytiocxid` is consistently named the **protected production project**. Tooling refuses it outside production: `stagingEnvironmentValidator.PROTECTED_PROJECT_REF`, `providerValidationTarget`, `practiceStoreConfig`, `protectedDestination`, ledger and accounting-sync stores. | `cvrlhixxczerytiocxid` |
| Repository | No other real Supabase project ref appears. `abcdefghijklmnopqrst` is a test fixture only. | n/a |
| `docs/development/master-recovery-7.8-report.md` §5 | The Supabase connector available to agents reaches a different project, not `cvrlhixxczerytiocxid` | Unnamed second project |

**Conclusion so far:** the deployed frontend and the repository agree that `cvrlhixxczerytiocxid`
is production. The production API is served by Render (`api.artaxserv.com`), not Railway. The
masterplan's Railway backend (`railway.json`, added in Master Recovery 7.6) is not what the live
site calls.

## 2. What is not established (needs owner authorization for read-only access)

1. Which Supabase project the Render service `taxguard-h8w9` uses (`SUPABASE_URL`). Needs Render dashboard access; no Render tool is available to agents.
2. Whether a Railway TaxGuard service exists, and which `SUPABASE_URL` it carries (Railway `list-services` and `list-variables`, read-only).
3. The GitHub repository variables `VITE_SUPABASE_URL` and `VITE_API_BASE_URL` used by `deploy-pages.yml` (`gh variable list`, read-only). The live bundle implies `cvrlhixxczerytiocxid` and `https://api.artaxserv.com`.
4. Which organization owns `cvrlhixxczerytiocxid`, and which project the agents' Supabase connector reaches (Supabase `list_projects`, metadata only).
5. Production migration history of `cvrlhixxczerytiocxid` compared with `supabase/migrations/` (Supabase `list_migrations`, read-only). This is what decides schema compatibility for the 7.8 and 7.9 migrations.

## 3. Discrepancies to resolve

- **Backend host:** the masterplan says Railway; production is Render. Either move production to Railway in a reviewed cutover (a new `VITE_API_BASE_URL` and a Pages rebuild), or update the masterplan.
- **Second Supabase project:** the agents' connector reaches a project that is not `cvrlhixxczerytiocxid`. Until its role is recorded (staging? abandoned?), no agent should treat it as production or apply migrations to it.
- **Legacy API domain:** the live bundle calls `api.artaxserv.com`, which `src/supabase/protectedDestination.ts` lists as a protected legacy host.
