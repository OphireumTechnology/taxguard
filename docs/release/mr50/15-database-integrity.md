# 15. Correct data

| Check | Result |
| --- | --- |
| Row security on every table, fixed search paths, valid indexes, primary keys | Passed on the complete local database |
| Every function that the program calls is tested | Passed |
| History of agents, findings and byte checks | Can only grow |
| The 14 indexes of MR48 | Used by the searches of the server; test `lookupIndexes.db.test.ts` |
| Rules not yet checked against old rows | **13.** They hold for every new row. Before a hosted database is changed, a person must look at the old rows |
| Rights of all functions | 20,688 forbidden requests, 0 answered wrongly |

A test breaks such rules on purpose; the diagnosis finds each one.
