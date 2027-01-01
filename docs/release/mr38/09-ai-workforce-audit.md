# 9. AI workforce audit, A00 to A60

**60 agents and one reserved number (A39). None is commissioned. No model is called in production.**

| Question | Finding | Evidence |
| --- | --- | --- |
| Do all agents exist? | Yes. Each runs, gives advice only and stores it as evidence | `aiWorkforcePerAgentValidation.test.ts`, run once per agent |
| Can one reach another practice or client? | No | Same |
| Can one act by itself? | No network call and no write except its own advice | Same |
| Who decides? | A second person, never the preparer. Outdated evidence is refused | Same |
| Can work run twice? | No. A repeat returns the first result; a failed attempt is recorded, not hidden | Same |
| Can it be stopped? | Yes: all agents, one agent, one stage or one tool | Same |
| Time limits, retries, cancellation, circuit breaker | See "AI gateways" in `05-verification-evidence.md` | `aiGovernedGateway`, `mr38ProviderResilience` |
| Simulated success in production? | None found. Production refuses to run an agent that is not commissioned | `aiCommissioningMatrix` |

## Incomplete

| Item | Waits for |
| --- | --- |
| 48 agents have a placeholder name in the registry | The approved list of names and duties. We do not invent them |
| Commissioning of any agent | Owner approval, a provider contract, a budget and a professional reviewer |
| Agents for signing, filing and government answers | Providers |

`docs/development/ai-workforce-audit.md` is the older audit of 2026-10-19. It says that only two capabilities can run; the per-agent tests came later.
