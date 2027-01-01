# 8. How the diagnostics are built

| Part | Task | File |
| --- | --- | --- |
| List of checks | Names each check, its weight, its source and who may repair it | `src/shared/diagnosticCatalog.ts` |
| Database part | Measures the database and keeps runs, findings and history | `docs/proposed-migrations/20261226160000_taxguard_diagnostics.sql` |
| Stored records | Compares assignments, books, invoices and documents | `docs/proposed-migrations/20261227120000_taxguard_diagnostic_records.sql` |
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

## What each finding tells

Its number, part, weight, version, environment, time, evidence, the expected state, how to measure it again, its effect, who may repair it, how the repair is proven, and its step. It says whether a fault is proven, suspected or outside our program.

## The checks

| Check | What must be true | Weight | Source | Result for `6020d7dd` |
| --- | --- | --- | --- | --- |
| DAG01-01 | The program code has no type errors | High | Repository | Passed |
| DAG01-02 | Unit and interface tests pass | High | Repository | Passed |
| DAG01-03 | No known weakness in the packages used | High | Repository | Passed |
| DAG02-01 | Every table has row security switched on | Critical | Database | In the system |
| DAG02-02 | Functions with raised rights use a fixed search path | High | Database | In the system |
| DAG02-03 | No index is broken | High | Database | In the system |
| DAG02-04 | Every rule for stored data has been checked against the existing rows | Medium | Database | In the system |
| DAG02-05 | Every table has a primary key | Medium | Database | In the system |
| DAG02-06 | Database tests pass and cover every function that is called | High | Repository | Passed |
| DAG02-07 | Repeated and simultaneous requests are safe | High | Repository | Passed |
| DAG03-01 | Browser roles cannot run functions with raised rights | Critical | Database | In the system |
| DAG03-02 | Browser roles cannot write to tables directly | Critical | Database | In the system |
| DAG03-03 | No security event was lost | High | Runtime | In the system |
| DAG03-04 | No secret in files, new commits or the website | Critical | Repository | Passed |
| DAG03-05 | Forbidden requests are refused, across practices, clients and roles | Critical | Repository | Passed |
| DAG03-06 | Every open case is assigned to people who still work here | High | Database | In the system |
| DAG04-01 | All 61 agents are defined and A39 stays reserved | High | Runtime | In the system |
| DAG04-02 | No agent decision was made by the person who ran the agent | High | Database | In the system |
| DAG04-03 | No agent job has failed or stopped halfway | Medium | Database | In the system |
| DAG04-04 | Agents work through the screens and refuse forbidden use | High | Repository | Passed |
| DAG05-01 | The stage of each case agrees with its history | High | Database | In the system |
| DAG05-02 | Preparer and reviewer of a case are different people | High | Database | In the system |
| DAG05-03 | No background job is stuck after its last attempt | Medium | Database | In the system |
| DAG05-04 | The way from the documents to the tax form passes again and again | High | Repository | Passed |
| DAG05-05 | Debits and credits of every journal entry agree with each other and its total | High | Database | In the system |
| DAG05-06 | Every invoice agrees with its lines, credits and payments | High | Database | In the system |
| DAG05-07 | Every stored document has a checksum and was never found different from its upload | High | Database | In the system |
| DAG05-08 | The stored files of every sealed case were compared with their checksums | Medium | Database | In the system |
| DAG06-01 | No letter from a tax office is overdue | High | Database | In the system |
| DAG06-02 | Requirements, controls and brand rules agree with the code | Medium | Repository | Passed |
| DAG07-01 | Client, accountant, reviewer and manager portals pass in the browser | High | Repository | Passed |
| DAG07-02 | Administrator portals and every menu pass in the browser | High | Repository | Passed |
| DAG07-03 | This server has answered without internal errors since its start | High | Runtime | In the system |
| DAG07-04 | The server keeps answering when many people use it | Medium | Repository | Passed |
| DAG08-01 | The program can be built | High | Repository | Passed |
| DAG08-02 | Generated files and rules for integration are current | Medium | Repository | Passed |
| DAG08-03 | All checks at GitHub passed for this commit | High | Repository | Not measured |
| DAG09-01 | Migrations apply in order and can be taken back | Critical | Repository | Passed |
| DAG09-02 | Backup and restore work | Critical | Repository | Passed |
| DAG09-03 | The database has every part this server needs | Medium | Runtime | In the system |
| DAG10-01 | No critical or high release blocker is open | Critical | Repository | **R1, R2, R3, R4, R5, R6, R7** |

"In the system" means: the running server or its database answers it on the page of the administrator.
