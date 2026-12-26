# 0. Computer readiness (MR45)

**Good enough to test, but drive C is too full.** 2.4 GB were free; 10 GB are the least we recommend, 20 GB are better.

| Item | Measured on 26 December 2026 |
| --- | --- |
| Drive C | 2.4 of 119 GB free |
| Drive D | 226 of 466 GB free |
| Memory | 3.3 of 15.9 GB free at the start; 12 processor threads |
| PostgreSQL running before we started | One server with 10 processes. Not ours; left alone |
| Other programs | 6 Node.js processes of other tools, Edge, the local AI program. Left alone |
| Docker | Not in use |
| Temporary files, caches, test databases, evidence | All on drive D |
| Database suites at the same time | Never two |

| Free space during the complete check | Drive C | Drive D |
| --- | --- | --- |
| 2026-12-25T17:20:29Z | 2.4 GB | 226.3 GB |
| 2026-12-25T17:50:22Z | 3.6 GB | 226.2 GB |
| 2026-12-25T19:14:03Z | 3.5 GB | 225.8 GB |

## What may be removed

Nothing was deleted.

| Place | What | Safe? |
| --- | --- | --- |
| `D:\TaxGuard\Temp` | About 2,900 leftover folders of finished browser and build tests | Yes, when no test runs |
| Drive C | A trading program (about 4.1 GB), graphics driver files (3.5), the local AI program (3.7), another assistant (2.3), videos and pictures (2.2) | Only the owner can decide |

The numbers are in `evidence/MR45-00-disk-space-report.json`.
