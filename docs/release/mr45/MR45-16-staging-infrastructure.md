# 16. Staging package

**Prepared, not created. NO-GO** until the owner revokes the keys, decides D13 and approves the cost.

## Structure

```mermaid
flowchart LR
  P[Test person] -->|HTTPS| W[Website, static files]
  P -->|HTTPS| S[API server]
  S -->|server key| D[(Supabase staging: data, sign-in, private files)]
  S -.->|off| X[Payments, signature, filing, AI, email]
  S -->|signed message| A[Person on call]
```

## Plan

| Part | Plan |
| --- | --- |
| Separate from production | Own project, own secrets, own address. The check of the settings refuses the production project |
| Settings | 144 names, without values, in `.env.example`. Check: `npx tsx scripts/staging/check-staging-config.ts --config-file <file>` |
| Database | 137 changes in batches, order in `docs/development/staging-migration-manifest.json`, fingerprint after each batch |
| Backup | Before every batch; one restore into an empty project before acceptance |
| Way back | `docs/release/mr39/14-staging-deployment-recovery-runbook.md` |
| Providers | Test accounts only, one after the other |
| Address and HTTPS | A subdomain of the owner; certificate from the host |
| Security headers | Set by the server and the build; `npm run smoke:production-boundary` checks them |
| Watching | `/api/health`, `/api/ready`, alerts to one person, lines for slow requests |
| Logs | 30 days proposed, no personal data. **The owner decides** |
| People | Invented only: `scripts/staging/build-synthetic-seed.mjs` |
| First check | Health, version, sign-in with authenticator, one document, one invoice, sign-out |

## Cost per month, estimate

Prices published by the providers, read on 26 December 2026. They can change; check them before you order.

| Item | Small | With recovery to any minute |
| --- | --- | --- |
| Supabase Pro, one project | 25 USD | 25 USD |
| Larger database computer needed for that recovery | - | about 5 USD |
| Recovery to any minute, 7 days | - | 100 USD |
| Railway Pro, includes 20 USD of use | 20 USD | 20 USD |
| Email, alerts | Free levels may be enough; not checked | Same |
| **Together** | **about 45 USD** | **about 150 USD** |

Sources: [Supabase prices](https://supabase.com/pricing), [Supabase recovery](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery), [Railway prices](https://docs.railway.com/pricing/plans). Synthetic data does not need recovery to any minute; production does.

## Accepted when

1. Sign-in, authenticator and recovery work for every role.
2. The browser suites pass there (R15 needs a change first).
3. One batch was undone and one backup restored.
4. An alert reached a person.
5. No provider, payment or filing is live.
