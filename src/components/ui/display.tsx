import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronRight, Info } from 'lucide-react';

export type SemanticTone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'gold';

const TONE_CLASSES: Record<SemanticTone, string> = {
  neutral: 'bg-[#102D4F] text-[#CBD5E1] border-[rgba(148,163,184,0.28)]',
  success: 'bg-emerald-950/50 text-emerald-300 border-emerald-500/40',
  warning: 'bg-amber-950/50 text-amber-200 border-amber-400/40',
  error: 'bg-red-950/50 text-[#F87171] border-[#F87171]/40',
  info: 'bg-sky-950/50 text-[#60A5FA] border-[#60A5FA]/40',
  gold: 'bg-[rgba(212,168,67,0.12)] text-[#E1BB60] border-[rgba(212,168,67,0.45)]',
};

const TONE_ICONS: Record<SemanticTone, React.ReactNode> = {
  neutral: <Info className="w-4 h-4 shrink-0" aria-hidden="true" />,
  success: <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />,
  warning: <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />,
  error: <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />,
  info: <Info className="w-4 h-4 shrink-0" aria-hidden="true" />,
  gold: <Info className="w-4 h-4 shrink-0" aria-hidden="true" />,
};

export const Badge: React.FC<{ tone?: SemanticTone; className?: string; children: React.ReactNode }> = ({
  tone = 'neutral',
  className = '',
  children,
}) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]} ${className}`}>
    {children}
  </span>
);

/** Non-color-only status indicator pairing an icon + visible label. */
export const StatusIndicator: React.FC<{ tone: SemanticTone; label: string; className?: string }> = ({
  tone,
  label,
  className = '',
}) => (
  <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${TONE_CLASSES[tone]} rounded-md border px-2 py-1 ${className}`}>
    {TONE_ICONS[tone]}
    <span>{label}</span>
  </span>
);

export const Card: React.FC<{
  surface?: 'card' | 'elevated' | 'deep';
  className?: string;
  children: React.ReactNode;
}> = ({ surface = 'card', className = '', children }) => {
  const bg = surface === 'elevated' ? 'bg-[#102D4F]' : surface === 'deep' ? 'bg-[#071A2E]' : 'bg-[#0D2745]';
  return (
    <div className={`${bg} border border-[rgba(148,163,184,0.18)] rounded-2xl p-4 sm:p-5 text-[#F8FAFC] min-w-0 ${className}`}>
      {children}
    </div>
  );
};

export const Alert: React.FC<{
  tone?: SemanticTone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'info', title, children, className = '' }) => (
  <div
    role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
    className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${TONE_CLASSES[tone]} ${className}`}
  >
    {TONE_ICONS[tone]}
    <div className="min-w-0 flex-1 space-y-0.5">
      {title && <p className="font-bold text-[#F8FAFC]">{title}</p>}
      <div className="leading-relaxed">{children}</div>
    </div>
  </div>
);

export const Notification: React.FC<{
  tone?: SemanticTone;
  title: string;
  message?: string;
  timestamp?: string;
  onDismiss?: () => void;
}> = ({ tone = 'info', title, message, timestamp, onDismiss }) => (
  <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-3 text-sm flex items-start justify-between gap-3 ${TONE_CLASSES[tone]}`}>
    <div className="flex items-start gap-2.5 min-w-0">
      {TONE_ICONS[tone]}
      <div className="min-w-0">
        <p className="font-semibold text-[#F8FAFC]">{title}</p>
        {message && <p className="text-xs mt-0.5 opacity-95">{message}</p>}
        {timestamp && <time className="block text-xs text-[#94A3B8] mt-1 tabular-nums">{timestamp}</time>}
      </div>
    </div>
    {onDismiss && (
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="text-xs font-semibold underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
      >
        Dismiss
      </button>
    )}
  </div>
);

