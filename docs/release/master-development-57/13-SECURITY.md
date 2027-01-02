# Security check

Our own check, **not** an independent security test. That one is still missing (R6).

| Check | Result |
| --- | --- |
| Requests sent again as a wrong person | 21,432 to 323 functions; wrongly answered: 0 |
| Secrets in files, website and new commits | None found (patterns with high confidence) |
| Known holes in used packages | Check passed |
| Server without data outside development | Check passed |
| Open critical or high defects of our own | None known |
| Two exposed Google keys | **Open.** No value and no place is named here. Only the owner can revoke them |

Stronger since 56.0: an agent checks the right to a case again after it takes a job and before it opens documents (A10), and again before it stores and reads its result (A11).

A search never proves that nothing is left.
