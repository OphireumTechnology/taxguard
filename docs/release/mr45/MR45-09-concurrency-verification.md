# 9. Simultaneous use

Every database function of production that ran in the tests was sent twice at the same moment.

| Question | Result |
| --- | --- |
| Functions | 284: 141 safe, 31 counted again, 111 reads only, 1 not called |
| Pairs sent | 3,225; in 2,968 the second had to wait for the first |
| Functions without a result | none |
| Raw database errors shown to a person | None |

| Risk | How it is prevented | Test |
| --- | --- | --- |
| Lost change | Each record has a version; the second person gets a conflict | `concurrency`, `caseRestaff` |
| Stored twice | A key for each request; the repeat gets the first answer | `invoiceIdempotency`, `ledgerWriteRetries`, `taxDraftDuplicates` |
| Two approvals | The first counts; the preparer is refused | `concurrency`, `taxReturnFinalAuthorization` |
| Waiting for each other for ever | Locks in one order; a short wait, then "try again" | `staffAccessRaces` |
| Half a change | One transaction; the record of the change is part of it | `unchangeableRecords`, report 7 |
| Wrong practice | Checked inside each function | Report 8 |
| Repeat after a lost answer | Same key, same result | `billingWriteRetries` |

"Counted again" means that two requests are two real events, for example two messages.

Of the writing functions, 21 never had to wait in MR44. They were read one by one: 13 write independent rows, 6 refuse at once and say "try again", 2 find nothing left to do. New in MR45: a person switched off while signing in gets no session.

**No race was found in this round, so nothing was changed.** `concurrency-functions.csv` lists each function.
