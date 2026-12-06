import React from 'react';

interface BrandedDatePickerProps {
  id?: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  minDate?: string;
  maxDate?: string;
  onChange: (value: string) => void;
  className?: string;
  disabled?: boolean;
}

export const BrandedDatePicker: React.FC<BrandedDatePickerProps> = ({
  id,
  label,
  ariaLabel,
  value,
  minDate,
  maxDate,
  onChange,
  className = '',
  disabled = false,
}) => {
  return (
    <label className={`block text-xs text-slate-300 space-y-1 ${className}`}>
      {label && <span className="block font-medium text-slate-200">{label}</span>}
      <input
        id={id}
        type="date"
        aria-label={ariaLabel || label || 'Date'}
        value={value}
        min={minDate}
        max={maxDate}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#102D4F] px-3 py-2 text-sm text-white focus:outline-none focus:border-[#D4A843]"
      />
    </label>
  );
};
