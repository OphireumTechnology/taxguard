import React from 'react';
import { Loader2 } from 'lucide-react';

interface BrandedButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  disabledReason?: string;
  icon?: React.ReactNode;
}

export const BrandedButton: React.FC<BrandedButtonProps> = ({
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabledReason,
  icon,
  disabled,
  className = '',
  title,
  children,
  ...rest
}) => {
  const base =
    variant === 'primary'
      ? 'bg-gradient-to-r from-[#C99A35] via-[#E5B552] to-[#C99A35] text-[#071D3A] font-bold hover:brightness-105 shadow-md'
      : variant === 'secondary'
        ? 'bg-[#0D2340] text-slate-100 border border-[#1E3A5F] hover:border-[#D4A843]/60'
        : 'bg-transparent text-slate-200 hover:text-white hover:bg-slate-800/40';
  const sizing =
    size === 'sm' ? 'px-3 py-1.5 text-xs' : size === 'lg' ? 'px-6 py-3.5 text-sm' : 'px-4 py-2.5 text-xs';

  const isDisabled = Boolean(disabled || isLoading);

  return (
    <button
      {...rest}
      disabled={isDisabled}
      title={isDisabled && disabledReason ? disabledReason : title}
      className={`inline-flex items-center justify-center gap-2 rounded-xl transition-all disabled:opacity-50 ${base} ${sizing} ${className}`}
    >
      {isLoading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : icon}
      {children}
    </button>
  );
};
