/**
 * The blocking reasons a stage gate was given, as a new list. Leaving them out means there are none. Anything other
 * than a list of readable texts is damaged evidence: it blocks the stage instead of counting as "nothing blocks".
 */
export function suppliedBlockingReasons(stage: number, supplied: unknown, problem = 'malformed blocking reasons'): string[] {
  if (supplied === undefined) return [];
  // Array.from also visits the gaps of a list with holes, which every() alone would skip.
  if (Array.isArray(supplied) && Array.from(supplied).every(reason => typeof reason === 'string' && reason.trim() !== '')) return [...supplied];
  return [`Stage ${String(stage).padStart(2, '0')} requirement failed: ${problem}`];
}
