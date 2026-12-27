# 6. Database audit atomicity report

Every function that the production server calls was run on real PostgreSQL, and the tables it changed were measured. The list of all functions is in `database-function-inventory.csv`.

| Kind of the 284 functions | Number |
| --- | --- |
| Writes an entry in the audit log in the same transaction | 160 |
| Only reads | 111 |
| Writes no entry, on purpose; the reason is in the list | 6 |
| Writes an event that cannot be changed (background jobs) | 6 |
| Measured by another test | 1 |

The change and its record are in one transaction: the function either saves both or nothing.

| Functions that write without a record | Why |
| --- | --- |
| Marking a notice or a conversation as read (3) | The reader's own mark |
| Saving the draft of the client's own start form | Has a revision number; sending and deciding are recorded |
| Adding a security event to the outgoing list | It is itself the record |
| Adding a source to a tax memo | The row names person and time and cannot be changed or removed |

Choosing the same tax category again changes nothing and writes nothing.

| Situation | Result |
| --- | --- |
| The record cannot be written | The change is undone (`mr42AuditTogether`, `draftChangeAudit`, `devTaxCalculation`) |
| Part of a change fails | All of it is undone |
| The same request twice, at the same time or later | Report 7 |
| Someone tries to change or remove a record | Refused by the database, also for the owner of the table (`unchangeableRecords`) |

**New in MR44:** the race report fails when a function writes without a record and without a stated reason.

**Limit:** this was measured on local databases with all proposed migrations. None of them is applied to a hosted database.
