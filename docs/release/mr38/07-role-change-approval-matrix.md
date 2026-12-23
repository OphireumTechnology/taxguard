# 7. Role changes: approval matrix (gap R9)

**Proposal for the owner. Nothing here is approved, and no function changes a role today.** The working alternative is to deactivate the member and send a new invitation.

## Rules that already exist and would stay

- Every staff action needs MFA and a recent sign-in.
- Nobody approves their own activation, and the last active administrator cannot be removed.
- Nobody can be invited as a super administrator.
- Clients never become staff, and staff never become clients. They are separate accounts.

## Proposed matrix

| Change | Requested by | Confirmed by | Extra condition |
| --- | --- | --- | --- |
| Between accountant, bookkeeper and operations | Administrator | A second administrator | Open assignments are listed first |
| To reviewer or senior reviewer | Administrator | A second administrator | May not review work they prepared earlier; the system already refuses it |
| To practice manager | Administrator | A second administrator | |
| To administrator | Administrator | Super administrator | Policy HC7: who may make administrators |
| From administrator to anything else | Administrator | A second administrator | Not the last administrator |
| To or from super administrator | Not possible in the application | | Server settings only, by the owner |
| One's own role | Nobody | | Always refused |

## What every change would do

1. End all sessions of that person.
2. Write one audit entry: who asked, who confirmed, old role, new role, reason.
3. Expire a request after 72 hours without confirmation.
4. Keep past work under the role that was valid then.

## Owner decision

- [ ] Accept the matrix
- [ ] Accept with changes: ____________
- [ ] One administrator is enough for the first row
- [ ] Do not build it; keep using new invitations

Who may invite or make administrators (HC7): ____________ Name: ____________ Date: ____________

After the decision, engineering builds one proposal with a rollback, a screen and tests.
