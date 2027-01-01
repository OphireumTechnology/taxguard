import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onTaxEngineChange, taxEngineMessage, taxEngineService, type CaseReviewQueue, type ReviewItemKind } from '../../services/taxEngineService';

/**
 * Everything in this case that waits for a decision, in one list at the top of the case, with a way to each part of the
 * page. It only reads (proposal 20261228090000): every decision is made in its own part, under its own rules.
 */
const PART: Record<ReviewItemKind, { label: string; heading: string | null }> = {
  EXCEPTION: { label: 'Open point', heading: 'case-exceptions-heading' }, PLAN: { label: 'Tax plan', heading: 'case-plans-heading' }, WORKPAPER: { label: 'Work paper', heading: 'case-workpapers-heading' }, CALCULATION: { label: 'Calculation', heading: 'case-runs-heading' },
  RESEARCH: { label: 'Research', heading: 'case-research-heading' }, CONCLUSION: { label: 'Tax conclusion', heading: 'case-conclusions-heading' },
  RETURN_VERSION: { label: 'Draft return', heading: 'case-draft-return-heading' }, BOOK_TO_TAX: { label: 'Book-to-tax figures', heading: null } };

export function ReviewQueueView({ queue, goTo }: { queue: CaseReviewQueue; goTo: (heading: string) => void }) {
  if (queue.waiting.length === 0) return <p>Nothing in this case waits for a decision.</p>;
  const mine = queue.waiting.filter(x => x.canDecide).length;
  return <>
    <p>{queue.waiting.length === 1 ? '1 item waits' : `${queue.waiting.length} items wait`} for a decision. {queue.reviewer ? `You can decide ${mine === queue.waiting.length ? (mine === 1 ? 'it' : 'all of them') : `${mine} of them`}.` : 'The reviewer of the case decides.'}</p>
    <ul>{queue.waiting.map(x => { const part = PART[x.kind]; return <li key={x.kind + x.id} className="break-words">
      <strong>{part?.label ?? x.kind}</strong>: {x.title} · by {x.preparedBy} · since {new Date(x.since).toLocaleDateString()}{queue.reviewer && !x.canDecide ? ' · you prepared it, so another person decides' : ''}{' '}
      {part?.heading ? <button type="button" onClick={() => goTo(part.heading!)}>Go to {part.label.toLowerCase()}<span className="sr-only">: {x.title}</span></button> : <span>(decided in Book to Tax)</span>}</li>; })}</ul>
  </>;
}

export function CaseReviewQueuePanel({ caseId }: { caseId: string }) {
  const [state, setState] = useState<{ queue: CaseReviewQueue | null; error: string | null }>({ queue: null, error: null });
  const newest = useRef(0);
  const load = useCallback(() => { const mine = ++newest.current;
    taxEngineService.caseReviewQueue(caseId).then(queue => { if (newest.current === mine) setState({ queue, error: null }); })
      .catch(e => { if (newest.current === mine) setState({ queue: null, error: taxEngineMessage(e) }); }); }, [caseId]);
  // Every stored change in another part of the page may add or settle an item, so the list is read again after it.
  useEffect(() => { load(); const stop = onTaxEngineChange(load); return () => { stop(); newest.current++; }; }, [load]);
  const goTo = (id: string) => { const h = document.getElementById(id); if (!h) return; h.tabIndex = -1; h.scrollIntoView({ block: 'start' }); h.focus({ preventScroll: true }); };
  return <section aria-labelledby="case-review-queue-heading">
    <h4 id="case-review-queue-heading">Waiting for review</h4>
    {state.error ? <p role="alert">{state.error} <button type="button" onClick={load}>Retry</button></p> : !state.queue ? <p role="status">Loading what waits for review…</p> : <ReviewQueueView queue={state.queue} goTo={goTo} />}
  </section>;
}
