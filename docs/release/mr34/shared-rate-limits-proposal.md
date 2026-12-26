# Shared rate limits — proposal (MR34 Phase 4)

Status: **implemented and tested locally; the migration and the production switch need separate owner approval.** Nothing hosted was changed.

## Why

Today every limiter counts in the memory of one server process (`StaffAccessRateLimit`, the administrator recovery limiter, the local application's `checkRateLimit`). With two or more instances, or after a restart, an attacker gets a fresh allowance on each. The database already limits some writes on its own (security events, registration attempts), but sign-in, registration, recovery, staff access and the public forms depend on the process limits.

## Choice: PostgreSQL, not Redis

| | PostgreSQL function | Redis |
| --- | --- | --- |
| New infrastructure | none (same Supabase database) | a new service, credentials, monitoring and backup decision |
| Atomic decision | one `INSERT … ON CONFLICT DO UPDATE` per request; concurrent callers serialize on the counter row | `INCR` + `EXPIRE` |
| Cost per request | one round trip, about 1–3 ms on the same region | under 1 ms |
| Fits the review process | yes: a proposal migration with manifest, rollback and grant checks | outside it |

The request volume of a tax practice portal is small, so the PostgreSQL round trip is acceptable. The store is an interface (`RateLimitStore`), so a Redis store can be added later without changing the routes.

## What is in the change

| Part | File |
| --- | --- |
| Migration proposal: counter table, `taxguard_rate_limit_hit`, `taxguard_rate_limit_purge`, grants | `docs/proposed-migrations/20261221090000_taxguard_shared_rate_limits.sql` |
| Rollback | `docs/proposed-migrations/rollback/20261221090000_taxguard_shared_rate_limits.rollback.sql` |
| Limiter, policies, stores, middleware | `src/server/security/sharedRateLimit.ts` |
| Process default and startup check | `src/server/security/sharedRateLimitDefault.ts` |
| Wiring (after each route's own process limit) | staff access, public consultation, public contact routes; production startup check |
| Tests | `src/tests/sharedRateLimit.test.ts` (12), `src/tests-db/sharedRateLimit.db.test.ts` (5, real PostgreSQL) |

## Policies

| Policy | Limit | Window | Key | If the shared store fails |
| --- | --- | --- | --- | --- |
| `auth.login.ip` | 30 | 1 min | IP | count in this process |
| `auth.login.account` | 10 | 15 min | account | count in this process |
| `auth.register.ip` | 8 | 1 min | IP | refuse (503) |
| `auth.register.tenant` | 200 | 1 h | tenant | count in this process |
| `auth.recovery.ip` | 5 | 15 min | IP | refuse (503) |
| `auth.recovery.account` | 3 | 1 h | account | refuse (503) |
| `staff.access.ip` | 20 | 1 min | IP | refuse (503) |
| `public.consultation.ip`, `public.contact.ip` | 5 | 10 min | IP | count in this process |
| `api.user.endpoint` | 120 | 1 min | user + endpoint | count in this process |
| `api.tenant` | 3,000 | 1 min | tenant | count in this process |

The login, registration and recovery policies are defined and tested, but not yet attached to routes. Sign-in and recovery run through Supabase Auth, which applies its own limits; attaching ours is a follow-up once the migration is approved.

## Security properties (tested)

- Keys are HMAC-SHA-256 under `TAXGUARD_RATE_LIMIT_KEY_SECRET`, so the table never holds an IP, e-mail, tenant or user id, and cannot be reversed by hashing all IPv4 addresses. The table also rejects any key that is not 64 hex characters.
- Exactly `limit` requests are admitted per window under concurrency: 60 simultaneous calls on 30 connections admit 25 of 25.
- Refused requests do not grow the counter past `limit + 1`.
- `anon` and `authenticated` cannot read the table or call the functions; `service_role` can only execute the two functions. RLS is on with no policies.
- Functions are `SECURITY DEFINER` with a pinned `search_path` and a 2-second statement timeout.
- Malformed policy names, hashes, limits and windows are rejected (`RATE_LIMIT_INVALID_ARGUMENT`).
- A shared store with a missing or short secret stops the production server at startup.
- Failure messages name the policy and error code only.

## Known limits

- Fixed windows admit up to twice the limit across a window boundary. Acceptable for abuse control; a sliding window can replace it later.
- The memory store, when full, refuses new keys rather than forgetting live counts.

## Expiry and clean-up

Each row expires two windows after it starts. `taxguard_rate_limit_purge(10000)` deletes expired rows in bounded batches; schedule it every 10 minutes (pg_cron or the existing job runner) after approval.

## Roll-out (each step needs approval)

1. Approve the migration and apply it to **staging**; run the database suite there.
2. Set `TAXGUARD_RATE_LIMIT_KEY_SECRET` (32+ random characters) and `TAXGUARD_RATE_LIMIT_STORE=database` on staging; check 429 and 503 behaviour.
3. Schedule the purge.
4. Repeat for production.

Rollback: unset `TAXGUARD_RATE_LIMIT_STORE` (servers fall back to process limits at once), then run the rollback file. The counters are not business or audit data.
