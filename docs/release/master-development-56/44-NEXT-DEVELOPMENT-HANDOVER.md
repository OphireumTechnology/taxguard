# 44. For the next developer

| What | Where |
| --- | --- |
| Folder | `taxguard-md56` in the development folder on drive D |
| Branch | `claude/master-development-56.0`, tested at `4f1d6060` |
| Complete check | `npm run verify -- --out <folder>`; the folder must exist; about two hours; the checkout must stay clean |

## Watch out

- One browser run at a time. Two copies share the same installed packages.
- The browser tests build on each other. For a part, start with files 02 and 03.
- After a change of a migration: write manifests and ways back again, and correct the numbers in the instructions.
- A new database function must be on the opening list of its pages. `cutoverListsAreComplete.test.ts` checks it.
- Temporary files belong on drive D.
- Never pull `main` into this line without a comparison.

## Next, in this order

1. The owner revokes the keys and decides D13.
2. A CPA is named. Without one, stage 9 stays closed in the coming season.
3. The pull request is reviewed.
4. Staging is approved; then migrations, invented data and the complete check there.
5. The old open pull requests are closed or taken up.
6. The 57.0 branch continues from here. It holds the newer agent work, tax planning (stage 8) and report files (stage 7).
