# 14. Providers

**No provider is connected and none was contacted.** "Passed" means: our side works with a stand-in. The production server refuses the stand-ins.

| Provider | Our side | Pause after failures | Needed from the owner |
| --- | --- | --- | --- |
| Identity and MFA (Supabase) | Passed with a stand-in | No | Staging project |
| Electronic signature | Sign-in steps or interface only | No | Contract |
| Electronic filing (IRS MeF) | Interface only; off | No | EFIN/ETIN, transmitter, IRS testing |
| OCR (Google Document AI) | Passed with a stand-in | Yes | Processor and new restricted key |
| Malware scanner | Passed with a stand-in | Yes | Choose a scanner |
| Document storage (Supabase) | Passed with a stand-in | No | Private bucket and access to check it |
| Email (Resend) | Passed with a stand-in | Yes | Sending domain and account |
| Alert delivery (signed webhook) | Passed with a stand-in | Yes | On-call person and channel |
| OpenAI | Passed with a stand-in | Yes | Data terms, budget, approval |
| Gemini and local models | Passed with a stand-in | No | Data terms, budget, approval |
| Payments | Passed with a stand-in | No | Provider choice |
| Accounting sync (QuickBooks, Xero) | Sign-in steps or interface only | No | Provider account |
| SMS | Does not exist | No | Decide whether it is wanted |
| Bank data | Does not exist | No | Decide whether it is wanted |
| Calendar (Google) | Passed with a stand-in | No | OAuth client; D13 for token storage |

## The same rules for all

| Rule | State |
| --- | --- |
| No setting, no call: the answer is "not configured" | Tested |
| Signed messages only; an old or repeated one is refused | Tested for payments, signature, scanner |
| An event counts once | Tested |
| Time limit for each call | Tested |
| A charge is never repeated without its key | Tested |
| Unknown result of a filing is never sent again | Designed; the function is missing (R4) |
| No secret in the log | Tested |

We changed no adapter in MR45. We tested no official sandbox, because each needs an account of the owner.
