# 15. AI agents

**61 agents are defined, 0 are in use.** No text reached a model.

| Rule | State |
| --- | --- |
| Each agent names its purpose, input, tools, data and reviewer | Checked for all 61 |
| Start only with role, case and practice, checked on the server | Tested |
| Sensitive data in the input | Refused. **Repaired in MR45:** the assistant for free text used a weaker filter (D112) |
| Commands hidden in documents | Treated as data; tested with a stand-in model |
| Tools | No agent has a tool that pays, signs or sends |
| Person decides | An agent only suggests |
| Limits for cost, length and time | Tested |
| Failure of a model | Pause, clear message, no invented answer |
| Emergency stop | Tested, also with several people at once |
| Record | Stored for the agents. The free-text assistant of the development server keeps its record in memory only; it has no model and is not part of production |

## Missing

| What | Who |
| --- | --- |
| Account, data terms and budget for a model | Owner |
| Test cases checked by a professional | Owner, CPA |
| Release of each agent | Owner |

List: `docs/release/mr43/ai-agent-inventory.csv`; no agent was added or changed since.
