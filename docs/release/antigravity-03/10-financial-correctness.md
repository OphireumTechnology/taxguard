# 10 — Financial Correctness & PDF Integrity

## Monetary Conversion (`AG-D006` — `src/server/accounting/ledgerService.ts`)

| Defect | Previous Behavior | Fixed Behavior |
|---|---|---|
| Blank/whitespace/null input (`""`, `"   "`, `null`, `undefined`) | Silently returned `0` | Throws `INVALID_MONETARY_AMOUNT` |
| IEEE 754 float drift (`1.005`, `-1.005`) | Returned `100` / `-100` | Returns `101` / `-101` (exact decimal parsing, half-up rounding) |
| Overflow (`1e20`) | Returned unsafe integer | Throws `INVALID_MONETARY_AMOUNT` (`Number.isSafeInteger`) |
| Invoice line `quantity: 0` (`accountingAndBillingRoutes.ts`) | Silently coerced `0 \|\| 1` → `1` | Rejected with `400 INVALID_LINE` |

## Invoice PDF Generation (`AG-D010` — `src/server/routes/accountingAndBillingRoutes.ts`)

- Previous implementation hardcoded `/Length 120`, omitted `xref` and `startxref`, and interpolated unescaped text directly into PDF literal parentheses.
- Repaired to escape `\`, `(`, `)` and strip CR/LF, calculate exact UTF-8 stream byte length (`Buffer.byteLength`), declare `/Resources << /Font << /F1 5 0 R >> >>`, and emit valid byte-offset `xref` and `startxref` tables.
- Regression check in `auditRepairMr46.test.ts` parses `/Length` and compares against actual stream byte length plus verifies `xref` and `startxref`.

## Tax Engine Rules

- `taxCalculationEngine.ts` uses integer/BigInt cents (`shareOfCents`, `shareOfDollars`) for 2025 federal progressive brackets, SE tax, QBI deduction, and SC flat estimate.
- Still marked **PROVISIONAL** awaiting CPA sign-off (**R7**). Tax year 2026 rules remain unimplemented (**R30**).
