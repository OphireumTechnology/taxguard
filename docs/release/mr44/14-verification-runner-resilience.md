# 14. Verification runner resilience report

The command is `npm run verify -- --out FOLDER`. It was really interrupted; Windows was not restarted.

| Test | Result |
| --- | --- |
| The command and the running check are ended by force | Finished results kept. The running check is recorded as incomplete, not failed, and is the first to be repeated |
| Only the command is ended; the check goes on | **At first not noticed** (D108). Now the command refuses to start until that check has ended |
| Started again | Continues; earlier attempts stay on record |
| The code changed | All earlier results move to the history; everything runs again |
| Uncommitted changes | It does not start |
| Real shutdown on 25 December, during MR42 | Finished results kept |

| Exit code | Meaning |
| --- | --- |
| 0 | Every check passed |
| 1 | A check failed, or the code changed during the run |
| 2 | It could not start |
| 3 | Not every check has run |

A failed check stays failed until someone repeats it by name, and its first result is kept. When evidence is collected again, the reports based on it are repeated too (new in MR44). Evidence from the browser suites, the format of the change and the order of the migrations are included.

**Limit:** a single check that someone ends by force from outside, while the command goes on, is recorded as failed. That can only make a result look worse.

Logs: `D:\TaxGuard\Verification\MR44\Logs`.
