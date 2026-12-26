# 5. Financial integrity report (MR41)

**The arithmetic is exact. The tax rules are not confirmed by a CPA**, so every tax result stays provisional.

## Amounts

| Place | How it calculates | Result |
| --- | --- | --- |
| Production tax rules | Exact decimals in whole numbers, half up | Passed |
| Production billing and ledger | Exact decimals in the database; no floating-point column exists | Passed |
| Development calculation | Percentages went through floating point | **Repaired (D79)** |
| Draft returns and planning, development | Own, outdated rules | **Repaired (D85)** |
| Text, negative or endless amounts | Were accepted in development | **Repaired (D80)** |

Rounding: half a cent goes up. We found no written rule of the practice that says otherwise; the CPA should confirm it.

## Ledger and payments

| Check | Result |
| --- | --- |
| Entries that do not balance are refused | Passed |
| A closed period accepts no entry | Passed |
| The same entry, invoice, draft or payment event sent twice counts once | Passed; also when both arrive at the same moment |
| A bank reconciliation closes only without a difference | Passed |
| Very large amounts | Passed; beyond the exact range they are refused |

## Tax rules

| Topic | State |
| --- | --- |
| Versions with a start date and a second approver | Passed |
| Federal, 2025 | Calculated; waits for a CPA |
| Not calculated: 0.9 % Medicare tax, 3.8 % investment tax, most credits | Shown as a limit |
| State | South Carolina in development, one flat rate; waits for a CPA. **Every other state is refused** |
| Local taxes | Not built |
| Other tax years without rules | Refused |
| Filing with a tax authority, real payment | Off. No route can do it, and a person must approve |

The questions for the CPA and worked cases are in `docs/release/mr40/15-cpa-validation-package.md`. They still apply.
