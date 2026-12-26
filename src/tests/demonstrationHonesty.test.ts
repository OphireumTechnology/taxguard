// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-ignore -- plain ESM script without type declarations
import { reachableFiles } from '../../scripts/frontend/late-answers.mjs';

// Read by a person: the first is a lock between browser tabs, never shown; the second numbers an error that the console shows too.
const REVIEWED = ['src/components/auth/AuthPages.tsx', 'src/components/common/ErrorBoundary.tsx'];
const page = (file: string) => /^src\/(components|public-v2|pages)\//.test(file) || file === 'src/App.tsx';
it('no screen invents a confirmation or tracking number', () => {
  const found = (reachableFiles() as string[]).filter(page).filter(f => /`[A-Z][A-Z-]+-?\$\{\s*Math\.(floor|round|random)|\$\{[^}]*Math\.random/.test(readFileSync(f, 'utf8')));
  expect(found.sort()).toEqual(REVIEWED);
});
it.each(['pages/PublicV2ContactPage', 'pages/PublicV2HomePage', 'components/PublicV2ConsultationModal'])('%s says that nothing was sent or saved', name => {
  const text = readFileSync(`src/public-v2/${name}.tsx`, 'utf8');
  expect(text).toContain('Nothing was sent or saved.');
  expect(text).not.toMatch(/registered locally|logged locally|mock record|mock confirmation|Inquiry Confirmed|Booking Confirmed|Submission Registered/);
});
