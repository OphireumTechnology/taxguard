// Capture the selected IDs before asynchronous authorization or evidence reads.
export function snapshotA10Selection(ids: unknown): readonly string[] | null {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 10 ||
      Object.getPrototypeOf(ids) !== Array.prototype ||
      Reflect.ownKeys(ids).length !== ids.length + 1) return null;

  const selected: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(ids, i);
    if (!slot?.enumerable || !('value' in slot) || typeof slot.value !== 'string') return null;
    selected.push(slot.value);
  }
  return Object.freeze(selected);
}
