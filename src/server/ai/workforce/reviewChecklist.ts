import { a10ComparisonKey, validA10Principal } from '../../../shared/a10ReviewHistory';

export function reviewChecklist(payload: Readonly<Record<string, unknown>>) {
  const { workpapers_complete: complete, unresolved_diagnostics: count } = payload;
  if (complete !== undefined && typeof complete !== 'boolean') throw new TypeError('INVALID_WORKPAPER_FLAG');
  if (count !== undefined && (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0))
    throw new TypeError('INVALID_DIAGNOSTIC_COUNT');
  function list(value: unknown, limit: number, length: number): string[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > limit) throw new TypeError('INVALID_REVIEW_LIST');
    const unique = new Set<string>();
    for (const entry of value) {
      if (typeof entry !== 'string' || !entry.replace(/[\s\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '') || entry.length > length || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(entry))
        throw new TypeError('INVALID_REVIEW_ENTRY');
      unique.add(entry.trim());
    }
    return [...unique];
  }
  const questions = list(payload.review_questions, 20, 180);
  if (Array.isArray(payload.evidence_source_ids) && !payload.evidence_source_ids.every(validA10Principal))
    throw new TypeError('INVALID_REVIEW_SOURCE');
  const sources = list(payload.evidence_source_ids, 50, 128);
  if (Array.isArray(payload.evidence_source_ids) &&
      new Set(sources.map(a10ComparisonKey)).size !== payload.evidence_source_ids.length)
    throw new TypeError('DUPLICATE_REVIEW_SOURCE');
  const actions: Array<{ code: string; message: string }> = [];
  if (complete !== true) actions.push({ code: 'A34_WORKPAPERS_INCOMPLETE', message: 'Confirm workpapers against verified documents.' });
  if (count === undefined) actions.push({ code: 'A34_DIAGNOSTICS_UNKNOWN', message: 'Obtain a current diagnostic count.' });
  else if ((count as number) > 0) actions.push({ code: 'A34_UNRESOLVED_DIAGNOSTICS', message: `Resolve ${count} open diagnostic(s).` });
  return { questions, sources, actions, workpapersComplete: complete === true, unresolvedDiagnostics: (count as number | undefined) ?? null };
}
