# 10. AI workforce (MR36)

**61 of 61 agents pass their local tests. None is commissioned.** Agents only advise: none can approve a return, post an entry, sign or file. A39 stays reserved.

- The MR35 baseline of 1,339 workforce tests runs inside the unit suite, which passed on `08fbc12d`.
- The workforce browser test, usually skipped, was run with a real browser: 1 of 1 passed. It now has its own hosted job.
- The per-agent matrix is `docs/release/mr35/06-ai-workforce-certification-matrix.md`. No agent code changed in MR36.
- The product register is stricter: 58 agents wait for human policy approval, and A00, A10 and A34 are listed as incomplete.

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 07.01 | Agent specifications | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.02 | Agent handlers | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.03 | Specialist validation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.04 | Evidence requirements | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.05 | Provider contracts | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.06 | Model selection | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.07 | Durable job queues | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.08 | Processing claims | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.09 | Concurrency limits | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.10 | Idempotency | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.11 | Retry classification | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.12 | Cancellation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.13 | Human escalation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.14 | Audit records | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.15 | Versioned policies | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.16 | Token accounting | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.17 | Cost monitoring | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.18 | Model response validation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.19 | Prompt-injection defenses | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.20 | Sensitive-data minimization | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.21 | Provider availability | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.22 | Global and individual kill switches | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.23 | A39 stays reserved; agents advisory only | COMPLETE AND VERIFIED | Report 10 |
| 07.24 | Agents commissioned for real work | BLOCKED BY OWNER AUTHORIZATION | 0 of 61; needs provider terms and owner approval |

## To commission an agent

Provider data-processing terms, owner approval for each specialist, a budget, an accuracy review on synthetic cases, and a named person who handles its output.
