# 13. Drive D compliance report

| Place | Where it really is |
| --- | --- |
| Source, packages, builds | `D:\TaxGuard\Development` |
| Temporary files (`TEMP`, `TMP`), test databases, browser profiles | `D:\TaxGuard\Temp` |
| Caches of npm and the test browser | `D:\TaxGuard\Cache` |
| Logs and evidence | `D:\TaxGuard\Verification` |

The verify command refuses to start when temporary files and evidence are on different drives. The evidence of MR42 and MR43 was kept unchanged.

| Free space during the check | Drive C | Drive D |
| --- | --- | --- |
| 2026-12-25T13:00:08Z | 1.3 GB | 227.5 GB |
| 2026-12-25T15:19:49Z | 1.3 GB | 226.8 GB |

## What stays on drive C

| What | Why |
| --- | --- |
| Windows, Git, Node.js, the browser Edge | Installed programs |
| Data of the desktop app that runs this work, with its session record | The app decides the place |
| Local AI program | The program is on C, its models are on D |

We changed, moved and deleted nothing on drive C. It is almost full; that is a risk for the computer itself.
