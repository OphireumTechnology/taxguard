# 2. The starting numbers, checked

"Independent" means: calculated again from the source and a new run. It was done by the same developer, not by an outside person.

| Given number | Checked | Result |
| --- | --- | --- |
| 230 requirements | Rows of `docs/taxguard-master-traceability.json` | 230, right |
| 130 implemented, 60 validated | Same file | Right as written, but many texts are out of date (report 6) |
| 100 not implemented | 24 missing, 68 wait for a policy, 8 for a service | Misleading: many of these rows have working code |
| 7,403 tests, 37 parts | Run of `6020d7dd` | Right. Now 7,744 |
| 28 gaps | Register of MR50 | 27 now. R14 is closed in this branch |
| 60 agents, 0 certified | Measured again | Right |
| 18 stages | Matrix | Right. Names and order are unchanged |

R14: A production server with development settings still starts. The repair of pull request 126 is contained here, and the tests show that such a server refuses to start.
