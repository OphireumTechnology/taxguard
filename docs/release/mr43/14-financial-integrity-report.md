# 14. Financial integrity report (MR43)

**The arithmetic is exact. The tax rules are not confirmed by a CPA**, so every tax result stays provisional. We certify nothing.

## Independent comparison, new

A second program in another language, with exact decimals and the 2025 figures typed in again, calculated 20,000 cases: every bracket limit one cent below, at and above, all four filing statuses, self-employment and large amounts. Eight results of each case were compared: **0 differences**.

This proves the arithmetic. If the rule itself is misunderstood, both programs are wrong in the same way.

## Checks

| Check | Result |
| --- | --- |
| Rounding | Whole cents, half a cent up |
| Entries that do not balance | Refused |
| A closed period | Accepts no entry |
| The same entry, invoice, draft or payment event twice | Counts once, also at the same moment |
| Bank reconciliation | Closes only without a difference |
| Very large, negative, endless amounts; text | Exact or refused |
| Company return calculated again | Withdraws the approval and is recorded (D93) |
| Company return after approval | Refused (D93) |
| Unknown form | Refused (D93) |
| Billing | Acts only on the opened client (D92) |

## Questions for the CPA

1. Self-employment tax starts above 400 dollars of **profit** in this calculation. Is that the rule to use, or 400 dollars of net earnings?
2. Qualified dividends larger than ordinary dividends are accepted; the result is marked provisional. Refuse them?
3. South Carolina uses one flat rate. Is that acceptable?
4. Confirm the rounding rule.
5. Not calculated: 0.9 % Medicare tax, 3.8 % investment tax, most credits. Which are needed first?

Worked cases: `docs/release/mr40/15-cpa-validation-package.md`.

| Topic | State |
| --- | --- |
| Federal, 2025 | Calculated; waits for a CPA |
| State | South Carolina in development only; every other state is refused |
| Local taxes | Not built |
| Filing with a tax authority, real payment | Off |
