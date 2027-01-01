# Database

**Nothing was applied to a hosted database.** D13 (which database is the official one) stays with the owner.

| Fact | Number |
| --- | --- |
| Migrations in order | 161 |
| of these proposals | 147 |
| with a tested way back | 148 |
| Functions in use | 334 |
| Approved proposals | 0 |

## New proposals

| Nr | File | Depends on | Checksum |
| --- | --- | --- | --- |
| 158 | `20270101090000_taxguard_profile_changes.sql` | 3 | `554020dac0bf0f05` |
| 159 | `20270101100000_taxguard_ledger_evidence.sql` | 3 | `f12956e5a11a39d2` |
| 160 | `20270101120000_taxguard_case_exceptions.sql` | 6 | `87c187b5bc2f51c1` |
| 161 | `20270101160000_taxguard_repeated_requests.sql` | 7 | `24d6214c93ff88b0` |

| Proposal | Protection |
| --- | --- |
| Profile changes | Old and new value cannot be changed. Nobody decides the own request. A decision compares the record again. Only the last four digits of a tax number are accepted |
| Open points of a case | The texts cannot be changed or deleted. The writer of an answer cannot close it. The stop for returns is in the database, so no page or program can go around it |
| Ledger evidence | The document must belong to the client, be verified and clean. Version and checksum are fixed. A link is removed only with a reason |

## What was tested on a disposable database

Every migration forward in order, twice where it may run twice; every way back; an interruption at each step; every function with the wrong person; the access of every function; backup and restore into a second database. Result: passed, see `REGRESSION-TEST-EVIDENCE.md`.

How to apply, after approval: `docs/production/MIGRATION-INSTRUCTIONS.md`.
