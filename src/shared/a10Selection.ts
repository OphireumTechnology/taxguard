import { a10ComparisonKey, validA10Principal } from './a10ReviewHistory';

// Capture the selected IDs before asynchronous authorization or evidence reads.
export function snapshotA10Selection(ids: unknown): readonly string[] | null {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10 ||
      Object.getPrototypeOf(ids) !== Array.prototype ||
      Reflect.ownKeys(ids).length !== ids.length + 1) return null;

  const seen = new Set<string>();
  const selected: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(ids, i);
    if (!slot?.enumerable || !('value' in slot) || !validA10Principal(slot.value)) return null;
    const key = a10ComparisonKey(slot.value);
    if (seen.has(key)) return null;
    seen.add(key);
    selected.push(slot.value);
  }
  return Object.freeze(selected);
}
