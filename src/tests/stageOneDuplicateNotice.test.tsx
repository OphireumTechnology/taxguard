import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LiveDuplicateNotice } from '../components/portal/StageOneIdentityWizard';

// The browser compared a client with an empty list and then said that the records of the practice held no duplicate (D184).
describe('duplicate check shown to a client', () => {
  it('claims no comparison that did not happen, and says who makes it', () => {
    const page = renderToStaticMarkup(<LiveDuplicateNotice />).replace(/<[^>]+>/g, ' ');
    expect(page).toContain('This page cannot compare your details with other clients'); expect(page).not.toMatch(/zero|no duplicate|cleared|detected/i);
  });
  it('a live client gets the notice instead of the example result, and has no button to repeat it', () => {
    const source = readFileSync('src/components/portal/StageOneIdentityWizard.tsx', 'utf8');
    expect(source).toContain("status === 'CLEARED' && isLiveClient ? <LiveDuplicateNotice />"); expect(source).toMatch(/\{!isLiveClient && <button type="button"\s+onClick=\{handleRunDuplicateCheck\}/);
    expect(source).not.toMatch(/firm client repository|Real-time cross-verification/);
  });
});
