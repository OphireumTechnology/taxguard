# MR38 — staging identity and provider reservation hardening

Parent: MR37 integration candidate `a768f6a4ae790a17c94586abddc7f8aad11c12d6` (PR #125).
**Release disposition: NO-GO.** This is a review-only continuation; no route cutover, provider, hosted migration or deployment has been authorized by this change.

## Implemented

- Production startup refuses development-only configuration, fake malware scanning and sandbox signature/filing mode before server initialization. Diagnostics show names and fixed codes, never values.
- A staging runtime validates its complete staging configuration before starting. The production project reference is comparison metadata only; the staging API and database provider, both PostgreSQL aliases, tenant and origin must be independent. Reject query parameters that can override PostgreSQL connection destinations and TLS.
- Staging CORS and administrator/client recovery use only the configured staging origin. No fallback to a live recovery host. A staging build must include its validated `VITE_APP_ENV` and `VITE_AUTH_RECOVERY_REDIRECT_URL`; the server also requires the validated configuration metadata.
- Practice-store activation selects the exact separately confirmed staging destination when staging is configured, still requiring owner activation, schema verification and an approved route group. Production prerequisites are unchanged.
- Local signature/filing prototypes serialize provider reservations with the case lock. An ambiguous signature provider response retains the reservation and records a redacted audit event, rather than allowing another send.
- Reapproval, return-to-earlier-stage, fact changes and tax calculations cannot erase an unresolved external reservation or a transmitted filing; the entity-calculation path now applies the same return lock. An operator must reconcile unknown provider results before a new request. No reconciliation reset endpoint is exposed.

## Validation

An initial local targeted run passed 147 tests. The expanded run passed 185 tests across 13 files, including recovery, tenant/scoping-related workflow, staging, signature/filing and production routing tests. A subsequent regression also rejects PostgreSQL URI query overrides; final candidate CI is required. Typecheck and compiled build passed. The compiled production-boundary smoke suite passed 103 checks, branding passed 48 checks, and the current traceability and workspace secret-scan checks passed. These are synthetic/local results, not independent hosted acceptance. The workspace uses Node 24; CI is pinned to Node 22.

## Outstanding gates

- Owner: record D13 Supabase-only production authority and decide the registration-table and career-applications scope; approve isolated staging.
- Engineering after D13: canonical production functions and API contracts for signature, filing/acknowledgment, notices, monitoring, renewal and rollover; retain all existing release gates and create additive, reversible proposals with full SQL/RPC and browser tests.
- Owner: revoke the reported exposed Google credentials and investigate historical use. A passing current-tree scan does not close historical alerts.
- Owner and engineering: compare hosted schema safely, approve each migration batch, rehearse on isolated staging, prove rollback/recovery.
- Commission identity, private storage/scanning, email and other providers with live acceptance and professional/regulatory evidence; obtain independent security and PR review.
- Production release remains blocked pending all mandatory evidence and separate authorization.
