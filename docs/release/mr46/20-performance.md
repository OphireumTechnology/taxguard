# 20. Speed and size

One computer, local database. A hosted system must be measured again.

| Check | Result |
| --- | --- |
| 1 at once | 35 requests per second, 95% within 33 ms, errors: 0 |
| 10 at once | 830 requests per second, 95% within 16 ms, errors: 0 |
| 50 at once | 963 requests per second, 95% within 62 ms, errors: 0 |
| 150 at once | 950 requests per second, 95% within 187 ms, errors: 0 |
| One change sent 40 times | Stored 1 time |
| 6 files of 24 MB at once | Slowest 1005 ms |
| 300 jobs | 300 done, none twice |

## Audit log with 500,000 entries

| Situation | Result |
| --- | --- |
| 1 request at once, server and database | half within 31 ms, 95% within 43 ms, slowest 43 ms |
| 20 requests at once, server and database | half within 56 ms, 95% within 343 ms, slowest 424 ms |
| 60 requests at once, server and database | half within 176 ms, 95% within 270 ms, slowest 322 ms |
| 100 requests at once, server and database | half within 288 ms, 95% within 359 ms, slowest 413 ms |
| Screen opened 30 times | half within 106 ms, 95% within 120 ms, slowest 188 ms |
| Screen, beside 60 busy requests | half within 316 ms, 95% within 935 ms, slowest 935 ms |
| Screen on a slow line | half within 1387 ms, 95% within 1401 ms, slowest 1401 ms |
| 40 pages one after the other | 2,000 entries, none twice, in order |
| Line cut | Error with Retry after 47 ms; Retry works |
| All database connections taken for 5 seconds | Waits, then shows the list after 5.5 seconds |
| Database connections cut 10 times | Recovered each time; Retry pressed 3 times |
| Filter changed 25 times quickly | Only the last one is shown |
| Session ended by the server | Sign-in page after 106 ms, no data left |

Known limits: 144 links between tables have no index of their own (R19), and the request limit counts in each server process (R20). Neither matters with one server and little data.
