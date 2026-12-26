import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TaxQuestionnaireModal } from '../components/collection/TaxQuestionnaireModal';

vi.mock('../context/AppContext', () => ({ useApp: () => ({ currentUser: { id: 'synthetic', tenantId: 'synthetic-tenant', role: 'client', status: 'active' } }) }));

describe('tax questionnaire', () => {
  const html = renderToStaticMarkup(<TaxQuestionnaireModal isOpen onClose={() => undefined} clientId="synthetic-client" taxYear={2025} />);

  it('names every yes/no question for assistive technology', () => {
    const total = html.match(/type="checkbox"/g)?.length ?? 0;
    // A label that wraps its question and its checkbox gives the checkbox that question as its name.
    const named = [...html.matchAll(/<label\b[^>]*>(.*?)<\/label>/g)].filter(([, body]) => body.includes('type="checkbox"') && /<span[^>]*>[^<]{10,}<\/span>/.test(body)).length;
    expect(total).toBeGreaterThan(15);
    expect(named).toBe(total);
  });
});
