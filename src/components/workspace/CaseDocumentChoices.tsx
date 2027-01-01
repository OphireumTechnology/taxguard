import React, { useCallback, useEffect, useId, useState } from 'react';
import { aiWorkforceService, workforceErrorMessage, type ClientCaseDocument, type ClientWorkforceScope } from '../../services/aiWorkforceService';

export const selectedSourceIds = (value: string) => value.toLowerCase().split(/[\s,]+/).filter(Boolean);

function useCaseDocuments({ tenant_id, client_id, tax_case_id, tax_year }: ClientWorkforceScope) {
  const [items, setItems] = useState<ClientCaseDocument[] | null>(null), [problem, setProblem] = useState('');
  const load = useCallback(() => {
    let current = true;
    setItems(null); setProblem('');
    aiWorkforceService.listCaseDocuments({ tenant_id, client_id, tax_case_id, tax_year })
      .then(rows => { if (current) setItems(rows); }, error => { if (current) setProblem(workforceErrorMessage(error)); });
    return () => { current = false; };
  }, [tenant_id, client_id, tax_case_id, tax_year]);
  useEffect(load, [load]);
  return { items, problem, load };
}

const documentName = (item: ClientCaseDocument) =>
  `${item.file_name} (version ${item.document_version}${item.category ? `, ${item.category.replace(/_/g, ' ')}` : ''})`;

/** One document of the case, for a form whose own fields take its number and version. */
export function CaseDocumentSelect({ scope, onSelect }: {
  scope: ClientWorkforceScope; onSelect: (form: HTMLFormElement, item: ClientCaseDocument | undefined) => void;
}) {
  const { items, problem, load } = useCaseDocuments(scope);
  if (problem) return <p role="alert" className="sm:col-span-2">{problem} <button type="button" className="underline" onClick={load}>Load again</button></p>;
  return (
    <label className="sm:col-span-2">Document of this case (fills in ID and version)
      <select className="block w-full rounded bg-white p-2 text-slate-900" disabled={!items?.length}
        onChange={e => onSelect(e.currentTarget.form!, items?.find(x => x.source_id === e.currentTarget.value))}>
        <option value="">{items === null ? 'Loading documents…' : items.length ? 'Choose a document' : 'No checked document in this case yet'}</option>
        {items?.map(item => <option key={item.source_id} value={item.source_id}>{documentName(item)}</option>)}
      </select>
    </label>
  );
}

/** The checked documents of the case, to tick. The value is the list of source IDs the agent receives. */
export function CaseDocumentChoices({ scope, value, onChange, max, disabled }: {
  scope: ClientWorkforceScope; value: string; onChange: (value: string) => void; max: number; disabled?: boolean;
}) {
  const { items, problem, load } = useCaseDocuments(scope), headingId = useId();
  const chosen = selectedSourceIds(value), full = chosen.length >= max;
  const toggle = (id: string) => onChange((chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id]).join(' '));
  return (
    <fieldset disabled={disabled} aria-describedby={headingId} className="rounded-lg border border-slate-600 p-2">
      <legend className="px-1 font-medium">Documents of this case</legend>
      <p id={headingId} className="text-slate-300">Checked and released documents only. {chosen.length} of up to {max} selected.</p>
      {problem ? <p role="alert">{problem} <button type="button" className="underline" onClick={load}>Load again</button></p>
        : items === null ? <p role="status">Loading documents…</p>
        : items.length === 0 ? <p>No checked document in this case yet.</p>
        : <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">
            {items.map(item => {
              const id = item.source_id.toLowerCase(), checked = chosen.includes(id);
              return <li key={id}><label className="flex min-h-6 items-start gap-2">
                <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={checked} disabled={!checked && full} onChange={() => toggle(id)} />
                <span className="min-w-0 break-words">{documentName(item)}</span>
              </label></li>;
            })}
          </ul>}
    </fieldset>
  );
}
