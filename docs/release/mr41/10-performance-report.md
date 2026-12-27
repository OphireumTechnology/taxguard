# 10. Performance report (MR41)

**Measured on one desktop computer that also ran the database and the load.** The numbers compare versions and find limits. They do not predict production.

Computer: AMD Ryzen 5 5600X 6-Core Processor, 12 threads, 16 GB. Command: `npm run test:load`. Raw values: `evidence/load.json`.

## Reading, nine kinds of request

| Users at once | Requests per second | Middle | 95 of 100 within | Slowest | Errors | Processor | Memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 34 | 31 ms | 33 ms | 66 ms | 0 | 22 % | 333 MB |
| 10 | 781 | 12 ms | 17 ms | 159 ms | 0 | 132 % | 376 MB |
| 50 | 916 | 52 ms | 65 ms | 311 ms | 0 | 113 % | 562 MB |
| 150 | 804 | 186 ms | 211 ms | 322 ms | 0 | 113 % | 629 MB |

## Under stress

| Situation | Result |
| --- | --- |
| 40 equal requests at once | 1 invoice created, all 40 answered with it |
| Six uploads of 24 MB at once | All stored, slowest 0.9 s. A 26 MB file was refused |
| 300 jobs, 8 workers | Each finished exactly once; 588 added and 1067 finished per second |
| All 20 database connections taken for 2 s, 30 users | Requests waited, slowest 2.0 s; none failed |
| All 19 database connections cut, 20 users | 7 of 4,901 requests failed; the next answer came after 29 ms. Afterwards none failed |
| Too many requests by one person | Refused after 600 a minute (`userRequestLimit`) |
| AI provider or database service does not answer | Given up at the time limit (`mr38OpenAiCircuit`, `databaseCallTimeout`) |

## Memory (new)

Four equal rounds with 50 users, 21,283 requests. Memory in use after each round: 117 MB, 123 MB, 118 MB, 117 MB. It does not grow, so there is no sign of a leak. This took about half a minute; it does not replace a test over days.

## Limits found

1. The server uses one processor core. At about 916 requests per second it is full.
2. Request limits count in each process (R20).
3. Large uploads stay in memory: plan at least 1 GB for each process.

Not measured: a real server, a network, hours of load, real amounts of data, real providers.
