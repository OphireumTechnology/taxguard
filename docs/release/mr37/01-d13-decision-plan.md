# 1. D13: plan for one authoritative database

**Status: recommended, waiting for the owner's approval. Nothing here has been applied.** No ported table or function was written, because that depends on this decision.

## Recommendation

Make the Supabase PostgreSQL schema the only production database. Keep the local PostgreSQL application for development, port the behaviour production needs, then retire it.

Production already serves only Supabase-backed routes, and all 196 of its tables have row level security. The local schema has none.

## Table ownership

Measured from the database and the server code (`npx tsx scripts/release/table-ownership.ts <file>`). The full list, with the functions and modules for each table, is in `evidence/table-ownership.json`.

| Domain | Tables | Written by functions | Written by server code | Read only | Unused |
| --- | --- | --- | --- | --- | --- |
| Identity, staff access and sessions | 16 | 11 | 5 | 0 | 0 |
| Clients, onboarding and engagements | 28 | 22 | 1 | 2 | 3 |
| Cases and workflow | 19 | 14 | 0 | 1 | 4 |
| Documents and evidence | 10 | 10 | 0 | 0 | 0 |
| Ledger and accounting | 26 | 15 | 0 | 2 | 9 |
| Billing | 9 | 9 | 0 | 0 | 0 |
| Tax, returns, filing and reports | 38 | 24 | 0 | 7 | 7 |
| After filing: monitoring, archive, renewal | 5 | 0 | 0 | 1 | 4 |
| Audit and idempotency | 3 | 1 | 0 | 0 | 2 |
| AI workforce | 42 | 2 | 20 | 16 | 4 |
| **Total** | 196 | 108 | 26 | 29 | 33 |

**Rule to approve:** each table has one owning domain. Business tables are written only by their domain's functions. Server code may write directly only to the 26 tables that already work that way (the AI ledger and registration).

### Finding: 33 canonical tables are unused

No database function and no server code of the production application names them. Most come from the first core migration and were later replaced, for example `taxguard_chart_of_accounts` by `taxguard_ledger_accounts`.

`ai_authoritative_actions`, `ai_data_classifications`, `ai_verification_evidence`, `ai_verifications`, `taxguard_accounting_periods`, `taxguard_accounting_sync_states`, `taxguard_approvals`, `taxguard_archive_manifests`, `taxguard_bank_reconciliations`, `taxguard_bank_transactions`, `taxguard_book_to_tax_adjustments`, `taxguard_chart_of_accounts`, `taxguard_draft_returns`, `taxguard_engagement_dossiers`, `taxguard_exceptions`, `taxguard_filing_packages`, `taxguard_government_feedback`, `taxguard_idempotency_records`, `taxguard_journal_entry_lines`, `taxguard_monitoring_items`, `taxguard_mutation_idempotency`, `taxguard_notification_preferences`, `taxguard_notifications`, `taxguard_planning_scenarios`, `taxguard_reconciliation_exceptions`, `taxguard_reconciliations`, `taxguard_renewal_records`, `taxguard_repeat_cases`, `taxguard_reports`, `taxguard_resolution_cases`, `taxguard_reviews`, `taxguard_signature_packages`, `taxguard_tax_records`

**Do not drop them yet.** The hosted database may hold rows in them. Check that first, then retire them in a separate approved change. The check cannot see names built at run time.

### Correction to the MR36 mapping

These local tables were mapped to a canonical table that nothing uses. An empty table is a place to store data, not working behaviour:

| Local table | MR36 result | Canonical tables |
| --- | --- | --- |
| `taxguard_annual_rollovers` | partial | `taxguard_repeat_cases` (unused), `taxguard_renewal_records` (unused) |
| `taxguard_idempotency_keys` | equivalent | `taxguard_mutation_idempotency` (unused), `taxguard_idempotency_records` (unused) |
| `taxguard_professional_reviews` | equivalent | `taxguard_reviews` (unused), `taxguard_tax_return_qc_reviews`, `taxguard_tax_return_final_authorizations` |
| `taxguard_renewals` | partial | `taxguard_renewal_records` (unused) |
| `taxguard_reviewed_facts` | equivalent | `taxguard_tax_conclusions`, `taxguard_tax_conclusion_links`, `taxguard_tax_records` (unused) |
| `taxguard_sync_authorizations` | partial | `taxguard_accounting_write_authorizations`, `taxguard_accounting_sync_states` (unused) |

For approvals, reviewed facts and idempotency, the working behaviour is in other functions, so no new table is needed. Renewal, rollover, monitoring, filing and signature delivery still need functions (MR36 report 4).

## Identity

| Topic | Proposed rule |
| --- | --- |
| Who signs in | Supabase Auth is the only production identity. The server checks each token with Supabase |
| Link to the application | `uid` in `taxguard_identities` (unique) and `taxguard_members` (unique per tenant) |
| Role and client | `taxguard_members` only. A role claim in a token is never trusted |
| Sessions | `taxguard_sessions` holds a hash of the token, never the token |
| Local passwords | Never migrated. Local sign-in stays refused in production (D37) |
| To settle | `taxguard_users` holds a second copy of the email and Supabase user id for registration. Decide whether to keep it as a registration record or merge it |

## Row level security

- Keep it on for every table. 40 tables have 57 policies; the other 156 have none, so they admit no browser role.
- `anon` and `authenticated` have no table privileges and cannot run any function. Keep it that way: the browser talks to the server, not to the database.
- A hosted project adds default privileges of its own. Compare its real grants with `docs/release/mr36/evidence/access-inventory.json` before the first batch.

## Functions

- Every new function checks tenant, role, assignment and tax year, locks its row, takes a version and an idempotency key, writes an audit entry and pins its search path.
- Only `service_role` may run it.
- The missing functions and their rules are listed in `docs/release/mr36/04-d13-architecture-decision.md`.

## Data migration

| Source | What moves |
| --- | --- |
| Local development databases | Nothing. They hold synthetic data only |
| Hosted Supabase project | Nothing moves, but its state is unknown. Before any batch: read-only fingerprint, row counts, and the violation queries for the 13 unvalidated constraints |
| Local-only behaviour | Ported as new functions with their tests, not as data |

## Order, after approval

1. Record the decision and the ownership rule.
2. Compare the hosted schema, read-only.
3. Port in this order: filing and acknowledgment, monitoring, notices, renewal, rollover. Each gets a rollback and a rehearsal.
4. Apply to staging, one batch at a time.
5. Retire the local application and the unused tables in separate changes.

## Decisions needed

1. Is Supabase the authoritative database, with the ownership and identity rules above?
2. Keep or merge `taxguard_users`?
3. Do job applications (`taxguard_career_applications`) belong in this product?
