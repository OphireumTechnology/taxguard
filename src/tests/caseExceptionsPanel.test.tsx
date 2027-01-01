import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaseExceptionList } from '../components/workspace/CaseExceptionsPanel';
import { ReviewQueueView } from '../components/workspace/CaseReviewQueuePanel';
import { practiceManagerRequestAllowed } from '../server/practiceManagerAccess';
import { caseMessage, CaseRequestError, type CaseException } from '../services/caseService';
import { taxEngineMessage, TaxEngineRequestError } from '../services/taxEngineService';

const point = (over: Partial<CaseException> = {}): CaseException => ({ exceptionId: 'e1', kind: 'CONTRADICTION', summary: 'Two totals', documentId: null, documentVersion: null, status: 'OPEN', version: 1,
  openedBy: 'writer', openedAt: '2027-01-01T10:00:00Z', canClose: false, history: [], ...over });
const html = (items: CaseException[], notes: Record<string, string> = {}) => renderToStaticMarkup(<CaseExceptionList items={items} busy={false} notes={notes} setNote={() => {}} act={() => {}} />);
const answered = point({ status: 'ANSWERED', version: 2, history: [{ action: 'ANSWERED', note: 'The second total is right', by: 'writer', at: '2027-01-01T11:00:00Z' }] });

afterEach(() => { vi.unstubAllEnvs(); });
describe('open points of a case', () => {
  it('says what an open point stops, and offers only an answer', () => {
    const page = html([point()]);
    expect(page).toContain('1 of 1 not closed. A return of this case cannot be approved until it is.'); expect(page).toContain('Save answer'); expect(page).not.toContain('Close point');
    expect(page).toMatch(/<button[^>]*disabled[^>]*>Save answer/); expect(html([point()], { e1: 'Enough text' })).not.toMatch(/<button[^>]*disabled[^>]*>Save answer/);
  });
  it('shows an answer to everybody and the decision only to the person who may decide', () => {
    const other = html([answered]), reviewer = html([{ ...answered, canClose: true }]);
    for (const page of [other, reviewer]) expect(page).toContain('Answered by writer: The second total is right');
    expect(other).toContain('The reviewer or a manager who did not write the answer decides.'); expect(other).not.toContain('<button'); expect(reviewer).toContain('Close point'); expect(reviewer).toContain('Send back');
  });
  it('a closed point has no more steps', () => {
    const page = html([{ ...answered, status: 'CLOSED' }]); expect(page).toContain('Every point is closed.'); expect(page).not.toContain('<button'); expect(html([])).toContain('No open points are recorded');
  });
  it('the review list leads to it, and refusals are said in plain words', () => {
    expect(renderToStaticMarkup(<ReviewQueueView goTo={() => {}} queue={{ caseId: 'c', reviewer: true, waiting: [{ kind: 'EXCEPTION', id: 'e1', title: 'Answered: Two totals', preparedBy: 'writer', since: '2027-01-01T10:00:00Z', canDecide: true }] }} />)).toContain('Go to open point');
    expect(taxEngineMessage(new TaxEngineRequestError(409, 'CASE_EXCEPTIONS_OPEN'))).toContain('open points'); expect(caseMessage(new CaseRequestError(403, 'CASE_EXCEPTION_REVIEWER_REQUIRED'))).toContain('did not write the answer');
  });
  it('a manager reaches the three steps and nothing else there', () => {
    vi.stubEnv('NODE_ENV', 'test'); vi.stubEnv('TAXGUARD_PRACTICE_STORE', 'durable'); vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:1'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'synthetic');
    for (const [method, path] of [['GET', 'exceptions'], ['POST', 'exceptions'], ['POST', 'exceptions/id_1/answer'], ['POST', 'exceptions/id_1/return'], ['POST', 'exceptions/id_1/close']]) expect(practiceManagerRequestAllowed('practice_manager', method, '/api/cases/id_1/' + path), method + path).toBe(true);
    for (const [method, path] of [['DELETE', 'exceptions/id_1'], ['POST', 'exceptions/id_1/delete'], ['POST', 'exceptions/id_1'], ['GET', 'exceptions/id_1']]) expect(practiceManagerRequestAllowed('practice_manager', method, '/api/cases/id_1/' + path), method + path).toBe(false);
  });
});
