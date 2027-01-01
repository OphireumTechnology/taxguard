# 8. Authorization

| Check | Result |
| --- | --- |
| Forbidden requests to all 284 database functions of production | 17,968 sent, **0 answered wrongly** |
| Functions by result | 28 passed with listed exceptions, 234 unauthorized access denied, 19 not applicable with justification, 3 answered without client data |
| Functions that a browser could call directly | None |
| Attacks on the server from outside | 0 findings to report |

## The function that opens a session

`taxguard_create_session` works before a session exists. That exception was checked again on real PostgreSQL:

| Attempt | Answer |
| --- | --- |
| Person or client of another practice, unknown person, unknown or closed practice | Refused |
| Person switched off, also when only one of the two places says so | Refused |
| Stored roles, practice or client file that disagree | Refused |
| Session end in the past or too far away, sign-in in the future, missing values | Refused |
| Staff without an authenticator | Refused |
| Asking for a role or a client | Not possible: the function has no such input |
| Direct call with the database roles of a browser | Refused |
| Person switched off at the same moment | No session |
| The same token a second time | Refused |

Nothing was stored after any refusal. The exception in the authorization report names only this function. Test: `sessionAuthority.db.test.ts`.

**This is an internal check.** It does not replace the outside review in report 18.
