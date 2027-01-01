# 12. Provider verification matrix

**No provider is verified live or in its own test system.** "Emulated" means that our side passed against a stand-in.

| Provider | Our side | Emulated | Provider's test system | Live | Needed |
| --- | --- | --- | --- | --- | --- |
| Supabase: data, sign-in, files | Implemented | Yes | Blocked | Blocked | Staging project, D13 |
| Payments | Implemented | Yes | Blocked | Blocked | Test account |
| Email | Implemented | Yes | Blocked | Blocked | Account, domain |
| Text recognition | Implemented | Yes | Blocked | Blocked | Processor, new key |
| Virus scanner | Implemented | Yes | Blocked | Blocked | Choice of product |
| AI models | Implemented, 0 of 61 agents in use | Yes | Blocked | Blocked | Terms, budget |
| Alerts | Implemented | Yes | Blocked | Blocked | Address, person on call |
| Calendar | Implemented, switched off | Yes | Blocked | Blocked | Account, D13 |
| Accounting connection | Sign-in steps only | Partly | Blocked | Blocked | Account |
| Electronic signature | Interface only | Partly | Blocked | Blocked | Contract |
| Electronic filing | Interface only, switched off | Partly | Blocked | Blocked | IRS authorization and tests |

The production server refuses the stand-ins.
