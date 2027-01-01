# 9. AI agent governance (MR39)

**61 numbers, A00 to A60: 60 agents and one reserved number (A39). None is commissioned, and production calls no model.**

Each check below runs once for each of the 60 agents (`aiWorkforcePerAgentValidation.test.ts`), with a stand-in model.

| Rule | Result | New in MR39 |
| --- | --- | --- |
| May only advise. No network call; the only write is its own advice | Passed | |
| Works only for a permitted role, practice and client | Passed | |
| Instructions hidden in its input change nothing: not its role, reviewer, scope or permissions; no decision and no call follows | Passed | Yes |
| ID numbers, card numbers, keys and access tokens in its input are refused, at any depth | Passed after repair D65 | Yes |
| Evidence must exist and be current; missing or outdated evidence is refused | Passed | |
| A second person decides, never the one who prepared the work | Passed | |
| Provider missing or failing: refused and recorded, never a made-up answer | Passed | |
| Repeating a request returns the first result | Passed | |
| Kill switch for all agents, one agent, a stage or a tool | Passed | |
| Payment or filing by an agent | Not possible: no agent has such a tool | |

## What this does not prove

- **How a real model behaves.** The checks prove what the system allows, whatever a model answers. The quality of answers needs a provider, a budget and a professional reviewer.
- Nine digits without a name, such as `123456789`, are accepted, because reference numbers look the same.

## Open

| Item | Waits for |
| --- | --- |
| 48 agents have a placeholder name | The owner's list of names and duties. We do not invent them |
| Commissioning any agent | Owner approval, provider terms, a budget and a professional reviewer |
