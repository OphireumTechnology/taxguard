# 8. Is the tax calculation ready?

**No. The machinery is. The rules are not.**

| Part | 2025 | 2026 |
| --- | --- | --- |
| Uploaded file to accepted value to calculation | Works | Works |
| Rule set with source, worked examples and approval by another person | Works, with invented rules | Works, with invented rules |
| Rules of another year | Refused | Refused |
| Real figures confirmed by a CPA | **Missing (R7)** | **Missing (R30)** |
| Real forms and their lines | **Missing (R7)** | **Missing (R30)** |
| Figures on the older development pages | Marked as provisional | Refused |

No rate was invented or marked as confirmed. The list for the CPA is `docs/release/mr40/15-cpa-validation-package.md`.

## The way of a value

1. The client uploads a file. It is locked until the virus check answers.
2. Text recognition proposes values. Nobody can use them yet.
3. A person reviews the file and accepts, corrects or rejects each value.
4. The preparer chooses an accepted value for the calculation. It is not typed again.
5. Another person approves the calculation and the conclusion.
6. The value goes to the line of the form and to the draft, with file, version and checksum.
7. If the client sends a newer file, the draft becomes stale and cannot be submitted.
