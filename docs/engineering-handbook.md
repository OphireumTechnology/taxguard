# TaxGuard AI engineering handbook

## Scope and architecture

TaxGuard AI is a governed tax-operations application for Destria Tax Services, LLC. The repository is the canonical source for application code. The documented deployment topology uses GitHub Pages for the static frontend, Railway for the Express API, and Supabase PostgreSQL/private Storage. This is a design description, not proof of live commissioning.

![Logical architecture](visuals/taxguard-system-architecture.svg)

The source package declares React 19, TypeScript 5.8, Vite 6, Express 4, Node 22, PostgreSQL and Supabase clients. Vitest and Playwright support verification. The architecture evidence reports 230 requirements, 61 agents and 18 stages on the December 12 repair candidate; these are inventory counts, not a claim that every capability is commissioned.

## Development setup

Install Git and Node.js 22.x. Use synthetic data only. Clone the repository, create a scoped branch, run `npm ci`, inspect the repository environment examples, and configure `.env.local` for local development as needed. The original AI Studio setup specifies GEMINI_API_KEY. Never commit credentials or expose server-only secrets through frontend variables.

```sh
git clone https://github.com/OphireumTechnology/taxguard.git
cd taxguard
git switch -c chatgpt/my-scoped-change
npm ci
npm run dev
```

Use the URL printed by the development server. Do not assume that startup establishes database readiness. Historical main commits had integration guard failures; the 2026-12-12 current-main CI completed successfully. Consult the latest [engineering status](engineering-status.md) and exact commit before making release claims.

## Verification commands

| Command | Purpose |
|---|---|
| npm run lint | TypeScript-based lint |
| npm run typecheck | Static type validation |
| npm run build | Frontend and bundled server |
| npm test | Automated Vitest suite |
| npm run test:db | Database integration suite; disposable environment only |
| npm run test:e2e | End-to-end runner; inspect configuration first |
| npm run security:secrets | High-confidence secret pattern scan |
| npm run staging:manifest | Migration inventory |
| npm run staging:recovery:local | Local logical recovery rehearsal |

Use the actual CI workflow as the authoritative execution sequence. Never target a live taxpayer database with test commands.

## Security and data handling

Enforce server-side tenant and role authorization, authenticated sessions, scoped case records and private document storage. Do not replace real production services with synthetic success responses. AI outputs are advisory until the required authorized human review. Treat taxpayer data, credentials and documents as sensitive; do not place them in public issues, screenshots, logs or test fixtures. Keep applied migrations immutable; corrections require reviewed new migrations.

## Integration and release

![Release pipeline](visuals/taxguard-release-pipeline.svg)

Follow [multi-agent integration](development/multi-agent-integration.md). Use scoped agent branches and review changes against current main. Preserve integration guard and traceability checks. Review the exact candidate SHA, reconcile overlapping PRs, require successful main CI, and commission staging before requesting production approval. Do not enable external services or deploy without authorization.

## Known limitations

See [development status](engineering-status.md). Browser acceptance, hosted database/provider commissioning and physical recovery rehearsal remain unverified in the cited candidate evidence. Stage 10 approval and Stage 17 renewal remain unavailable in the recovered candidate until authorized services are connected, according to PR #116. No claim of tax filing certification or regulatory compliance is made.

## Maintenance

Update the status document after each accepted release with the exact commit and workflow links. Preserve approved branding and existing architecture records. For a regression, record reproduction, affected SHA, failing test, root cause, repair and independent validation.
