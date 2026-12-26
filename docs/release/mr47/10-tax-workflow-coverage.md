# 10. The 18 stages

| Stage | State | Evidence or what is missing |
| --- | --- | --- |
| 1 Onboard, 2 Collect, 3 Verify | Verified locally | Browser and database tests |
| 4 Bookkeeping, 5 Reconcile | Verified locally | **New:** a reconciliation is stored once (D123) |
| 6 to 8 Compliance, risk, workpapers | Verified locally | **New:** research and conclusions are stored once (D123) |
| 9 Prepare taxes | Partly | Rules for 2025 are provisional (R7); none for 2026 (R30) |
| 10 Quality control and approval | Verified locally, closed in production | R3 |
| 11 Sign | Only a stand-in | No signature provider (R6) |
| 12 File | **Closed on purpose** | No permission, no IRS access. Nothing can be sent |
| 13 Answer of the tax office | Only a stand-in | Needs stage 12 |
| 14, 15, 17, 18 Pay, notices, renew, new year | Development server only | R4, waits for D13 |
| 16 Archive | Closed | No storage policy (R11) |

A stage opens only when the server finds the evidence of the one before. All 18 gates refuse damaged evidence. Pull requests 124 and 128 ask for this in stages 4 and 5; it is already here.

Invoices, receipts and refunds are tested with synthetic data. Real payments are switched off.
