# 5. Defects of MR46

6 defects found and repaired.

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D116 | P2 | A short failure of the database signed people out | The server answers "try again"; the session stays | `sessionStoreFailure.test.ts` |
| D117 | P2 | After the end of a session, client data stayed on the screen | One common rule: data leaves, the sign-in page opens | `sessionEnd.test.ts`, `25-request-reliability.e2e.test.ts` |
| D118 | P2 | A change without an answer blocked its button for ever, and half an answer looked like an empty list | Ends after 3 minutes and says that it may have been saved. A broken answer is an error | `readTimeLimit.test.ts`, `25-request-reliability.e2e.test.ts` |
| D119 | P2 | An invoice whose answer was lost could block the invoice of the next client | One key for each client. The person sees the saved invoice and can go on | `25-request-reliability.e2e.test.ts` |
| D120 | P2 | The filter in front of the AI missed 10 kinds of secrets and bank data | New patterns and a check directly before a model | `aiSensitiveInput.test.ts`, `aiGovernedGateway.test.ts` |
| D121 | P3 | Pop-up windows could not be used well with the keyboard or a screen reader | One common window: it has a name, keeps the keyboard inside, closes with Escape and goes back to the place before | `dialogLayers.test.ts`, `26-dialog-keyboard.e2e.test.ts` |

## D116

| | |
| --- | --- |
| Cause | The server gave "not signed in" when it could not read the session |
| Effect | Everyone who worked at that moment lost the page and what they had typed |
| Files | src/server/auth.ts; src/server/supabase-db.ts |
| Did the test fail on the old code? | Yes: 7 of 9 tests fail on the old server |

## D117

| | |
| --- | --- |
| Cause | About 19 helpers for requests did not react to "session ended" |
| Effect | The next person at the computer could read it. The server gave out nothing new |
| Files | src/utils/sessionEnd.ts; src/main.tsx |
| Did the test fail on the old code? | Yes, in the browser |

## D118

| | |
| --- | --- |
| Cause | No limit for changes; a broken answer was read as "nothing" |
| Effect | A person reloads and repeats, without knowing whether it was saved |
| Files | src/utils/readTimeLimit.ts |
| Did the test fail on the old code? | Yes, in the browser |

## D119

| | |
| --- | --- |
| Cause | The key against double saving was shared between clients and kept for ever |
| Effect | No wrong invoice. The next one was refused with an unclear message |
| Files | src/components/billing/BillingWorkspacePanel.tsx; src/components/workspace/PracticeClientsPanel.tsx |
| Did the test fail on the old code? | Yes, in the browser |

## D120

| | |
| --- | --- |
| Cause | The list of patterns was incomplete, and one way had no last check |
| Effect | Nothing could leave: no model is connected |
| Files | src/server/ai/sensitiveContent.ts; src/server/ai/gateway/GovernedAIGateway.ts |
| Did the test fail on the old code? | Yes: the old filter missed 13 of 27 examples. The new one misses one, a number encoded on purpose |

## D121

| | |
| --- | --- |
| Cause | 36 windows were built one by one: 29 had no name as a window, 7 did not close with Escape. 42 buttons with only a cross or picture had no name |
| Effect | A blind person did not learn that a window had opened; the keyboard could leave it |
| Files | src/components/common/DialogLayer.tsx and the screens that use it |
| Did the test fail on the old code? | Yes: the rule found all of them in the old code |
