# 10. Hosted services, checked on 2026-12-23

**Read-only. Nothing was changed, and no setting value was read.**

| Service | Checked | Result |
| --- | --- | --- |
| Website (GitHub Pages) | Address, HTTPS, published version | Online. Commit `e1f17886`, 2026-12-04 |
| API (Railway) | Status and smoke test without sign-in | Online, 0 failures in 7 days. Commit `dbb682fd`, 2026-12-05. 6 of 6 checks passed |
| Database (Supabase) | Not contacted; this needs the owner's permission | **Not checked** |
| Stripe, Google Document AI, email (Resend), calendar | No account or key was used | **Not checked**; tested with stand-ins only |
| Alerts | No receiving address is known | **Not set up** |

## What this means

- **The live site and API are older than all work since MR33.** The repairs in pull requests 125, 126 and 127 are not live.
- Website and API come from different commits. The next release should publish both from one commit.
- The production environment on GitHub has no approval rule. Adding one is recommended.
- The Railway project also runs a small service called `public-html-hello`. The owner should say whether it is needed.

## Needed to check the rest

1. Permission for a separate staging database, and its address.
2. Test accounts at Stripe, the email provider and Google.
3. A receiving address and a person for alerts.
