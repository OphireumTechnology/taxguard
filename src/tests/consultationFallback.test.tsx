import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConsultationFallback, consultationErrorText, isIntakeUnavailable } from '../components/public/ConsultationRequestForm';

// Audit finding 4: while the consultation API is closed in production, the page offers the existing fallback.
// The interactive paths (closed before load, closed on submit, and a successful local submission) are in
// src/tests-e2e/12-consultation-legal-reassignment.e2e.test.ts.
describe('consultation fallback when online intake is unavailable', () => {
  it('shows the official telephone and e-mail as working links, and sends nothing', () => {
    const html = renderToStaticMarkup(<ConsultationFallback />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Online consultation requests unavailable"');
    expect(html).toContain('href="tel:+18032001257"');
    expect(html).toContain('Call +1 803 200 1257');
    expect(html).toContain('href="mailto:info@destriataxservices.com?subject=Consultation%20request"');
    expect(html).not.toMatch(/<form|<input|<button/);
  });

  it('treats the closed production API and store outages as unavailable, not as visitor errors', () => {
    expect(isIntakeUnavailable(503, 'API_NOT_RELEASED')).toBe(true);
    expect(isIntakeUnavailable(503, undefined)).toBe(true);
    expect(isIntakeUnavailable(503, 'CONSULTATION_STORE_UNAVAILABLE')).toBe(true);
    expect(isIntakeUnavailable(400, 'CONSULTATION_INPUT_INVALID')).toBe(false);
    expect(isIntakeUnavailable(429, 'CONSULTATION_RATE_LIMITED')).toBe(false);
    expect(isIntakeUnavailable(201, undefined)).toBe(false);
    expect(consultationErrorText('API_NOT_RELEASED')).toContain('+1 803 200 1257');
    expect(consultationErrorText()).toContain('+1 803 200 1257');
  });
});
