# 3. MR37 release-blocker plan

**Production: NO-GO. Staging: NO-GO until authorized.** Hosted migrations and production deployments stay disabled. The production gate still has no approved proposal.

## Order of work

| # | Blocker | State | Who | Done when |
| --- | --- | --- | --- | --- |
| 1 | Two leaked Google API keys | **Open. Urgent** | Owner | Both revoked, usage checked, alerts closed |
| 2 | Rollback scripts | **Done locally** (report 2) | Engineering | Rehearsed on a staging copy |
| 3 | D13, the authoritative database | Plan ready (report 1) | Owner | Decision recorded |
| 4 | Staging environment | Plan ready (MR36 reports 16 and 17) | Owner | Its acceptance list passes |
| 5 | Migration batches | Waiting for 3 and 4 | Owner approves, engineering applies | Each batch applied, rolled back once and fingerprinted in staging |
| 6 | Missing production functions | Waiting for 3 | Engineering | Filing, monitoring, notices, renewal and rollover ported and tested |
| 7 | Providers | Not started | Owner | See below |
| 8 | Outside security test | Waiting for 4 | Owner | High findings fixed and retested |
| 9 | 2025 tax figures | Not confirmed | CPA | Signed review |
| 10 | Retention and consent policy | Missing | Owner, counsel | Approved policy |
| 11 | Independent review of pull request 125 | Not started | Someone other than the author | Approved review |

Items 1, 3, 4, 9, 10 and 11 can start now, in parallel.

## 1. The leaked keys

1. In Google Cloud, find the project of each key. GitHub secret-scanning alerts 1 and 2 show which keys they are.
2. Check the usage of each key since it was first committed, including billing.
3. If something you run still uses a key, give it a new, restricted key first. Then delete the old key. If nothing does, delete it now.
4. Close the alert as revoked.

**Effect on this application:** the current code contains neither key. Google keys are read only from environment settings (`GEMINI_API_KEY`, `GOOGLE_CLOUD_VISION_KEY`, `GOOGLE_DRIVE_API_KEY`), and those integrations are off by default. The environment settings of hosted services were not read, so check whether one of them holds an old key.

## 7. Provider order

| Order | Provider | Why |
| --- | --- | --- |
| 1 | Supabase sign-in with MFA | Nobody can use staging without it |
| 2 | Private storage and malware scanner | Needed before any client file |
| 3 | Email and alert delivery | Invitations, recovery and on-call |
| 4 | Electronic signature | Opens stage 11 |
| 5 | Electronic filing | Opens stages 12 and 13. Start the EFIN/ETIN application early |

OCR, payments, bank data, SMS and hosted AI can wait.

## 11. For the reviewer

The pull request is too large to read line by line. Review these first: sign-in and MFA, access control, the production route gate, the rollback generator, and the return lock and approval rules. Start from `docs/release/mr36/03-defect-and-gap-register.md`.
