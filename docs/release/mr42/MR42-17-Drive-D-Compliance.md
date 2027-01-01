# 17. Drive D compliance (MR42)

**Everything the work creates is on drive D**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T09:36:57 UTC on one local computer, with synthetic data.

| | Free at the start | Free at the end |
| --- | --- | --- |
| Drive C | 4.0 GB | 2.0 GB |
| Drive D | 229.2 GB | 228.6 GB |

Programs that we do not control (Windows, the desktop app, others) also use drive C, so its change is not all ours.

| What | Where | How checked |
| --- | --- | --- |
| Source, builds, test databases, traces | `D:\TaxGuard\Development`, `D:\TaxGuard\Temp` | Node, Python and Git Bash were asked for their temporary folder |
| Logs and results | `D:\TaxGuard\Verification\MR42` | Written there |
| npm cache | `D:\TaxGuard\Cache\npm` for this run; the computer's own setting points to another folder on D | `npm config get cache` |
| Playwright browsers | D; the old folder on C is only a link to D | Link followed. The tests use the installed Edge |

**Exceptions on drive C:** the installed programs (Edge, PowerShell); the settings, session and memory files of the desktop app; and folders from before that nothing uses any more, such as an old Playwright copy of 2.0 GB from 2 December. We changed and deleted nothing there.

| | |
| --- | --- |
| Expected | No development file on drive C |
| Found | As expected, with the exceptions below |
| Evidence | `Logs/disk-free-bytes-c-d.txt` |
| Still open | Drive C is 97 % full |
| Meaning for a release | None |
| Next step | Free space on drive C |
