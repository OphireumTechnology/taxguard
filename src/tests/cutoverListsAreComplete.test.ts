import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROUTE_CUTOVER_CATALOG } from '../server/routeCutover';

// A group of pages opens in production only when the proposals on its list are approved. So the list must name the proposal
// that holds the present definition of every database function its stores call; otherwise the pages could open on a database
// where a function is missing or old. Read from the source, so that a new function cannot be forgotten.
const STORES: Record<string, string[]> = {
  practice: ['practice/practiceStore'], cases: ['practice/caseStore', 'practice/caseFollowUpStore'], vault: ['documents/documentVaultStore', 'documents/documentRequestStore'],
  billing: ['billing/billingStore'], 'book-to-tax': ['bookkeeping/bookToTaxStore'], 'tax-engine': ['taxEngine/taxEngineStore'], communications: ['communications/communicationStore'],
  scheduling: ['appointments/appointmentStore'], 'legal-matters': ['legal/legalMatterStore'], 'audit-center': ['audit/auditCenterStore'], 'stage-one': ['onboarding/onboardingStore'],
};
const order: string[] = JSON.parse(fs.readFileSync('docs/development/staging-migration-manifest.json', 'utf8')).entries.map((e: { file: string }) => e.file);
const definedIn = new Map<string, string>();
for (const file of order) for (const m of fs.readFileSync(file, 'utf8').replace(/^\s*--.*$/gm, '').matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z0-9_]+)/gi)) definedIn.set(m[1], file);

describe('lists of what must exist before pages open in production', () => {
  it.each(Object.entries(STORES))('%s names the present definition of every function its stores call', (key, stores) => {
    const called = new Set(stores.flatMap(s => [...fs.readFileSync(`src/server/taxguard/${s}.ts`, 'utf8').matchAll(/'(taxguard_[a-z0-9_]+)'/g)].map(m => m[1])).filter(name => definedIn.has(name)));
    expect(called.size, 'functions found in the source').toBeGreaterThan(0);
    const { proposals } = ROUTE_CUTOVER_CATALOG.find(r => r.key === key)!;
    const missing = [...called].filter(name => definedIn.get(name)!.startsWith('docs/proposed-migrations/')).map(name => ({ name, version: definedIn.get(name)!.split('/').at(-1)!.slice(0, 14) })).filter(f => !proposals.includes(f.version));
    expect(missing.map(f => `${f.version} ${f.name}`).sort()).toEqual([]);
  });
});
