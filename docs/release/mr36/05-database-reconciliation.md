# 5. Database reconciliation (MR36)

Built from the repository on disposable PostgreSQL. **Nothing hosted was read or changed**, so the hosted database may differ.

| | Local | Supabase |
| --- | --- | --- |
| Tables / columns | 53 / 665 | 196 / 2,578 |
| Constraints / indexes | 192 / 73 | 1,231 / 446 |
| Triggers | 0 | 145 |
| Functions | 5 | 542 (429 SECURITY DEFINER) |
| Tables with row level security | 0 | 196 |
| Row level security policies | 0 | 57, on 40 tables; the other tables admit no browser role at all |
| Table privileges for browser roles (`anon`, `authenticated`) | 0 | 0 |
| Functions the browser roles can run | 0 | 0 |
| Role memberships of `anon`, `authenticated`, `service_role` | none | none |

- 30 names are shared; all 30 differ. No function signature is shared. The per-table comparison is in `docs/release/mr35/05-database-reconciliation.md` and its evidence file, and the schema has not changed since.
- The privilege counts are for the schema the migrations build in the test database. A hosted Supabase project adds default privileges of its own, so compare them there. Evidence: `evidence/access-inventory.json`.
- Storage policies live only on the hosted project and could not be compared.

## Thirteen unvalidated constraints

They were added `NOT VALID`, so they check new rows but not old ones. `scripts/staging/not-valid-review.mjs` lists them and writes read-only queries that count violating rows; `notValidReview.db.test.ts` tests it. Validate each one only after its query returns 0 on the hosted database. That needs the owner's access.

## Requirements

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 02.01 | Tables, columns, types, nullability, keys, unique and check constraints, indexes compared | COMPLETE AND VERIFIED | `schemaReconciliation.db.test.ts`; report 5 |
| 02.02 | Functions, signatures and triggers compared | COMPLETE AND VERIFIED | Same |
| 02.03 | RLS policies, grants and role memberships reconciled | COMPLETE AND VERIFIED | Local schema has none; canonical counts in report 5 |
| 02.04 | Storage policies reconciled | BLOCKED BY OWNER AUTHORIZATION | Bucket policy exists only on the hosted project; no read access |
| 02.05 | Audit relationships, tenant and tax-year isolation | COMPLETE AND VERIFIED | Database suite, incl. `engagementScopedAccess`, `ledgerYearScope`, `composition` |
| 02.06 | All 23 local-only tables mapped to canonical entities | COMPLETE AND VERIFIED | 19 equivalent, 3 partial, 1 without a counterpart; `evidence/d13-local-table-mapping.json` |
| 02.07 | Supabase accepted as the authoritative schema (D13) | BLOCKED BY OWNER AUTHORIZATION | Owner decision; report 4 |
| 02.08 | Rollback scripts for the existing proposals | PARTIALLY IMPLEMENTED | Few proposals have a script (report 3, gap 8) |
| 02.09 | Migration proposals and rollbacks for the partial and missing concepts | BLOCKED BY ARCHITECTURAL APPROVAL | The brief allows these only after D13; design contracts in report 4 |
