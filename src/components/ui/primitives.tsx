import React, { useId } from 'react';
import { Search, X } from 'lucide-react';
import { BrandedButton, type BrandedButtonProps } from './BrandedButton';
import { BrandedInput, type BrandedInputProps } from './BrandedInput';
import { BrandedSelect, type BrandedSelectProps } from './BrandedSelect';
import { BrandedDatePicker, type BrandedDatePickerProps } from './BrandedDatePicker';

/** Canonical Button primitive — defaults explicitly to type="button" to prevent accidental form submits. */
export const Button: React.FC<BrandedButtonProps> = ({ type = 'button', ...props }) => (
  <BrandedButton type={type} {...props} />
);

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  'aria-label': string;
  variant?: 'ghost' | 'surface' | 'gold' | 'danger';
  size?: 'sm' | 'md';
  isLoading?: boolean;
}

/** Accessible icon-only button requiring an explicit aria-label and >= 40/44px target option. */
export const IconButton: React.FC<IconButtonProps> = ({
  type = 'button',
  variant = 'surface',
  size = 'md',
  isLoading = false,
  disabled,
  className = '',
  children,
  ...props
}) => {
  const sizes = size === 'sm' ? 'h-9 w-9' : 'h-11 w-11';
  const variants = {
    ghost: 'bg-transparent text-[#A9B7C8] hover:text-[#F8FAFC] hover:bg-[#143657]',
    surface: 'bg-[#102D4F] text-[#F8FAFC] border border-[rgba(148,163,184,0.18)] hover:border-[#D4A843]/50 hover:bg-[#143657]',
    gold: 'bg-[#D4A843] text-[#06182B] hover:bg-[#E1BB60]',
    danger: 'bg-[#DC2626] text-white hover:bg-[#B91C1C]',
  }[variant];
  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={`inline-flex items-center justify-center rounded-xl transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-50 disabled:cursor-not-allowed ${sizes} ${variants} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};

export const Input = BrandedInput;
export type InputProps = BrandedInputProps;

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helpText?: string;
  variant?: 'light' | 'dark';
}

export const Textarea: React.FC<TextareaProps> = ({
  id: propId,
  label,
  required,
  error,
  helpText,
  variant = 'dark',
  className = '',
  ...props
}) => {
  const autoId = useId();
  const id = propId || autoId;
  const descId = error ? `${id}-error` : helpText ? `${id}-help` : undefined;
  const isLight = variant === 'light';
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-[#10233D]' : 'text-[#A9B7C8]'}`}>
          {label}
          {required && <span className="text-[#D4A843] ml-1" aria-hidden="true">*</span>}
        </label>
      )}
      <textarea
        id={id}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={descId}
        className={`w-full min-h-[96px] px-3.5 py-2.5 rounded-xl text-sm border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-50 disabled:cursor-not-allowed ${
          isLight
            ? `bg-[#FBF8F1] text-[#10233D] placeholder-[#52657B] ${error ? 'border-[#B42318]' : 'border-[#D8C9A5]'}`
            : `bg-[#102D4F] text-[#F8FAFC] placeholder-[#94A3B8] ${error ? 'border-[#F87171]' : 'border-[rgba(148,163,184,0.18)]'}`
        } ${className}`}
        {...props}
      />
      {error ? (
        <FormError id={`${id}-error`}>{error}</FormError>
      ) : helpText ? (
        <p id={`${id}-help`} className={`mt-1 text-xs ${isLight ? 'text-[#52657B]' : 'text-[#94A3B8]'}`}>{helpText}</p>
      ) : null}
    </div>
  );
};

export const Select = BrandedSelect;
export type SelectProps = BrandedSelectProps;

export const DatePicker = BrandedDatePicker;
export type DatePickerProps = BrandedDatePickerProps;

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  description?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({ id: propId, label, description, className = '', ...props }) => {
  const autoId = useId();
  const id = propId || autoId;
  const descId = description ? `${id}-desc` : undefined;
  return (
    <label htmlFor={id} className={`flex items-start gap-2.5 cursor-pointer select-none ${props.disabled ? 'opacity-60 cursor-not-allowed' : ''} ${className}`}>
      <input
        id={id}
        type="checkbox"
        aria-describedby={descId}
        className="mt-0.5 h-5 w-5 shrink-0 rounded border-[rgba(148,163,184,0.35)] bg-[#071A2E] accent-[#D4A843] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
        {...props}
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-[#F8FAFC]">{label}</span>
        {description && <span id={descId} className="block text-xs text-[#94A3B8] mt-0.5">{description}</span>}
      </span>
    </label>
  );
};

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  name: string;
  legend: string;
  options: RadioOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

export const RadioGroup: React.FC<RadioGroupProps> = ({ name, legend, options, value, onChange, className = '' }) => (
  <fieldset className={`space-y-2 ${className}`}>
    <legend className="text-xs font-semibold text-[#A9B7C8] mb-1">{legend}</legend>
    {options.map(opt => (
      <label
        key={opt.value}
        className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors duration-150 ${
          value === opt.value
            ? 'border-[#D4A843] bg-[rgba(212,168,67,0.10)]'
            : 'border-[rgba(148,163,184,0.18)] bg-[#102D4F] hover:border-[#D4A843]/40'
        } ${opt.disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <input
          type="radio"
          name={name}
          value={opt.value}
          checked={value === opt.value}
          disabled={opt.disabled}
          onChange={() => onChange(opt.value)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[#D4A843] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-[#F8FAFC]">{opt.label}</span>
          {opt.description && <span className="block text-xs text-[#94A3B8] mt-0.5">{opt.description}</span>}
        </span>
      </label>
    ))}
  </fieldset>
);

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}

export const Switch: React.FC<SwitchProps> = ({ checked, onChange, label, disabled = false, id: propId }) => {
  const autoId = useId();
  const id = propId || autoId;
  return (
    <div className="inline-flex items-center gap-2.5">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-50 disabled:cursor-not-allowed ${
          checked ? 'bg-[#D4A843] border-[#D4A843]' : 'bg-[#071A2E] border-[rgba(148,163,184,0.35)]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-4 w-4 rounded-full transition-transform duration-150 ${
            checked ? 'translate-x-6 bg-[#06182B]' : 'translate-x-1 bg-[#94A3B8]'
          }`}
        />
      </button>
      <label htmlFor={id} className="text-sm font-medium text-[#F8FAFC] cursor-pointer">
        {label}
      </label>
    </div>
  );
};

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  onClear?: () => void;
  label?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  id: propId,
  value,
  onClear,
  label = 'Search',
  placeholder = 'Search...',
  className = '',
  ...props
}) => {
  const autoId = useId();
  const id = propId || autoId;
  const hasValue = typeof value === 'string' && value.length > 0;
  return (
    <div className={`relative flex items-center w-full ${className}`}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 pointer-events-none" aria-hidden="true" />
      <input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-xl text-sm bg-[#102D4F] text-[#F8FAFC] placeholder-[#94A3B8] border border-[rgba(148,163,184,0.18)] focus:border-[#D4A843] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
        {...props}
      />
      {hasValue && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="absolute right-2 p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export interface FormErrorProps {
  id?: string;
  children: React.ReactNode;
  className?: string;
}

export const FormError: React.FC<FormErrorProps> = ({ id, children, className = '' }) => (
  <p id={id} role="alert" className={`mt-1 text-xs font-semibold text-[#F87171] ${className}`}>
    {children}
  </p>
);

export interface FormFieldProps {
  htmlFor: string;
  label: string;
  required?: boolean;
  helpText?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  htmlFor,
  label,
  required,
  helpText,
  error,
  children,
  className = '',
}) => (
  <div className={`w-full space-y-1.5 ${className}`}>
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-[#A9B7C8]">
      {label}
      {required && <span className="text-[#D4A843] ml-1" aria-hidden="true">*</span>}
    </label>
    {children}
    {error ? (
      <FormError id={`${htmlFor}-error`}>{error}</FormError>
    ) : helpText ? (
      <p id={`${htmlFor}-help`} className="text-xs text-[#94A3B8]">{helpText}</p>
    ) : null}
  </div>
);