export const MetricCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: 'gold' | 'info' | 'warning' | 'error' | 'success';
  onClick?: () => void;
  disabled?: boolean;
}> = ({ label, value, hint, accent = 'gold', onClick, disabled }) => {
  const topBorder = {
    gold: 'border-t-[#D4A843]',
    info: 'border-t-[#60A5FA]',
    warning: 'border-t-[#F59E0B]',
    error: 'border-t-[#F87171]',
    success: 'border-t-[#10B981]',
  }[accent];
  const content = (
    <>
      <span className="block text-xs font-semibold text-[#A9B7C8]">{label}</span>
      <strong className="block text-2xl font-bold text-[#F8FAFC] tabular-nums mt-1.5">{value}</strong>
      {hint && <span className="block text-xs text-[#94A3B8] mt-1">{hint}</span>}
    </>
  );
  const cls = `w-full text-left rounded-xl border border-[rgba(148,163,184,0.18)] border-t-[3px] ${topBorder} bg-[#0D2745] p-4 min-w-0`;
  if (onClick) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={`${cls} transition-colors duration-150 hover:bg-[#102D4F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        {content}
      </button>
    );
  }
  return <div className={cls}>{content}</div>;
};

export const PageHeader: React.FC<{
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ eyebrow, title, description, actions }) => (
  <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[rgba(148,163,184,0.18)]">
    <div className="min-w-0 space-y-1">
      {eyebrow && <p className="text-xs font-semibold uppercase tracking-widest text-[#E1BB60]">{eyebrow}</p>}
      <h1 className="font-serif text-2xl font-bold text-[#F8FAFC]">{title}</h1>
      {description && <p className="text-sm text-[#A9B7C8] max-w-2xl">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
    <div className="min-w-0">
      <h2 className="text-base font-bold text-[#F8FAFC]">{title}</h2>
      {description && <p className="text-xs text-[#94A3B8] mt-0.5">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const ResponsiveGrid: React.FC<{
  cols?: 2 | 3 | 4;
  className?: string;
  children: React.ReactNode;
}> = ({ cols = 3, className = '', children }) => {
  const grid = {
    2: 'grid-cols-1 md:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  }[cols];
  return <div className={`grid gap-4 ${grid} ${className}`}>{children}</div>;
};

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
  href?: string;
}

export const Breadcrumb: React.FC<{ items: BreadcrumbItem[]; className?: string }> = ({ items, className = '' }) => (
  <nav aria-label="Breadcrumb" className={className}>
    <ol className="flex flex-wrap items-center gap-1.5 text-xs text-[#94A3B8]">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <li key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5">
            {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" aria-hidden="true" />}
            {isLast ? (
              <span aria-current="page" className="font-semibold text-[#F8FAFC]">{item.label}</span>
            ) : item.href ? (
              <a href={item.href} className="hover:text-[#E1BB60] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] rounded">
                {item.label}
              </a>
            ) : item.onClick ? (
              <button
                type="button"
                onClick={item.onClick}
                className="hover:text-[#E1BB60] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] rounded"
              >
                {item.label}
              </button>
            ) : (
              <span>{item.label}</span>
            )}
          </li>
        );
      })}
    </ol>
  </nav>
);

export interface AuditTimelineEntry {
  id: string;
  timestamp: string;
  title: string;
  actor?: string;
  detail?: string;
  tone?: SemanticTone;
}

export const AuditTimeline: React.FC<{ entries: AuditTimelineEntry[]; className?: string }> = ({ entries, className = '' }) => (
  <ol className={`relative border-l border-[rgba(148,163,184,0.28)] pl-5 space-y-4 ${className}`}>
    {entries.map(entry => (
      <li key={entry.id} className="relative">
        <span
          aria-hidden="true"
          className={`absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#06182B] ${
            entry.tone === 'error'
              ? 'bg-[#F87171]'
              : entry.tone === 'warning'
                ? 'bg-[#F59E0B]'
                : entry.tone === 'success'
                  ? 'bg-[#10B981]'
                  : 'bg-[#D4A843]'
          }`}
        />
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-[#F8FAFC]">{entry.title}</p>
            <time className="text-xs text-[#94A3B8] tabular-nums">{entry.timestamp}</time>
          </div>
          {entry.actor && <p className="text-xs text-[#A9B7C8]">Actor: {entry.actor}</p>}
          {entry.detail && <p className="text-xs text-[#94A3B8] leading-relaxed">{entry.detail}</p>}
        </div>
      </li>
    ))}
  </ol>
);
