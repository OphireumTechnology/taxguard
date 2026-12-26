# 12. Hosted CI verification (MR42)

**On GitHub: 9 success, 1 skipped**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T09:36:57 UTC on one local computer, with synthetic data.

| Commit | Hosted result |
| --- | --- |
| `ded13f49` | Default browser suite failed: name with two matches |
| `84d60cc7` | Default suite passed; audit browser suite failed: a wait that did not wait |
| `412ecb20` | Replaced after 20 minutes by the next commit |
| `809b6a52` | 9 success, 1 skipped |

| | |
| --- | --- |
| Expected | Every check passes on this commit |
| Found | See `docs/release/mr41/13-hosted-ci-verification.md` for each check |
| Evidence | `docs/release/mr41/evidence/hosted-checks.json` |
| Still open | "Supabase Preview" is skipped and does not count as passed |
| Meaning for a release | Needed for a merge, not enough for a deployment |
| Next step | None |
