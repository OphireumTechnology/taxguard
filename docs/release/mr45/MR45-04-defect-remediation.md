# 4. Defects repaired

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D111 | P2 | A screen that got no answer from the server showed "Loading" for ever | Every read of our API ends after 30 seconds with an error and "Retry". Changes are never cut off, because they may already be saved | `readTimeLimit.test.ts`, `24-client-switching.e2e.test.ts` |
| D112 | P2 | Free text for the assistant used a weaker filter than the AI agents | Both use the same filter | `aiSensitiveInput.test.ts` |
| D113 | P3 | The health pages of the development server said "live" and "operational" for things that nobody had tested | Says "not tested here"; the state of the database comes from its own check | `productionBoundary.test.ts` |
| D114 | P2 | Three demonstration forms showed an invented confirmation number and said that the request was stored | The forms say that nothing was sent or saved. No number | `demonstrationHonesty.test.ts`, `24-client-switching.e2e.test.ts` |
| D115 | P3 | A secret in a setting for the website would have been published without a warning | The build stops and names the setting, never the value | `publicSettingsGuard.test.ts` |

## D111

| | |
| --- | --- |
| Cause | None of the 83 requests in the browser code had a time limit |
| Effect | A person waits without knowing that something is wrong. Looks exactly like the open case R23 |
| Files | src/main.tsx; src/utils/readTimeLimit.ts |
| Did the test fail on the old code? | Yes: on the old screen the test waits 45 seconds in vain |

## D112

| | |
| --- | --- |
| Cause | A second, older list of patterns |
| Effect | Keys, card numbers with spaces and disguised taxpayer numbers would pass. No data could leave: no model is connected |
| Files | src/server/ai/TaxGuardAiPolicy.ts |
| Did the test fail on the old code? | Yes: the old list accepted them |

## D113

| | |
| --- | --- |
| Cause | A setting was taken as proof |
| Effect | An administrator could trust a connection that does not work |
| Files | src/server/routes/adminAndAiRoutes.ts |
| Did the test fail on the old code? | Read in the code; no test failed before |

## D114

| | |
| --- | --- |
| Cause | Old demonstration code |
| Effect | A visitor could believe that the practice will call back |
| Files | src/public-v2/pages/PublicV2HomePage.tsx; PublicV2ContactPage.tsx; components/PublicV2ConsultationModal.tsx |
| Did the test fail on the old code? | Yes: the test fails on the old page |

## D115

| | |
| --- | --- |
| Cause | Every VITE_ setting becomes part of the website; nothing checked it |
| Effect | A mistake at the host would publish a key. No such setting exists today |
| Files | vite.config.ts; scripts/frontend/public-settings-guard.mjs |
| Did the test fail on the old code? | Yes: the old build accepted it |

## Added without a defect

| What | Why |
| --- | --- |
| The server writes a line when a request waits more than 5 seconds, and another when it ends | A stall can be placed. Only method, area, time and status; no person, no number, no content |
| A test reads all screens and finds one that stores an answer without checking that it is still wanted | Earlier defects D91 to D109 were of this kind |
| Tests for interrupted database changes and for opening a session | Reports 7 and 8 |

No test was removed, weakened or repeated until it passed.
