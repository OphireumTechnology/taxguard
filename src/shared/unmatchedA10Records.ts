type Pin = {
  readonly source_id: string;
  readonly document_record_id: string;
  readonly document_version: number;
  readonly source_hash: string;
};

// Call only after the advisory's pins and match groups pass verification.
export function unmatchedA10Records(pins: readonly Pin[]) {
  const records = new Map<string, { id: string; version: number; sources: string[] }>();
  const hashes = new Map<string, string | null>();
  for (const pin of pins) {
    const id = pin.document_record_id.toLowerCase();
    const prior = records.get(id);
    if (prior) {
      prior.sources.push(pin.source_id);
      continue;
    }
    records.set(id, { id, version: pin.document_version, sources: [pin.source_id] });
    hashes.set(pin.source_hash, hashes.has(pin.source_hash) ? null : id);
  }
  return [...hashes.values()].flatMap(id => id === null ? [] : [records.get(id)!]);
}
