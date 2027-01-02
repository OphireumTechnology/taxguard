import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkpaperView } from '../components/workspace/CaseWorkpapersPanel';
import { ReviewQueueView } from '../components/workspace/CaseReviewQueuePanel';
import { onTaxEngineChange, taxEngineMessage, TaxEngineRequestError, taxEngineService, type CaseReviewQueue, type CaseWorkpaper } from '../services/taxEngineService';
import * as api from '../services/api';

const text = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const paper = (over: Partial<CaseWorkpaper> = {}): CaseWorkpaper => ({ workpaperId: 'p1', caseId: 'c', taxYear: 2025, number: 1, version: 1, supersedesId: null, title: 'Wages', purpose: 'Check the wages.', workDone: 'Compared two records.',
  conclusion: 'They agree.', status: 'DRAFT', contentSha256: 'a'.repeat(64), preparedBy: 'writer', createdAt: '2026-12-28T10:00:00Z', submittedAt: null, reviewedBy: null, reviewedAt: null, reviewOutcome: null, reviewNote: null, stale: [],
  sources: [{ ref: 'document:w2', documentId: 'w2', documentVersion: 1, documentSha256: '1'.repeat(64), fileName: 'wage form.pdf' }], ...over });
const item = (over: Partial<CaseReviewQueue['waiting'][number]> = {}): CaseReviewQueue['waiting'][number] => ({ kind: 'WORKPAPER', id: 'x', title: 'WP-1 Wages', preparedBy: 'writer', since: '2026-12-28T10:00:00Z', canDecide: true, ...over });
const queue = (over: Partial<CaseReviewQueue> = {}): CaseReviewQueue => ({ caseId: 'c', reviewer: true, waiting: [], ...over });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('work paper', () => {
  it('names state, writer, version and source, and says when no document is linked', () => {
    const page = text(<WorkpaperView paper={paper()} older={[]} />);
    for (const part of ['WP-1', 'version 1', 'Draft', 'Written by writer', 'wage form.pdf (version 1)', 'They agree.']) expect(page).toContain(part);
    expect(page).not.toContain('Older versions'); expect(text(<WorkpaperView paper={paper({ sources: [] })} older={[]} />)).toContain('No document is linked.');
  });
  it('an outdated paper never reads as approved, and names the reason', () => {
    const page = text(<WorkpaperView paper={paper({ status: 'APPROVED', reviewedBy: 'judge', reviewOutcome: 'APPROVED', stale: [{ ref: 'document:w2', reason: 'DOCUMENT_SUPERSEDED' }] })} older={[]} />);
    expect(page).toContain('Out of date'); expect(page).toContain('a newer version of the document replaced it'); expect(page).toContain('approved by judge');
  });
  it('keeps the older versions readable with their decision', () => {
    const page = text(<WorkpaperView paper={paper({ version: 2 })} older={[paper({ status: 'SUPERSEDED', conclusion: 'The first text.', reviewedBy: 'judge', reviewOutcome: 'RETURNED', reviewNote: 'Name the bank.' })]} />);
    for (const part of ['Older versions (1)', 'The first text.', 'returned by judge', 'Name the bank.']) expect(page).toContain(part);
  });
});

describe('what waits for review', () => {
  const view = (q: CaseReviewQueue) => text(<ReviewQueueView queue={q} goTo={() => {}} />);
  it('says plainly that nothing waits, and otherwise how much the reader can decide', () => {
    expect(view(queue())).toContain('Nothing in this case waits');
    expect(view(queue({ waiting: [item()] }))).toContain('1 item waits for a decision. You can decide it.');
    const two = view(queue({ waiting: [item(), item({ id: 'y', kind: 'RESEARCH', title: 'A question', canDecide: false })] })); expect(two).toContain('2 items wait for a decision. You can decide 1 of them.'); expect(two).toContain('you prepared it, so another person decides');
  });
  it('tells everybody else that the reviewer decides, and gives figures of the books no false link', () => {
    const page = view(queue({ reviewer: false, waiting: [item({ kind: 'BOOK_TO_TAX', title: 'Book-to-tax figures 1040', canDecide: false })] }));
    expect(page).toContain('The reviewer of the case decides.'); expect(page).toContain('decided in Book to Tax'); expect(page).not.toContain('Go to'); expect(page).not.toContain('you prepared it');
  });
});

describe('work paper requests', () => {
  it('announce a stored change only after it was stored, and never after a read or a refusal', async () => {
    vi.spyOn(api, 'getStoredToken').mockReturnValue('synthetic-token'); const seen = vi.fn(), stop = onTaxEngineChange(seen);
    const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
    answer(200, { items: [] }); await taxEngineService.workpapers('c'); expect(seen).not.toHaveBeenCalled();
    answer(409, { code: 'WORKPAPER_STALE' }); await expect(taxEngineService.submitWorkpaper('p')).rejects.toMatchObject({ code: 'WORKPAPER_STALE' }); expect(seen).not.toHaveBeenCalled();
    answer(200, paper({ status: 'SUBMITTED' })); await taxEngineService.submitWorkpaper('p'); expect(seen).toHaveBeenCalledTimes(1);
    stop(); await taxEngineService.submitWorkpaper('p'); expect(seen).toHaveBeenCalledTimes(1);
  });
  it('refusals are explained in words', () => {
    const say = (code: string, detail?: string) => taxEngineMessage(new TaxEngineRequestError(409, code, detail));
    expect(say('WORKPAPER_SOURCE_UNRESOLVED', 'document:w2|DOCUMENT_NOT_REVIEWED')).toMatch(/document:w2: .*review/); expect(say('WORKPAPER_STALE')).toContain('A new version is needed');
    for (const code of ['WORKPAPER_PREPARER_REQUIRED', 'WORKPAPER_REVIEWER_REQUIRED', 'WORKPAPER_NOT_FOUND', 'WORKPAPER_INPUT_INVALID', 'WORKPAPER_NOT_REVISABLE', 'WORKPAPER_NOT_CHANGED', 'WORKPAPER_NOT_DRAFT', 'WORKPAPER_NOT_SUBMITTED', 'CASE_NOT_ACTIVE'])
      expect(say(code), code).not.toContain('WORKPAPER');
  });
});
