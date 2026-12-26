# 5. Tax calculation integrity

**The arithmetic is exact. The rules are not confirmed by a CPA (R7), so no result may be used for a return.**

Two calculations exist. The production one uses rule sets that the practice approves. The development one covers 1040, 1120-S and 1065 and runs only on the development server. D104 to D106 were in the development one.

| Rule | Result | Test |
| --- | --- | --- |
| 1040, 1120-S and 1065 are saved in the same way | Yes | `devTaxCalculation.db` |
| Another form | Refused | `mr43EntityCalculation` |
| Calculation after approval | Refused | `mr43EntityCalculation` |
| New calculation before approval is final | Withdraws the approval and is recorded | `mr43EntityCalculation` |
| The record cannot be written | Nothing is saved | `devTaxCalculation.db` |
| Several calculations of one return at once | One after the other; each has its own number | `devTaxCalculation.db` |
| A figure is confirmed during a calculation | Never missing from a result that looks current (D105) | `devTaxCalculation.db` |
| Unposted entries, other years | Do not count (D104) | `devTaxCalculation.db` |
| High income, very small profit | Provisional, with the reason (D106) | `mr44TaxCalculation` |
| Rounding, limits of the brackets, wrong input | Exact, or refused | `moneyPrecision`, comparison below |

## Independent comparison

20,000 cases were calculated by a second program in another language: 0 differences.

**What this does not prove:**

- Both programs use the same reading of the rules. If a rule is misunderstood, both are wrong. The start of self-employment tax at 400 dollars is an example (question 1 for the CPA).
- It covers the federal 1040 arithmetic of 2025 only: no other form, year or state.
- Not calculated at all: the 0.9 % Medicare tax, the 3.8 % investment tax, most credits. Such returns are now marked provisional.
