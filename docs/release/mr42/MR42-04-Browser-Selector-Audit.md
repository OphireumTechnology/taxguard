# 4. Browser selector audit (MR42)

**Two kinds of mistake found and repaired; no test was weakened, skipped or given more time**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T09:36:57 UTC on one local computer, with synthetic data.

| Looked for | Result |
| --- | --- |
| Names that match two elements | "Form mapping" also matched "Form mapping rules": the reported failure. 17 further names were compared with every name in the screens; 7 searched the whole page and are now exact, 10 are limited to one row or form |
| Waits that do not wait | `networkidle` is reached once per page load. After a click it returns at once. 6 places used it so, one of them the check that clients see no staff text. Replaced by `loaded()`: no open request and unchanged text, or an error |
| Fixed pauses | 10 found. 8 replaced. 2 stay, because they prove that something does not happen within a time: no endless reload, no second redirect |
| Checks for "not there" that could run too early | 6 of 64 corrected; the others first wait for content that arrives with the data |
| Roles, style selectors | Style selectors remain where they read a marked value inside an element that was found by name |
| Shared state | Files of one suite share a database on purpose and run in a fixed order; every session has its own browser context. Client and tax year are named in each test |
| Retries, skipped tests | No retries. One test is skipped in the built website and runs in `e2e-devonly` |

| | |
| --- | --- |
| Expected | Every check looks at the right element, after it has loaded |
| Found | Corrected, see the table |
| Evidence | `git diff ded13f49..809b6a52 -- src/tests-e2e` |
| Still open | None known |
| Meaning for a release | The browser results can be trusted more |
| Next step | None |
