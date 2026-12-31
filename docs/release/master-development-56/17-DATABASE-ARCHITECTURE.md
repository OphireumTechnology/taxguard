# 17. Database

| Question | Answer |
| --- | --- |
| Migrations | 156, each one a proposal or an early core file. **We applied none to a hosted database** |
| Functions that the server calls | 319 |
| New table | `taxguard_case_workpapers`, closed to every role; only checked functions reach it |
| New functions for the server | 6: create, change, send, decide, list, and what waits |
| The official database (D13) | **Not decided.** Nothing irreversible was built |

## How a work paper is protected

- The text of a version never changes. The database refuses it, also for its owner.
- A decision cannot be taken back. A change is a new version.
- The preparer and the reviewer must hold a live assignment at that moment, and must be two people.
- Ten requests at once give one paper; numbers have no gap.
- Reviewed papers belong to the seal of the case file.

Functions: `18-DATABASE-FUNCTIONS.csv`. Migrations: `19-MIGRATION-INVENTORY.csv`.
