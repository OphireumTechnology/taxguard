# 15. Package for the CPA (MR40)

**No tax professional has confirmed these figures.** Engineering checked only that the arithmetic is exact and repeatable. We changed no tax rule in MR40. Nothing here may be used for a real return.

## Rules to confirm, tax year 2025

| # | Rule in the program | Question |
| --- | --- | --- |
| 1 | Seven brackets for four filing statuses | Correct for 2025? |
| 2 | Standard deduction 15,750 / 31,500 / 23,625 (Public Law 119-21) | Correct? No addition for age or blindness |
| 3 | Self-employment tax: 92.35 %, 12.4 % up to 176,100, 2.9 % without limit | Correct? |
| 4 | **It starts when business income is above 400** | Should the test use income after the 92.35 %? Case 6 depends on it |
| 5 | **The additional Medicare tax of 0.9 % is not calculated** | Must it be added, or the result marked as provisional? Case 11 |
| 6 | **The net investment income tax is not calculated** | Same question |
| 7 | Business deduction (QBI): 20 %, without the wage limit | Marked as provisional above the threshold. Enough? |
| 8 | **Qualified dividends: 15 % when taxable income is above 48,350, for every filing status; no 20 % rate** | Always marked as provisional. Which limits apply? |
| 9 | **South Carolina: flat 5.5 % of federal taxable income** | Marked as an estimate. Replace or remove? |
| 10 | Credits reduce the tax to zero, never below | Which credits are refundable? |
| 11 | A business loss reduces other income without a limit | Which limits apply? |
| 12 | Schedule K-1 results come from the ledger | Which items must be stated separately? |
| 13 | Depreciation helper: 60 % bonus, 20 % or 14.29 % in the first year, year 2024 | Development only. Keep? |
| 14 | Estimated tax: 90 % of this year, or 100 % / 110 % of last year | Limit of 75,000 for separate returns is not applied |
| 15 | Meals 50 %, SALT limit with reduction at high income | Used in agent advice only |

Rows in bold are the ones we doubt.

## Worked cases

Invented people. Amounts were typed in, so the program marks each result as provisional. "Paid" is tax withheld and estimated payments.

| # | Case | Input | Adjusted income | Deduction | QBI | Taxable | Self-employment | Total tax | Refund or due (-) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Wages only, single | single; wages 50,000.00, paid 4,500.00 | 50,000.00 | 15,750.00 | 0.00 | 34,250.00 | 0.00 | 3,871.50 | 628.50 |
| 2 | Wages only, joint | joint; wages 180,000.00, paid 22,000.00 | 180,000.00 | 31,500.00 | 0.00 | 148,500.00 | 0.00 | 22,498.00 | -498.00 |
| 3 | Head of household with interest | head of household; wages 72,000.00, interest 850.55, paid 6,000.00 | 72,850.55 | 23,625.00 | 0.00 | 49,225.55 | 0.00 | 5,567.07 | 432.93 |
| 4 | Separate return | separate; wages 95,000.00, paid 14,000.00 | 95,000.00 | 15,750.00 | 0.00 | 79,250.00 | 0.00 | 12,349.00 | 1,651.00 |
| 5 | Self-employed, single | single; business 80,000.00, paid 16,000.00 | 74,348.18 | 15,750.00 | 11,719.64 | 46,878.54 | 11,303.64 | 16,690.56 | -690.56 |
| 6 | Self-employed just above 400 | single; business 420.00 | 390.33 | 15,750.00 | 0.00 | 0.00 | 59.34 | 59.34 | -59.34 |
| 7 | Wages above the social security base, with business | single; wages 190,000.00, business 30,000.00, paid 38,000.00 | 219,598.27 | 15,750.00 | 5,919.65 | 197,928.62 | 803.45 | 41,203.61 | -3,203.61 |
| 8 | Qualified dividends, joint | joint; wages 60,000.00, dividends 10,000.00, of these qualified 10,000.00 | 70,000.00 | 31,500.00 | 0.00 | 38,500.00 | 0.00 | 2,943.00 | -2,943.00 |
| 9 | Business loss with wages | single; wages 65,000.00, business -12,000.00 | 53,000.00 | 15,750.00 | 0.00 | 37,250.00 | 0.00 | 4,231.50 | -4,231.50 |
| 10 | Itemized deductions and credits, joint | joint; wages 240,000.00, itemized 41,000.00, credits 4,400.00, paid 35,000.00 | 240,000.00 | 41,000.00 | 0.00 | 199,000.00 | 0.00 | 29,208.00 | 5,792.00 |
| 11 | High income, single | single; wages 700,000.00, paid 200,000.00 | 700,000.00 | 15,750.00 | 0.00 | 684,250.00 | 0.00 | 210,192.75 | -10,192.75 |
| 12 | Income below the deduction | single; wages 9,000.00, paid 300.00 | 9,000.00 | 15,750.00 | 0.00 | 0.00 | 0.00 | 0.00 | 300.00 |

All inputs and results: `evidence/cpa-cases.json`.

## Answer

For each rule and case: correct, or the right figure with its source.

Name: ____________ License: ____________ Date: ____________ Signature: ____________
