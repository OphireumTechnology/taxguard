<div align="center">

[![TaxGuard AI animated finance technology banner](docs/visuals/taxguard-finance-motion.svg)](https://destriataxservices.com/)

[Visit Destria Tax Services](https://destriataxservices.com/)

# TaxGuard AI

**Governed tax operations and intelligent workflow engineering**

Destria Tax Services, LLC · Ophireum Technology

[Engineering handbook](docs/engineering-handbook.md) · [Development status](docs/engineering-status.md) · [CI evidence](https://github.com/OphireumTechnology/taxguard/actions) · [Official website](https://destriataxservices.com/)

</div>

> **Development status (December 12, 2026):** main CI failed; draft repair PR #116 passed 3,889 automated and 421 database tests. Production acceptance is not established. See the dated [status report](docs/engineering-status.md).

## Platform overview

TaxGuard AI brings client onboarding, document collection, tax workflow management, staff operations and governed AI assistance into a shared application architecture. Its design separates client, staff, accountant and administrative experiences and requires authorized human decisions for controlled workflow transitions.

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

Run database and browser tests only with approved synthetic/disposable environments. The current main branch has known CI failures; use the status report for the exact baseline.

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

## Responsible development

Do not publish taxpayer information, credentials or real client documents in this repository. AI assistance does not replace authorized professional review. No regulatory certification or production-readiness claim is implied by this documentation.
