# 24. Handover to MR46

| Item | Value |
| --- | --- |
| Branch and tested version | `claude/mr33-integration`, `2e39a01d` |
| Local combined version with the MR46 code, never pushed | `3b906fd6` |
| Evidence | `D:\TaxGuard\Verification\MR45` |
| Repeat everything | `npm run verify -- --out <new folder>`; about two hours |

## Goals we recommend

1. **Close the key incident** with the owner's proof, then repeat the scans.
2. **Record D13** and write the missing functions, one by one: filing, government answers, notices, renewal, rollover (R4).
3. **Create staging** after approval: first batch of changes, backup, restore, way back.
4. **Let the browser tests run against staging** (R15) and measure speed there (R19, R20).
5. **Bring 125, 126 and 127 into main** after a review.
6. **Take in the answers of the CPA** and of the outside reviewer.
7. **Connect one provider** in its test system. We suggest email first.

Without the decisions 1 to 5 in report 23, most of this cannot start. Work that needs nobody: watch R23 in each complete check.
