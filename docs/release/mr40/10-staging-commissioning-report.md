# 10. Staging commissioning (MR40)

**Staging does not exist. It was prepared and rehearsed on one computer only.** Creating it costs money and needs the owner. The step-by-step runbook is `docs/release/mr39/14-staging-deployment-recovery-runbook.md`; it still applies.

| Topic | Local rehearsal | On staging |
| --- | --- | --- |
| Configuration | Missing or wrong settings are refused | Not done |
| Migrations | All applied; release candidate passed | Not done |
| Sign-in, MFA, recovery | Browser suites with stand-in identity | Not done |
| Separation of clients | Replay and database suites | Not done |
| Providers | Stand-ins | BLOCKED |
| Browser workflows | 284 tests on the built website | Not done |
| Security headers and page policy | Sent and tested; the policy blocked nothing the site needs | Check on the real address |
| HTTPS | Browsers are told to use HTTPS only; the certificate comes from the host | Not done |
| Health, readiness, version | Production start check passed | Not done |
| Monitoring and logs | Written; metrics tested | Not done |
| Alerts | Signed delivery tested with a stand-in | Needs an address and a person |
| Backup and restore | Passed; report 9 | Not done |
| Rollback, recovery | Passed; report 9. Cut database connections: report 11 | Not done |

## New for the first deployment

- The website carries its own page policy. It allows only the API and Supabase addresses given at build time. **Build the website with the right addresses**, or sign-in is blocked.
- The host must send `X-Frame-Options` itself. A policy inside a page cannot do that, and GitHub Pages cannot send headers.

## Synthetic data

Staging gets invented people only. `scripts/staging/build-synthetic-seed.mjs` creates them.
