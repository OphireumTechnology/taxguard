# 7. Audit log screen

**Not solved. The risk stays open (R23).** The screen once gave no answer for 20 seconds. We could not make it happen again.

## Measured with 500,000 synthetic entries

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

## What we can rule out

| Possible cause | Why not |
| --- | --- |
| Slow query | The slowest took far less than a second, and the database stops it after 5 seconds |
| Too few connections | A request waits, then goes on or gives an error after 5 seconds |
| Cut connection | An error with "Retry"; the next try works |
| Old answers | Only the last filter is shown |
| A question to the database that waits for itself | Searched in all 147 transactions of the server: none |

## What is left

- The test computer was overloaded at that moment.
- **The browser's own limit.** It opens at most six connections to one address. If six requests get no answer, the seventh waits inside the browser and never reaches the server. This is how browsers work. We have no proof that it happened here.

Every request now ends after a limit, so such a wait can no longer last for ever. The server writes a line for each request that takes more than 5 seconds. If it happens again: a line means the server or database; no line means that the request never arrived.

R23 closes when a trace shows the cause, or after ten complete checks without a case.
