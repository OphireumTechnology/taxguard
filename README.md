<div align="center">

[![TaxGuard AI animated finance technology banner](docs/visuals/taxguard-finance-motion.svg)](https://destriataxservices.com/)

[Visit Destria Tax Services](https://destriataxservices.com/)

# TaxGuard AI

**Governed tax operations and intelligent workflow engineering**

Destria Tax Services, LLC · Ophireum Technology

[Engineering handbook](docs/engineering-handbook.md) · [Development status](docs/engineering-status.md) · [CI evidence](https://github.com/OphireumTechnology/taxguard/actions) · [Official website](https://destriataxservices.com/)

</div>

> **Development status (December 12, 2026):** repair PR #116 passed CI and was merged into main; consult the latest main workflow for post-merge validation. Production acceptance is not established. See the dated [status report](docs/engineering-status.md).

## Platform overview

TaxGuard AI brings client onboarding, document collection, tax workflow management, staff operations and governed AI assistance into a shared application architecture. Its design separates client, staff, accountant and administrative experiences and requires authorized human decisions for controlled workflow transitions.

## AI-powered tax operating system

TaxGuard AI is designed as a controlled, auditable multi-agent tax operations platform for Destria Tax Services, LLC. Its architecture coordinates 61 registered agents (A00–A60) across 18 tax workflow stages, combining document intelligence, accounting, deterministic tax calculations, compliance, security and authorized professional oversight. The following describes the architecture design, not a certification that every capability is deployed.

### Agent ecosystem and hierarchy

![Animated 61-agent supervisor network](docs/visuals/agent-network-motion.svg)

| Agent range | Responsibility |
|---|---|
| A00 | Supervisor / orchestrator: routing, workflow coordination, policy enforcement and escalation |
| A01–A04 | Client services and onboarding |
| A05–A11 | Document intake, classification, OCR, validation, missing documents, duplicate/fraud signals and evidence |
| A12–A16 | Accounting, reconciliation, journals, financial statements and book-to-tax adjustments |
| A17–A31 | Tax research, federal/state/entity/individual tax intelligence, specialized tax analysis, calculation verification, return preparation, form mapping and diagnostics |
| A32–A35 | Risk, materiality, review and independent quality control |
| A36–A42 | Signature readiness, filing, acknowledgments, rejection and amendment workflows |
| A43–A50 | Practice operations, communications, appointments, tasks, deadlines, billing and records |
| A51–A60 | Governance, security, access controls, audit and platform intelligence |

Agents operate through A00 and defined workflows rather than arbitrary peer-to-peer communication. Access is limited by tenant, role, case, stage and tool permissions. External actions require authorized human approval where policy demands it.

### Controlled agent execution

![Animated agent orchestration conceptual workflow](docs/visuals/agent-orchestration-motion.svg)

*Illustrative process animation; not live system activity.*

```mermaid
flowchart TD
    A[Event or user request] --> B[A00 supervisor]
    B --> C[Identify case and verify permissions]
    C --> D[Select agent and retrieve authorized context]
    D --> E[AI reasoning and structured proposal]
    E --> F[Independent verification]
    F --> G[Confidence, evidence and risk assessment]
    G --> H{Policy decision}
    H -->|Low risk and authorized| I[Controlled automatic action]
    H -->|Material risk| J[Human review]
    J -->|Approved| K[Authoritative action]
    J -->|Rejected or modified| L[Return for correction]
    I --> M[Audit ledger]
    K --> M
    L --> M
```

### Example: W-2 document processing

![Animated document intelligence conceptual workflow](docs/visuals/document-intelligence-motion.svg)

*Illustrative process animation; not live system activity.*

Document upload → A05 intake → security gate → A06 classification → A07 OCR extraction → A08 validation → A10 duplicate/fraud checks → A11 evidence → human validation → A18 federal and A19 state analysis → deterministic tax engine → A28 calculation verification → A30 form mapping → A31 diagnostics → A34 review → human reviewer.

The design separates extracted information, AI proposals, verified calculations and authoritative records. Confidence scores do not replace evidence or required professional approval.

### Tax return multi-agent pipeline

![Animated tax calculation conceptual workflow](docs/visuals/tax-calculation-motion.svg)

*Illustrative process animation; not live system activity.*

Client data, documents and accounting records feed A11 evidence, A16 book-to-tax reconciliation and A17 tax research. Domain agents A18–A27 analyze applicable tax matters. A tax rule engine and deterministic calculation engine produce calculation results; A28 verifies them, A29 prepares the return, A30 maps forms and A31 performs diagnostics. A33 risk/materiality, A34 review and A35 independent quality control precede CPA/EA review and authorized approval. Final outputs include the approved return, workpapers, evidence, audit record and filing status.

### AI governance control plane

![Animated governance conceptual workflow](docs/visuals/governance-motion.svg)

*Illustrative process animation; not live system activity.*

The architecture defines agent, model and prompt registries; tool, data and stage permissions; confidence thresholds; human approval requirements; token/cost limits; model versioning; evaluations; AI audit logs; a kill switch; compliance policy enforcement; and monitoring and alerts.

![Animated AI evidence and audit lineage](docs/visuals/audit-lineage-motion.svg)

Every AI execution is designed to create an `ai_run` record with agent/model/prompt versions, tenant and case identifiers, tax year and workflow stage, source evidence, input/output hashes, confidence, risk, proposed action, review decision, timestamps and audit-event linkage. These records support traceability and reconstruction subject to access and retention controls.

### Human authorization and security

Preparers, reviewers and CPA/EA professionals retain their defined decision authority. Agents cannot grant themselves access, bypass approval, sign returns, or perform unauthorized filing. The design includes authentication, RBAC/RLS, scoped evidence access, private document storage, audit trails and controlled authoritative writes.

### AI Control Center

The proposed administrative control center provides agent registry and configuration, lifecycle status, run outcomes, performance and exception monitoring, token/cost monitoring, security events, human approval queues and emergency kill-switch controls. Dashboard figures in the architecture illustrations are illustrative, not live operating metrics.

### Architecture integration

![Animated 18-stage operating workflow](docs/visuals/stage-network-motion.svg)

The design connects client, staff and admin experiences to authentication and authorization, A00 orchestration, the governance control plane, model providers, tax rules, tools and integrations, evidence, verification, human control, authoritative actions, the 18-stage workflow, PostgreSQL/Supabase and the audit ledger. External integrations include accounting, payments, tax portals, email/calendar and document storage, subject to commissioning.

*Architecture source: TaxGuard AI Architecture Overview, 11-page design supplied by the project owner (pages 1–11).*

## System architecture

![TaxGuard logical system architecture](docs/visuals/taxguard-system-architecture.svg)

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| API | Express, Node.js 22 |
| Data | PostgreSQL, Supabase |
| Verification | Vitest, Playwright, GitHub Actions |
| Target hosting | GitHub Pages, Railway, Supabase |

Target hosting describes the documented design, not verified live deployment.

## Start developing

Prerequisites: Git, Node.js 22.x and npm. Use synthetic data only.

```sh
git clone https://github.com/OphireumTechnology/taxguard.git
cd taxguard
npm ci
npm run dev
```

Configure local environment variables according to repository examples. For AI Studio development, the original setup specifies `GEMINI_API_KEY` in `.env.local`. Never commit secrets. Open the URL printed by the server.

[Google AI Studio workspace](https://ai.studio/apps/6708c49a-93af-4be0-8a2c-666a036ed195)

## Engineering verification

```sh
npm run lint
npm run typecheck
npm run build
npm test
npm run test:db
```

Run database and browser tests only with approved synthetic/disposable environments. Use the latest CI workflow and dated status report for the exact baseline.

## Release governance

![Controlled release pipeline](docs/visuals/taxguard-release-pipeline.svg)

Do not bypass integration guards, weaken tests, alter applied migrations or deploy unreviewed changes. Production requires exact-commit validation, staging acceptance, provider commissioning and owner approval.

## Documentation index

| Document | Purpose |
|---|---|
| [Engineering handbook](docs/engineering-handbook.md) | Setup, architecture, security and verification |
| [Engineering status](docs/engineering-status.md) | Verified CI results and release blockers |
| [Multi-agent integration](docs/development/multi-agent-integration.md) | Branches, source protection and release process |
| [Recovery issue #112](https://github.com/OphireumTechnology/taxguard/issues/112) | CI recovery tracking |
| [Commissioning issue #90](https://github.com/OphireumTechnology/taxguard/issues/90) | Deployment acceptance |

## Founder & executive leadership

**Desmond Hinds** — Founder & Chief Executive Officer, Destria Tax Services, LLC

- **Telephone:** [+1 803 200 1257](tel:+18032001257)
- **Email:** [desmond.hinds@destriataxservices.com](mailto:desmond.hinds@destriataxservices.com)
- **Official website:** [destriataxservices.com](https://destriataxservices.com/)

## Responsible development

Do not publish taxpayer information, credentials or real client documents in this repository. AI assistance does not replace authorized professional review. No regulatory certification or production-readiness claim is implied by this documentation.
