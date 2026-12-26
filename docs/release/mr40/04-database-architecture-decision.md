# 4. Database architecture: decision D13 (MR40)

**D13 is still open. Nothing that cannot be undone was changed.**

## Connections today

| Connection | Used by | State |
| --- | --- | --- |
| Supabase service client | Production routes | Official candidate. Now has a time limit for each call (D77) |
| Direct PostgreSQL pool | AI governance and the database checks | TLS required, at most 5 connections, queries stop after 10 s |
| Local schema (PGlite or PostgreSQL) | Development routes | Not mounted in production |
| Memory | Development stand-ins | Not used in production |

**Conflict:** some facts have two homes, the Supabase schema and the local schema. Production writes only to the first. A production route never falls back to the local schema or to memory.

## Structure, read from the built database

| Item | Result |
| --- | --- |
| Tables | 198, row-level security on all |
| Rights of browser roles on tables | None |
| Functions | 552, of which 435 run with owner rights; all have a fixed search path |
| Functions the production server can call | 284 |
| Triggers | 149, none switched off |
| Views | 2, no materialized view |
| Amounts stored as floating point | None |
| Foreign keys without an index of their own | 144. A possible limit with real amounts of data |

The server role can write directly to 53 tables. It can change or delete rows in 29 of them; deleting is limited to two test tables for tax rules. The server never shows this role to a browser. Fewer direct rights would be safer, and depend on D13.

## Separation

| Between | Evidence |
| --- | --- |
| Practices and clients | 17,704 requests sent again by people without the right, 0 failures |
| Tax years | `caseAssignmentRevocation`, `practiceClientDetailScope`, `taxConclusions`, `caseWorkpaperEvidence`, `ledgerReportHistory` |

## Options

| | A. Supabase (recommended) | B. The local schema | C. Both |
| --- | --- | --- | --- |
| Today | Production uses only this | Development only | Two copies of the same facts |
| Protection between clients | Enforced and tested in the database | Would have to be written | Only half protected |
| Missing work | Functions for filing, government answers, renewal and yearly rollover | All rules, history and separation | All of A, plus keeping both equal |
| Going back | Each change only adds, and has a rehearsed rollback | Hard once data has moved | Hard |

The answer belongs in `16-owner-approval-package.md`.
