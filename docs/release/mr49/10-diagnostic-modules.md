# 10. The ten modules

| Check | What must be true | Weight | Source | Result for `fa8223a7` |
| --- | --- | --- | --- | --- |
| DAG01-01 | The program code has no type errors | High | Repository | Passed |
| DAG01-02 | Unit and interface tests pass | High | Repository | Passed |
| DAG01-03 | No known weakness in the packages used | High | Repository | Passed |
| DAG02-01 | Every table has row security switched on | Critical | Database | In the system |
| DAG02-02 | Functions with raised rights use a fixed search path | High | Database | In the system |
| DAG02-03 | No index is broken | High | Database | In the system |
| DAG02-04 | Every rule for stored data has been checked against the existing rows | Medium | Database | In the system |
| DAG02-05 | Every table has a primary key | Medium | Database | In the system |
| DAG02-06 | Database tests pass and cover every function that is called | High | Repository | Passed |
| DAG02-07 | Repeated and simultaneous requests are safe | High | Repository | Passed |
| DAG03-01 | Browser roles cannot run functions with raised rights | Critical | Database | In the system |
| DAG03-02 | Browser roles cannot write to tables directly | Critical | Database | In the system |
| DAG03-03 | No security event was lost | High | Runtime | In the system |
| DAG03-04 | No secret in files, new commits or the website | Critical | Repository | Passed |
| DAG03-05 | Forbidden requests are refused, across practices, clients and roles | Critical | Repository | Passed |
| DAG04-01 | All 61 agents are defined and A39 stays reserved | High | Runtime | In the system |
| DAG04-02 | No agent decision was made by the person who ran the agent | High | Database | In the system |
| DAG04-03 | No agent job has failed or stopped halfway | Medium | Database | In the system |
| DAG04-04 | Agents work through the screens and refuse forbidden use | High | Repository | Passed |
| DAG05-01 | The stage of each case agrees with its history | High | Database | In the system |
| DAG05-02 | Preparer and reviewer of a case are different people | High | Database | In the system |
| DAG05-03 | No background job is stuck after its last attempt | Medium | Database | In the system |
| DAG05-04 | The way from the documents to the tax form passes again and again | High | Repository | Passed |
| DAG06-01 | No letter from a tax office is overdue | High | Database | In the system |
| DAG06-02 | Requirements, controls and brand rules agree with the code | Medium | Repository | Passed |
| DAG07-01 | Client, accountant, reviewer and manager portals pass in the browser | High | Repository | Passed |
| DAG07-02 | Administrator portals and every menu pass in the browser | High | Repository | Passed |
| DAG07-03 | This server has answered without internal errors since its start | High | Runtime | In the system |
| DAG07-04 | The server keeps answering when many people use it | Medium | Repository | Passed |
| DAG08-01 | The program can be built | High | Repository | Passed |
| DAG08-02 | Generated files and rules for integration are current | Medium | Repository | Passed |
| DAG08-03 | All checks at GitHub passed for this commit | High | Repository | Not measured |
| DAG09-01 | Migrations apply in order and can be taken back | Critical | Repository | Passed |
| DAG09-02 | Backup and restore work | Critical | Repository | Passed |
| DAG09-03 | The database has every part this server needs | Medium | Runtime | In the system |
| DAG10-01 | No critical or high release blocker is open | Critical | Repository | **R1, R2, R3, R4, R5, R6, R7** |

Results of the complete check come from `evidence/diagnostics.json`. "In the system" means: the running server or its database answers it, on the page of the administrator. The local tests run these checks on a real PostgreSQL database.
