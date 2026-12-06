import React, { useMemo, useState } from 'react';

export interface BrandedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface BrandedSelectProps {
  id?: string;
  label?: string;
  value: string;
  options: BrandedSelectOption[];
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
  variant?: 'dark' | 'light' | string;
  searchable?: boolean;
  'aria-label'?: string;
}

export const BrandedSelect: React.FC<BrandedSelectProps> = ({
  id,
  label,
  value,
  options,
  onChange,
  className = '',
  disabled = false,
  variant = 'dark',
  searchable = false,
  'aria-label': ariaLabel,
}) => {
  const [filterText, setFilterText] = useState('');
  const filteredOptions = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter(
      (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q),
    );
  }, [options, searchable, filterText]);

  const selectClass =
    variant === 'light'
      ? 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-[#D4A843]'
      : 'w-full rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#102D4F] px-3 py-2 text-sm text-white focus:outline-none focus:border-[#D4A843]';

  return (
    <label className={`block text-xs text-slate-300 space-y-1.5 ${className}`}>
      {label && <span className="block font-medium text-slate-200">{label}</span>}
      {searchable && (
        <input
          type="search"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter options..."
          className="w-full rounded-lg border border-[rgba(148,163,184,0.2)] bg-[#0A1F38] px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[#D4A843]"
        />
      )}
      <select
        id={id}
        aria-label={ariaLabel || label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {filteredOptions.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
};
