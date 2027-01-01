# 11. Performance and resilience (MR40)

**Measured on one desktop computer, not on a server.** Server, database and load shared it, and the database did not wait for the disk. Use the numbers to compare versions and to find limits. They do not predict production.

Computer: AMD Ryzen 5 5600X 6-Core Processor, 12 threads, 16 GB. Command: `npm run test:load`. Raw values: `evidence/load.json`.

## Reading, nine kinds of request

| Users at once | Requests per second | Middle | 95 of 100 within | Slowest | Errors | Processor | Memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 35 | 31 ms | 33 ms | 64 ms | 0 | 11 % | 353 MB |
| 10 | 752 | 12 ms | 19 ms | 149 ms | 0 | 120 % | 344 MB |
| 50 | 872 | 54 ms | 76 ms | 292 ms | 0 | 107 % | 507 MB |
| 150 | 909 | 162 ms | 181 ms | 333 ms | 0 | 116 % | 632 MB |

"Processor" is the share of one core. "Users" send the next request as soon as an answer arrives; real people wait in between.

## Under stress

| Situation | Result |
| --- | --- |
| 40 equal requests at once | 1 invoice created, all 40 answered with it |
| Six uploads of 24 MB at once | All stored, slowest 1.1 s. A 26 MB file was refused |
| 300 jobs, 8 workers | Each finished exactly once; 625 added and 976 finished per second |
| All 20 database connections taken for 2 s, 30 users | Requests waited, slowest 2.0 s; none failed |
| All 19 database connections cut, 20 users | 1 of 4,883 requests failed; the next answer came after 484 ms. Afterwards none failed |
| AI provider does not answer | Stopped at the limit, recorded, no late answer accepted (`aiGovernedGateway`, `mr38OpenAiCircuit`) |
| Database service does not answer | Given up after 20 s (`databaseCallTimeout`) |

## What limits the system

1. **One core.** The server uses one processor core. At about 909 requests per second it is full and only waiting time grows. More load needs more server processes.
2. **Counters per process.** The new limit of 600 requests a minute for each person counts in each process. With several processes the real limit is higher.
3. **Uploads fill memory.** Six files of 24 MB at once took 518 MB more memory. Plan at least 1 GB for each process.
4. **144 foreign keys without an index** may slow down deletes and joins on large tables. Measure on staging before adding any.

## Not measured

- Network, a real server, real amounts of data, or hours of load.
- A provider's real speed.
