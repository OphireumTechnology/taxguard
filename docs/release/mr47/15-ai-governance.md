# 15. AI agents

**No AI model is connected. 61 agents are defined, 0 are in use.** This part was not changed in MR47; its tests passed again.

| Rule | State |
| --- | --- |
| Approve, file, pay or sign | No agent can. The database accepts only "advice, a person must check" |
| What the AI code can change | Only its own tables; a test refuses any other |
| Role, client, year and case | Checked by the server for each run |
| Secrets and taxpayer numbers | Filtered before a model. A number that was encoded on purpose is not found |
| Emergency stop, budget, time limit | Tested |
| Record | Each run, refusal and decision is stored |

## Missing

| What | Who |
| --- | --- |
| Account, data terms and budget for a model | Owner |
| Test cases checked by a professional | Owner, CPA |
| Release of each agent | Owner |
