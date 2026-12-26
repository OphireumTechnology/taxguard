# 6. Database verification (MR39)

PostgreSQL 17 in a disposable local database, built from all migrations. No hosted database was opened.

## Inventory

| Item | Count |
| --- | --- |
| Functions the production server can call | 284 (281 in MR38, three new for stored reports) |
| Tables | 198 |
| Migrations in order | 136 |

Each function and table was checked: browser roles cannot call or read any of them, row-level security is on, and every function with owner rights has a fixed search path. Evidence: `evidence/function-privileges.json`.

## Authorization

Every authorized request was sent again by people without the right: 17,704 requests, 0 failures. 234 functions refused all of them, 27 allowed only listed roles, 3 answered without client data. The replay does not apply to the other 20; the evidence file gives the reason for each.

## The same request twice at the same moment

Each writing call of the test suites was sent twice at once on two connections, then once more, and the results compared.

| Result | Functions | Meaning |
| --- | --- | --- |
| Safe | 141 | The second copy was refused, or returned the first result |
| Counted again | 31 | Counts or records again, as it also does later: a note, a view, a new assessment |
| Reads only | 110 | Writes nothing |
| Not called | 2 | Not sent twice by this tool |

Evidence: `evidence/simultaneous-use.json`. The requests of the browser suite in it were recorded on `85c1825a`; the database functions have not changed since.

**Repaired:** identical tax rule sets, form rules, return templates and bank imports sent at once were stored as separate work (D64, D67).

**Limit:** the test covers the same request twice. Different requests at once are covered only where a suite does it: invitations, approvals, payments, uploads, assignments.
