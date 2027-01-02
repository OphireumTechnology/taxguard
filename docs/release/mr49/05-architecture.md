# 5. How the diagnostics are built

| Part | Task | File |
| --- | --- | --- |
| List of checks | Names each check, its weight, its source and who may repair it | `src/shared/diagnosticCatalog.ts` |
| Database part | Measures the database and keeps runs, findings and history | `docs/proposed-migrations/20261226160000_taxguard_diagnostics.sql` |
| Evidence | Turns the record of a complete check into results for one commit | `src/server/diagnostics/evidence.ts` |
| Addresses | 5, for administrators with a two-step session | `src/server/routes/diagnostics.routes.ts` |
| Page | Administration, "Diagnostics" | `src/components/admin/DiagnosticsPanel.tsx` |
| Repair tool | Works only in a development copy | `scripts/diagnostics/repair.mjs` |

## Three sources of evidence

| Source | What it can show |
| --- | --- |
| Database | Structure and rights; own practice only for cases, jobs and letters |
| Running server | States and counters it already keeps |
| Record of the complete check | Tests, build, migrations, checks at GitHub. Valid only for exactly the running commit |

A missing, changed or foreign record gives "Not measured", never "passed".

No language model takes part. One could later explain a finding. It may not decide one.
