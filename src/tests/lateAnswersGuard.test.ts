// @vitest-environment node
import { describe, expect, it } from 'vitest';
// @ts-ignore -- plain ESM script without type declarations
import { audit, reachableFiles, uncheckedEffects } from '../../scripts/frontend/late-answers.mjs';

// Each was read by a person. The parent gives the first four a new copy per case, client or person, so an answer cannot
// reach another one; the stage one panel has one list and no choice.
const REVIEWED = ['src/components/legal/LegalMattersPanel.tsx [load]', 'src/components/onboarding/DurableStageOnePanel.tsx [load]',
  'src/components/portal/dashboard/ClientLegalAndAdvisorPanels.tsx [load]', 'src/components/portal/dashboard/ClientLegalAndAdvisorPanels.tsx [load]', 'src/components/workspace/CaseAiWorkforcePanel.tsx [load]'];
const effect = (body: string, deps: string) => `export function X({ id }) { const [a, setA] = useState(null); const load = async () => { setA(await ask(id)); };
  const all = useCallback(async () => { setA(await ask()); }, []); useEffect(() => { ${body} }, ${deps}); return null; }`;

describe('late answers', () => {
  it('no new screen stores an answer without checking that it is still wanted', () => {
    expect(reachableFiles().length).toBeGreaterThan(300);
    expect(audit()).toEqual(REVIEWED);
  });
  it.each([['ask(id).then(setA); ask(id).then(x => setA(x));', '[id]'], ['void load();', '[id]']])('finds %s', (body, deps) => { expect(uncheckedEffects(effect(body, deps))).toHaveLength(1); });
  it.each([['let wanted = true; ask(id).then(x => { if (wanted) setA(x); }); return () => { wanted = false; };', '[id]'], ['ask().then(x => setA(x));', '[]'], ['void all();', '[all]']])(
    'accepts %s', (body, deps) => { expect(uncheckedEffects(effect(body, deps))).toEqual([]); });
});
