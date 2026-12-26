# 12. Audit log screen

**Open risk (R23).** The screen once gave no answer for 20 seconds. We could not make it happen again and do not know the cause.

| Question | Measured |
| --- | --- |
| Opened again and again | 15 of 15 passed |
| Database, 500,000 entries in 90 days, newest entries | 8 ms in the middle |
| The slowest filter, without a hit | 101 ms in the middle |
| 60 requests at once | 322 ms for all, no error |

The query is not slow enough to explain 20 seconds. The database stops it after 5 seconds, and the connection attempt after 5 to 10 seconds. So the stall was before the query or on the way: the browser, the test computer under load, or the connection.

## What changed

| Before | Now |
| --- | --- |
| "Loading" for ever | An error with "Retry" after 30 seconds (D111) |
| No trace on the server | A line after 5 seconds of waiting, one at the end |

If it happens again: **a line on the server** means that the server or database was slow. **No line** means that the request never arrived.

R23 closes when a trace shows the cause, or after ten complete checks without a case. Local values; a hosted system must be measured again.
