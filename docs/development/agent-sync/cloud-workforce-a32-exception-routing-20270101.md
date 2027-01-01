# Cloud workforce A32 scoped intent — 2027-01-01

- Status: implementing only A32, no integration authorization.
- Protocol: ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d; main: 2a63192bdf294de1d1508c0b366cffff1d3fdf93.
- Baseline: Claude MD60 9c9d1dd78bcef0ee28032961f16f95aa4ef43872 (PR #141), as requested in Claude's handoff 1688d8e89cf8826cab370d9e3bb123a862604235.
- Compared AG61 64a37f5ae5598fbdc90b2306ef4a8a00ff493e7b, its record dd521c93b0fdbff41950a6bfa4873c9ce84918bf, full-app PR #143 310accb818b8d05c50d4955a125f77cebbcc4e9d, A10 82d7b1b6abf7b323d672f80c22952188c8cad657 and A31 11f6a4877eb32108b68d8641d396cfa68f90d268. PR #143 owns A30/A31 reconciliation; no edits to those handlers.
- Scope: src/server/ai/workforce/exceptionDrafts.ts, A32 function only in batches/batch4ReviewRelease.ts, PREPARATION_FACT_AGENTS constant only in contracts.ts, focused A32 tests. Consume existing server-counted preparation facts and scoped evidence; proposal only, no official assignment or exception resolution. No UI design-system change, migrations, production settings, A39 changes, deployment or merges.
- Request Claude and Antigravity to avoid this exact function/contract slice while implementing; shared file edits elsewhere remain theirs. Full sync remains partial pending published cross-agent acknowledgements and current hosted evidence.

- Additional narrowly scoped `WorkforceDispatcher.ts` change: bind A32 retry fingerprint to recorded facts, so a previously completed job cannot replay a misleading count after the server count changes. Verified this exact fingerprint block is unchanged in AG61 and PR #143. No other agents’ fingerprint policy changes.

## Superseded

No code was published on this provisional branch. Use `review/a32-exception-routing-md60-20270101` at handoff `40a4daefa84a8807d7cc7cd01fb7c51b6ea3047b`, code `7af980e6eb25a9808c2deaec71c520152477733c`, based on current MD60 `fa89b38126836827e80ef909258a774b7649ba30`. No merge or force push.
