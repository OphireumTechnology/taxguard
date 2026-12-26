import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { documentYears, filingYear, openingYear } from '../utils/taxYear';

// In January the year being filed changes. Screens that name a year in their code would go on with the old one.
const dec = new Date(2026, 11, 31, 23, 59), jan = new Date(2027, 0, 1, 0, 1);
describe('the tax year that screens start with', () => {
  it('moves on by itself at the turn of the year', () => { expect(filingYear(dec)).toBe(2025); expect(filingYear(jan)).toBe(2026); });
  it('a document can be given the year being filed, the five before it, and one already chosen', () => {
    expect(documentYears(2025, dec)).toEqual([2025, 2024, 2023, 2022, 2021, 2020]);
    expect(documentYears(2026, jan)).toEqual([2026, 2025, 2024, 2023, 2022, 2021]);
    expect(documentYears(2019, jan)).toContain(2019);
  });
  it('a client opens with a year they have work in', () => {
    expect(openingYear(2026, [2026, 2025])).toBe(2026); expect(openingYear(2026, [2024, 2025])).toBe(2025); expect(openingYear(2026, [])).toBe(2026);
  });
  it('the client pages name no year of their own', () => {
    for (const f of ['App.tsx', 'context/AppContext.tsx', 'components/workflow/LiveClientWorkflowRouter.tsx', 'components/portal/DocumentUpload.tsx', 'components/portal/modals/UploadModal.tsx', 'components/portal/StageOneIdentityWizard.tsx'])
      expect(fs.readFileSync('src/' + f, 'utf8'), f).not.toMatch(/(?:taxYear|TaxYear|useState|\|\||\?\?|\()\s*(?:=\s*|\(\s*)?20(?:2[4-9])\b(?!-)/);
  });
});
