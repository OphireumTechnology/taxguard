# 19. Performance and resilience report (MR43)

**Measured on one desktop computer that also ran the database and the load.** The numbers compare versions and find limits. They do not predict production.

Computer: AMD Ryzen 5 5600X 6-Core Processor, 12 threads, 16 GB. Command: `npm run test:load`. Raw values: `evidence/load.json`.

| Users at once | Requests per second | Middle | 95 of 100 within | Slowest | Errors | Processor | Memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 35 | 31 ms | 33 ms | 42 ms | 0 | 18 % | 317 MB |
| 10 | 687 | 14 ms | 20 ms | 232 ms | 0 | 143 % | 312 MB |
| 50 | 802 | 59 ms | 77 ms | 400 ms | 0 | 112 % | 319 MB |
| 150 | 747 | 189 ms | 242 ms | 405 ms | 0 | 111 % | 404 MB |

## Under stress

| Situation | Result |
| --- | --- |
| 40 equal requests at once | 1 invoice created, all 40 answered with it |
| Six uploads of 24 MB at once | All stored, slowest 1.3 s. A 26 MB file was refused |
| 300 jobs, 8 workers | Each finished exactly once; 576 added and 1114 finished per second |
| All 20 database connections taken for 2 s, 30 users | Requests waited, slowest 2.0 s; none failed |
| All 19 database connections cut, 20 users | 6 of 3,188 requests failed; the next answer came after 331 ms. Afterwards none failed |
| Too many requests by one person | Refused after 600 a minute |
| AI provider or database service does not answer | Given up at the time limit |
| A part of the website does not arrive | Loaded again once, then a clear message |
| The computer was switched off during the checks | Finished results were kept; the rest continued (D94) |

Four equal rounds with 50 users, 18,856 requests. Memory in use after each round: 115 MB, 118 MB, 112 MB, 111 MB. It does not grow, so there is no sign of a leak. This took about half a minute; it does not replace a test over days.

## Limits found

1. The server uses one processor core. At about 802 requests per second it is full.
2. Request limits count in each process (R20).
3. Large uploads stay in memory: plan at least 1 GB for each process.

Not measured: a real server, a network, hours of load, real amounts of data, real providers.
