import React from 'react';
import { Badge, Card } from '../ui';

export interface ScopedEvidencePin {
  source_id: string;
  document_record_id?: string;
  document_version?: number;
  source_hash?: string;
}

export interface ScopedFactEvidenceRow {
  field: string;
  evidence_source_ids: string[];
  evidence_pins: ScopedEvidencePin[];
}

export function isValidFullPin(p: unknown): p is Required<ScopedEvidencePin> {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  const r = p as Record<string, unknown>;
  return (
    typeof r.source_id === 'string' &&
    r.source_id.length > 0 &&
    typeof r.document_record_id === 'string' &&
    r.document_record_id.length > 0 &&
    typeof r.document_version === 'number' &&
    Number.isSafeInteger(r.document_version) &&
    r.document_version > 0 &&
    typeof r.source_hash === 'string' &&
    r.source_hash.length > 0
  );
}

export function indexValidPins(pins: readonly ScopedEvidencePin[]): { valid: boolean; map: Map<string, Required<ScopedEvidencePin>> } {
  const map = new Map<string, Required<ScopedEvidencePin>>();
  if (!Array.isArray(pins)) return { valid: false, map };
  for (const p of pins) {
    if (!isValidFullPin(p) || map.has(p.source_id)) return { valid: false, map };
    map.set(p.source_id, p);
  }
  return { valid: true, map };
}

export function pinMatchesMap(actual: Map<string, Required<ScopedEvidencePin>>, candidate: unknown, expectedId: string): boolean {
  const expected = actual.get(expectedId);
  if (!expected || !isValidFullPin(candidate)) return false;
  return (
    candidate.source_id === expected.source_id &&
    candidate.document_record_id === expected.document_record_id &&
    candidate.document_version === expected.document_version &&
    candidate.source_hash === expected.source_hash
  );
}

export function verifyFactEvidenceRows(
  rows: unknown,
  pinMap: Map<string, Required<ScopedEvidencePin>>,
): { valid: boolean; unpinnedFields: string[]; rows: ScopedFactEvidenceRow[] } {
  if (!Array.isArray(rows)) return { valid: false, unpinnedFields: [], rows: [] };
  const unpinnedFields: string[] = [];
  const seen = new Set<string>();
  const out: ScopedFactEvidenceRow[] = [];
  let valid = true;
  for (const row of rows) {
    if (
      !row ||
      typeof row !== 'object' ||
      typeof (row as ScopedFactEvidenceRow).field !== 'string' ||
      seen.has((row as ScopedFactEvidenceRow).field) ||
      !Array.isArray((row as ScopedFactEvidenceRow).evidence_source_ids) ||
      !Array.isArray((row as ScopedFactEvidenceRow).evidence_pins) ||
      (row as ScopedFactEvidenceRow).evidence_source_ids.length !== (row as ScopedFactEvidenceRow).evidence_pins.length
    ) {
      valid = false;
      continue;
    }
    const typed = row as ScopedFactEvidenceRow;
    seen.add(typed.field);
    out.push(typed);
    if (typed.evidence_source_ids.length === 0) {
      unpinnedFields.push(typed.field);
      continue;
    }
    const ok =
      new Set(typed.evidence_source_ids).size === typed.evidence_source_ids.length &&
      typed.evidence_source_ids.every((id, idx) => typeof id === 'string' && pinMatchesMap(pinMap, typed.evidence_pins[idx], id));
    if (!ok) unpinnedFields.push(typed.field);
  }
  return { valid, unpinnedFields, rows: out };
}

export function FactEvidenceTable({
  caption,
  rows,
  unpinnedFields,
  labels,
}: {
  caption: string;
  rows: readonly ScopedFactEvidenceRow[];
  unpinnedFields: readonly string[];
  labels?: Record<string, string>;
}) {
  if (rows.length === 0) return null;
  return (
    <Card surface="elevated" className="space-y-2">
      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-left uppercase tracking-wider text-[#A9B7C8]">
            <tr>
              <th scope="col" className="py-1.5 pr-3">Fact</th>
              <th scope="col" className="py-1.5 pr-3">Evidence Pin</th>
              <th scope="col" className="py-1.5 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(148,163,184,0.14)] text-[#CBD5E1]">
            {rows.map(row => {
              const unpinned = unpinnedFields.includes(row.field);
              return (
                <tr key={row.field}>
                  <td className="py-1.5 pr-3 text-[#F8FAFC]">{labels?.[row.field] ?? row.field}</td>
                  <td className="py-1.5 pr-3 font-mono text-[#94A3B8]">
                    {row.evidence_pins.length > 0
                      ? row.evidence_pins
                          .map(p => `${p.source_id} · v${p.document_version ?? '?'} · ${(p.source_hash ?? '').slice(0, 10)}`)
                          .join('; ')
                      : 'None supplied'}
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap">
                    <Badge tone={unpinned ? 'error' : 'success'}>
                      {unpinned ? 'Unverified' : 'Pinned'}
                    </Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
