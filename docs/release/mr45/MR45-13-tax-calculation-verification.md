# 13. Calculation

| Kind of "correct" | State |
| --- | --- |
| **Arithmetic:** the sum is exact | 20,000 random cases against a second program, 0 differences |
| **Program:** the steps, limits and roles work | Passed |
| **Tax rules:** the figures match the law | **Not confirmed** (R7) |
| **Professional:** a CPA accepts it | **Not done** |

The comparison is **not** a tax certification.

| Tested | How |
| --- | --- |
| Amounts just below, on and above each limit | Fixed cases and random cases |
| Rounding to cents | Whole cents; a second program with decimal numbers |
| Filing statuses, several businesses, large and negative amounts | Random cases |
| Repeat and change | Same input, same result; a change needs a new approval |
| Who prepares and who approves | Never the same person |
| Unknown year or status | Refused, no guess |

## Package for the CPA

1. `docs/release/mr40/15-cpa-validation-package.md`: 15 rules to confirm and 12 worked cases.
2. `docs/release/mr40/evidence/cpa-cases.json`: all inputs and results.
3. The six rules we doubt are in bold there: start of the self-employment tax, additional Medicare tax, investment income tax, qualified dividends, South Carolina and the limits of losses.
4. Sign-off: correct or the right figure with its source, for each line. Name, licence, date.

No result may be used for a real return before that.
