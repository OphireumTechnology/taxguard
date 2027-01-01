# 18. Separation of practices and clients

| Check | Result |
| --- | --- |
| Findings of another practice | Neither seen nor changed |
| Jobs, cases and letters in a diagnosis | Only those of the own practice |
| Each of the 60 agents for another practice | Refused |
| Each agent with a client case: another client, or staff without the case | Refused |
| Comparing the bytes of another client's document | Refused |

Checks of the structure of the database concern the whole system. They name tables and functions, never data of a practice.

## Who may do what

| Check | Result |
| --- | --- |
| Diagnostics for manager, accountant, reviewer, client | Refused, for reading and running |
| Administrator without a live two-step session | Refused |
| Own approval or own verification | Refused by the database, also without the page |
| Each of the 60 agents with every role it does not name | Refused |
| Practice manager and AI advice | Refused (R31). Not widened |
| All forbidden requests to database functions | 20,688, 0 answered wrongly |

Results about the practice: only those who may run the same agent see them. An accountant, operations and a client are refused.
