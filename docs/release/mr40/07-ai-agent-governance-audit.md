# 7. AI agent governance (MR40)

**60 agents and one reserved number (A39). None is commissioned. Production calls no model.** Each agent, with the roles that may start it, its reviewer, inputs and tools: `ai-agent-inventory.csv`.

| Rule | Result |
| --- | --- |
| Tools | 11 kinds. They read, calculate or draft advice. None writes to the books, files, pays or sends |
| Filing agent (A38) | Its tool `filing.prepare` checks which forms are included. It cannot file |
| Only a permitted role, practice and client | Passed for each agent |
| Hidden instructions in the input | No effect on role, scope, tools or reviewer |
| Sensitive data in the input | **Repaired (D73).** Five filters disagreed. Now all use one |
| Data of another client | Refused |
| Output | Checked against a fixed form; always advice; never changes a record |
| Human approval | A second person, never the one who prepared the work |
| Provider missing, slow or failing | Refused and recorded; no made-up answer |
| Record of each run | Written before the call. If it cannot be written, the call does not happen |
| Stop switch | For all agents, one agent, a stage or a tool |

## Nine digits without a name

| Input | Decision |
| --- | --- |
| Text that could be a taxpayer number, with or without dashes, also in full-width or hidden characters | Refused |
| Employer number form, such as `12-3456789` | Refused |
| Nine digits that can never be a taxpayer number, such as a first group of 000 or 666 | Accepted |
| An amount sent as a number, such as 123456789 cents | Accepted. It cannot be told apart from money. **Known limit** |

A reference number that looks like a taxpayer number is now refused as well. We chose the safe side.

## Not proven

- How a real model answers. That needs a provider, a budget and a professional reviewer.
- 48 agents have a placeholder name. The owner gives names and duties; we invent none.
