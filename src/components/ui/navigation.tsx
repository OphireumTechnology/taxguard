import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface TabItem {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface TabsProps {
  label: string;
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  panelId?: string;
  className?: string;
}

/** Accessible ARIA tablist supporting ArrowLeft, ArrowRight, Home, and End keyboard navigation. */
export const Tabs: React.FC<TabsProps> = ({ label, items, activeId, onChange, panelId, className = '' }) => {
  const baseId = useId();
  const handleKey = (idx: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    const enabled = items.map((item, i) => ({ item, i })).filter(x => !x.item.disabled);
    const pos = enabled.findIndex(x => x.i === idx);
    if (pos < 0) return;
    let nextPos = -1;
    if (e.key === 'ArrowRight') nextPos = (pos + 1) % enabled.length;
    else if (e.key === 'ArrowLeft') nextPos = (pos - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') nextPos = 0;
    else if (e.key === 'End') nextPos = enabled.length - 1;
    if (nextPos >= 0) {
      e.preventDefault();
      const target = enabled[nextPos];
      onChange(target.item.id);
      document.getElementById(`${baseId}-${target.item.id}`)?.focus();
    }
  };
  return (
    <div role="tablist" aria-label={label} className={`flex flex-wrap gap-1.5 border-b border-[rgba(148,163,184,0.18)] pb-2 ${className}`}>
      {items.map((item, idx) => {
        const selected = item.id === activeId;
        return (
          <button
            key={item.id}
            id={`${baseId}-${item.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={e => handleKey(idx, e)}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-40 disabled:cursor-not-allowed ${
              selected
                ? 'bg-[#D4A843] text-[#06182B]'
                : 'bg-transparent text-[#A9B7C8] hover:bg-[#143657] hover:text-[#F8FAFC]'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
};

export interface AccordionItem {
  id: string;
  title: string;
  content: React.ReactNode;
}

export const Accordion: React.FC<{ items: AccordionItem[]; defaultOpenId?: string; className?: string }> = ({
  items,
  defaultOpenId,
  className = '',
}) => {
  const [openId, setOpenId] = useState<string | null>(defaultOpenId ?? null);
  const baseId = useId();
  return (
    <div className={`divide-y divide-[rgba(148,163,184,0.18)] rounded-xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] ${className}`}>
      {items.map(item => {
        const open = openId === item.id;
        return (
          <div key={item.id}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={`${baseId}-${item.id}`}
              onClick={() => setOpenId(open ? null : item.id)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold text-[#F8FAFC] hover:bg-[#102D4F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E1BB60]"
            >
              <span>{item.title}</span>
              <ChevronDown className={`w-4 h-4 text-[#D4A843] transition-transform duration-150 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {open && (
              <div id={`${baseId}-${item.id}`} className="px-4 pb-4 text-sm text-[#CBD5E1]">
                {item.content}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export const FilterBar: React.FC<{ label?: string; children: React.ReactNode; className?: string }> = ({
  label = 'Filters',
  children,
  className = '',
}) => (
  <div role="region" aria-label={label} className={`flex flex-wrap items-end gap-3 rounded-xl border border-[rgba(148,163,184,0.18)] bg-[#071A2E] p-3 ${className}`}>
    {children}
  </div>
);

export const Pagination: React.FC<{
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}> = ({ page, totalPages, onPageChange }) => (
  <nav aria-label="Pagination" className="flex items-center justify-between gap-3 text-xs text-[#A9B7C8]">
    <button
      type="button"
      disabled={page <= 1}
      onClick={() => onPageChange(page - 1)}
      className="rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#102D4F] px-3 py-2 font-semibold text-[#F8FAFC] hover:border-[#D4A843]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-40 disabled:cursor-not-allowed"
    >
      Previous
    </button>
    <span className="tabular-nums">Page {page} of {Math.max(1, totalPages)}</span>
    <button
      type="button"
      disabled={page >= totalPages}
      onClick={() => onPageChange(page + 1)}
      className="rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#102D4F] px-3 py-2 font-semibold text-[#F8FAFC] hover:border-[#D4A843]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-40 disabled:cursor-not-allowed"
    >
      Next
    </button>
  </nav>
);
