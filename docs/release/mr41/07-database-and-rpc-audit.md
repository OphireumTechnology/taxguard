# 7. Database and RPC audit (MR41)

Read from the real catalogue of a local PostgreSQL database after all 136 migrations, not from the migration files. **MR41 adds no migration.**

| Check | Result |
| --- | --- |
| Tables without row security | None |
| Rights of the browser roles on tables, columns, sequences and functions | None |
| Privileged functions without a fixed search path | None |
| Fixed paths that search the temporary area first | None |
| Views that skip the reader's rights | None |
| Audit tables the server role can change or empty | None |
| Columns or functions with floating-point money | None |
| Production functions that exist | 284 of 284 |
| Requests repeated by people without the right | 17,704; none answered wrongly |
| Requests sent twice at the same moment | No duplicate and no raw database error in 260 functions. **22 more were not covered in this run**; MR43 covers them |
| Foreign keys without an index | 144 (R19) |

The browser roles may create temporary tables, which is PostgreSQL's default. It gives nothing here, because every privileged function searches the temporary area last.

Evidence: `evidence/function-privileges.json`, `evidence/authorization-replay.json`, `evidence/simultaneous-use.json`.
