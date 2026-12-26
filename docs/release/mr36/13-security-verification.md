# 13. Security verification (MR36)

Local results on synthetic data. **No outside penetration test has been done.**

## Leaked keys: owner action needed

GitHub secret scanning alerts 1 and 2 are open: two Google API keys, both marked publicly leaked. This repository is public, so this report does not say where they are; the alerts do.

The keys belong to a setup that has since been removed, and neither is in the current code. Revoke both in Google Cloud and check their past usage, then close the alerts. The alerts were read, not dismissed, and no value is repeated here. Earlier reports missed them because they scanned the current files and the new commits only.

Dependabot alerts are off and code scanning has never run. Both are repository settings for the owner.

## Checks on `08fbc12d`

- `npm audit`: 0 high or critical. Secret scan of the current files: 0 findings.
- Production boundary: 97 checks passed.
- All 196 tables have row level security, and every SECURITY DEFINER function has a pinned search path.

## Areas

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 10.01 | Authentication | COMPLETE AND VERIFIED | Local; report 13 |
| 10.02 | MFA | COMPLETE AND VERIFIED | Local; report 13 |
| 10.03 | Session security | COMPLETE AND VERIFIED | Local; report 13 |
| 10.04 | JWT validation | COMPLETE AND VERIFIED | Local; report 13 |
| 10.05 | Tenant isolation | COMPLETE AND VERIFIED | Local; report 13 |
| 10.06 | Role-based authorization | COMPLETE AND VERIFIED | Local; report 13 |
| 10.07 | RLS | COMPLETE AND VERIFIED | Local; report 13 |
| 10.08 | Function grants | COMPLETE AND VERIFIED | Local; report 13 |
| 10.09 | Pinned SECURITY DEFINER search paths | COMPLETE AND VERIFIED | Local; report 13 |
| 10.10 | File upload security | COMPLETE AND VERIFIED | Local; report 13 |
| 10.11 | Private storage | BLOCKED BY OWNER AUTHORIZATION | Hosted bucket policy cannot be read |
| 10.12 | Shared rate limiting | COMPLETE AND VERIFIED | Local; report 13 |
| 10.13 | Callback authentication | COMPLETE AND VERIFIED | Local; report 13 |
| 10.14 | Audit-chain integrity | COMPLETE AND VERIFIED | Local; report 13 |
| 10.15 | Idempotency | COMPLETE AND VERIFIED | Local; report 13 |
| 10.16 | Maker-checker separation | COMPLETE AND VERIFIED | Local; report 13 |
| 10.17 | Approved-return immutability | COMPLETE AND VERIFIED | Local; report 13 |
| 10.18 | Dependency security | COMPLETE AND VERIFIED | Local; report 13 |
| 10.19 | Secret exposure | BLOCKED BY OWNER AUTHORIZATION | Current code clean; **2 Google API keys are public in Git history** and must be revoked |
| 10.20 | Error redaction | COMPLETE AND VERIFIED | Local; report 13 |
| 10.21 | Production environment boundaries | COMPLETE AND VERIFIED | 97 checks |
| 10.22 | 13 unvalidated constraints investigated | BLOCKED BY OWNER AUTHORIZATION | Review tool and test exist; validating needs hosted data |
| 10.23 | D23 options documented | COMPLETE AND VERIFIED | Report 13; no rewrite done |
| 10.24 | GitHub alerts reviewed | COMPLETE AND VERIFIED | 2 secret alerts open; Dependabot off; no code scanning |
| 10.25 | Outside penetration test | BLOCKED BY OWNER AUTHORIZATION | Not commissioned |

The test for each area is named in `docs/release/mr35/07-security-acceptance-report.md`.

## D23: old database files in Git history

| Option | Effect | Cost |
| --- | --- | --- |
| A. Leave the history, rotate every exposed value | Ends the practical risk | Demo password hashes stay visible |
| B. Rewrite the history (`git filter-repo`) and force-push | Removes the files from new clones | Every commit id changes: 56 open pull requests, all clones and all evidence that quotes a commit break. Forks and GitHub's cached copies need separate removal |
| C. Start a clean repository, archive this one privately | Clean public history | Pull requests, issues and links are lost |

**Recommendation: A now.** Consider B only after the pull requests are decided. No history was rewritten.
