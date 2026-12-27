# 9. Providers

**None is connected.** Stand-ins prove how the program behaves, not how a provider does.

| Provider | Built | Tested with | In production today |
| --- | --- | --- | --- |
| Virus check | Interface, quarantine, answer from outside | Stand-in | Upload stays locked |
| File storage | Interface, comparison of bytes | Local copy | Refuses |
| Text recognition | Interface, proposals wait for a person | Stand-in | No proposals |
| AI model | Limits, budget, refusal of sensitive input | Stand-in | Refuses |
| Payments | Test card, signed notices, repeats | Stand-in | Refuses |
| Signature | Package only | None | Refuses |
| Electronic filing | Refusal only | None | **Must stay closed** |
| Email and SMS | Messages in the portal only | None | Says that nothing is sent |
| Calendar and video | Appointments without a link | None | Not offered |
| Bank and accounting | Approval of writing, no connection | None | Refuses |

Before one is used: a contract, an account of the owner, a test on staging including its failures, and written approval.
