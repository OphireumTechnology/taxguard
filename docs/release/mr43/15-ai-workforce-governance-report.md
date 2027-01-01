# 15. AI workforce governance report (MR43)

**61 agents are defined, 0 are in use.** 60 not commissioned, 1 reserved. Risk classes: 24 material, 27 high, 6 critical, 4 low.

| Check | Result |
| --- | --- |
| Agents used in the code but missing in the list, or the reverse | None |
| Every agent names its purpose, inputs, tools, data and reviewer | Passed, checked for each agent |
| Starting an agent that is not released | Refused and recorded |
| Role, case and practice of the person who starts it | Checked on the server |
| Tools and data outside the list | Refused |
| Sensitive data in the input | One shared filter (D73) |
| Hidden instructions in documents | Treated as data; tested with a stand-in model |
| Human approval | An agent only suggests. A person decides |
| Payment, signature, filing | No tool can pay, sign or send. `filing.prepare` only collects data for a person |
| Emergency stop | Works; several people at once make one stop (D95) |
| Failure of the model | Time limit, pause after repeated failures, clear message |
| Secrets | Not sent to the browser and not written to the log |

## What is missing

| Item | Who |
| --- | --- |
| A test account and budget for a model | Owner |
| Approved evaluation cases for each agent, checked by a professional | Owner and CPA |
| The AI database in staging | Owner |
| Release of each agent by a person | Owner |

List of all agents: `ai-agent-inventory.csv`. It is written from the source code, not by hand.
