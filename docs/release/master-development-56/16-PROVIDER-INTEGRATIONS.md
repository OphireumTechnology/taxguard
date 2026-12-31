# 16. Outside services

**None is connected.** A stand-in shows that our side works, not that the real service does. Nothing changed here since MR50.

| Service | State | After repeated failures | Needed from the owner |
| --- | --- | --- | --- |
| Identity and MFA (Supabase) | Passed with a stand-in | No pause | Staging project |
| Electronic signature | Sign-in steps or interface only | No pause | Contract |
| Electronic filing (IRS MeF) | Interface only; off | No pause | EFIN/ETIN, transmitter, IRS testing |
| OCR (Google Document AI) | Passed with a stand-in | Pauses by itself | Processor and new restricted key |
| Malware scanner | Passed with a stand-in | Pauses by itself | Choose a scanner |
| Document storage (Supabase) | Passed with a stand-in | No pause | Private bucket and access to check it |
| Email (Resend) | Passed with a stand-in | Pauses by itself | Sending domain and account |
| Alert delivery (signed webhook) | Passed with a stand-in | Pauses by itself | On-call person and channel |
| OpenAI | Passed with a stand-in | Pauses by itself | Data terms, budget, approval |
| Gemini and local models | Passed with a stand-in | No pause | Data terms, budget, approval |
| Payments | Passed with a stand-in | No pause | Provider choice |
| Accounting sync (QuickBooks, Xero) | Sign-in steps or interface only | No pause | Provider account |
| SMS | Does not exist | No pause | Decide whether it is wanted |
| Bank data | Does not exist | No pause | Decide whether it is wanted |
| Calendar (Google) | Passed with a stand-in | No pause | OAuth client; D13 for token storage |

A service without an account answers "not configured". It never invents a result. One gateway serves all AI providers; no second one was built. Taxpayer data is sent to none of them.
