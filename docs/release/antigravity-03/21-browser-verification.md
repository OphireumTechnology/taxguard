# 21 — Browser Verification

Executed locally on Windows using installed Microsoft Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) with synthetic users and isolated temporary PostgreSQL instances (no `.env` files, no external providers).

| Profile | Local Result (this branch) | Duration | Coverage |
|---|---|---|---|
| `superadmin` | **PASS — 1/1 file, 30/30 tests** | `47.17s` | TOTP MFA sign-in, all 13 command-center modules & direct routes, canonical routing, own account security, dashboard inspection + audit, authority boundaries, recovery refusal, sign-out |
| `audit` | **PASS — 3/3 files, 21/21 tests** | `424.33s` | Full menu/tab sweep for every role, canonical route audit desktop (1440px) & phone (375px) for every role, all 10 staff-login redirects |
| `default` | **PENDING HOSTED CI** (not run locally due to ~37 min runtime) | — | Runs automatically on GitHub Actions draft PR (`Browser acceptance (default, synthetic users)`) |
| `provider` | **PENDING HOSTED CI** (not run locally due to ~11 min runtime) | — | Runs automatically on GitHub Actions draft PR (`Browser acceptance (provider, synthetic users)`) |
| `AI workforce browser` | **PENDING HOSTED CI** | — | Runs automatically on GitHub Actions draft PR (`AI workforce browser tests (synthetic data only)`) |

No passing browser result from the earlier MR47 baseline (`b633a7a2` / `c06bd13e`) is claimed as evidence for this Antigravity candidate commit.
