# 11. Database and RPC integrity report (MR43)

Read from the real catalogue of a local PostgreSQL database after all 137 migrations.

| Check | Result |
| --- | --- |
| Tables without row security | None |
| Rights of the browser roles on tables, columns, sequences and functions | None |
| Privileged functions without a fixed search path | None |
| Views that skip the reader's rights | None |
| Audit tables the server role can change or empty | None |
| Columns or functions with floating-point money | None |
| Production functions that exist | 284 of 284 |
| Requests repeated by people without the right | 17,968; one function was reported (`taxguard_create_session`): no rule, not a hole; see report 5 |
| Requests sent twice at the same moment | No duplicate and no raw database error |
| Changes without an audit entry | every function that changes business data writes an entry; two were repaired (D96). Reading receipts and counters write none, on purpose |
| Foreign keys without an index | 144 (R19) |

## New in MR43

Migration proposal `20261225100000` replaces two functions. Ticking a bank transaction and giving an account a tax category now write one audit entry in the same transaction; repeating the same request writes none. Rights and answers stay the same.

## D13

Which database holds the official records is not decided. Nothing irreversible was built. Decision form: `docs/release/mr38/03-d13-owner-decision-form.md`.

Evidence: `evidence/function-privileges.json`, `evidence/authorization-replay.json`, `evidence/simultaneous-use.json`.
