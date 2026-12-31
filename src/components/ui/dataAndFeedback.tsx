import React, { useId } from 'react';
import { AlertCircle, FileText, Loader2, Upload } from 'lucide-react';
import { EmptyStateCard, type EmptyStateCardProps } from './EmptyStateCard';
import { Button } from './primitives';

export interface TableColumn<T> {
  key: string;
  header: string;
  numeric?: boolean;
  render: (row: T) => React.ReactNode;
}

export function Table<T extends { id: string }>({
  caption,
  columns,
  rows,
  emptyMessage = 'No records available.',
  className = '',
}: {
  caption: string;
  columns: TableColumn<T>[];
  rows: T[];
  emptyMessage?: string;
  className?: string;
}) {
  return (
    <div className={`w-full overflow-x-auto rounded-xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] ${className}`}>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-[#102D4F] text-xs uppercase tracking-wider text-[#A9B7C8]">
          <tr>
            {columns.map(col => (
              <th key={col.key} scope="col" className={`px-3.5 py-2.5 font-semibold whitespace-nowrap ${col.numeric ? 'text-right' : ''}`}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[rgba(148,163,184,0.14)] text-[#F8FAFC]">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3.5 py-6 text-center text-sm text-[#94A3B8]">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map(row => (
              <tr key={row.id} className="hover:bg-[#143657]/50">
                {columns.map(col => (
                  <td key={col.key} className={`px-3.5 py-2.5 ${col.numeric ? 'text-right tabular-nums' : ''}`}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export const Skeleton: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div aria-hidden="true" className={`animate-pulse rounded-lg bg-[#143657]/70 ${className}`} />
);

export const LoadingIndicator: React.FC<{ label?: string; className?: string }> = ({
  label = 'Loading…',
  className = '',
}) => (
  <div role="status" className={`inline-flex items-center gap-2 text-sm text-[#A9B7C8] ${className}`}>
    <Loader2 className="w-4 h-4 animate-spin text-[#D4A843]" aria-hidden="true" />
    <span>{label}</span>
  </div>
);

export const EmptyState = EmptyStateCard;
export type EmptyStateProps = EmptyStateCardProps;

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}> = ({ title = 'Unable to load this section', message, onRetry, retryLabel = 'Retry' }) => (
  <div role="alert" className="rounded-2xl border border-[#F87171]/40 bg-red-950/30 p-5 text-center space-y-3">
    <AlertCircle className="w-7 h-7 text-[#F87171] mx-auto" aria-hidden="true" />
    <h3 className="font-serif text-base font-bold text-[#F8FAFC]">{title}</h3>
    <p className="text-sm text-[#CBD5E1] max-w-md mx-auto">{message}</p>
    {onRetry && (
      <div className="pt-1">
        <Button variant="outline" size="sm" onClick={onRetry}>{retryLabel}</Button>
      </div>
    )}
  </div>
);

export const ProgressIndicator: React.FC<{
  label: string;
  value: number;
  max?: number;
}> = ({ label, value, max = 100 }) => {
  const safeMax = Math.max(1, max);
  const pct = Math.min(100, Math.max(0, Math.round((value / safeMax) * 100)));
  return (
    <div className="w-full space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#A9B7C8]">{label}</span>
        <span className="font-semibold text-[#F8FAFC] tabular-nums">{pct}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 w-full overflow-hidden rounded-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)]"
      >
        <div className="h-full bg-[#D4A843] transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

export const FileUpload: React.FC<{
  label: string;
  accept?: string;
  disabled?: boolean;
  helperText?: string;
  onFileSelect: (file: File | null) => void;
}> = ({ label, accept, disabled, helperText, onFileSelect }) => {
  const id = useId();
  return (
    <div className="rounded-xl border border-dashed border-[rgba(148,163,184,0.35)] bg-[#071A2E] p-4 space-y-2">
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC] cursor-pointer">
        <Upload className="w-4 h-4 text-[#D4A843]" aria-hidden="true" />
        <span>{label}</span>
      </label>
      <input
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={e => onFileSelect(e.target.files?.[0] ?? null)}
        className="block w-full text-xs text-[#A9B7C8] file:mr-3 file:rounded-lg file:border-0 file:bg-[#D4A843] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[#06182B] hover:file:bg-[#E1BB60] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
      />
      {helperText && <p className="text-xs text-[#94A3B8]">{helperText}</p>}
    </div>
  );
};

export const DocumentPreview: React.FC<{
  fileName: string;
  version?: number | string;
  checksum?: string;
  statusLabel?: string;
  children?: React.ReactNode;
}> = ({ fileName, version, checksum, statusLabel, children }) => (
  <section aria-label={`Document preview: ${fileName}`} className="rounded-xl border border-[rgba(148,163,184,0.18)] bg-[#071A2E] p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(148,163,184,0.18)] pb-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <FileText className="w-4 h-4 text-[#D4A843] shrink-0" aria-hidden="true" />
        <span className="truncate text-sm font-semibold text-[#F8FAFC]">{fileName}</span>
        {version !== undefined && <span className="text-xs text-[#94A3B8] tabular-nums">v{version}</span>}
      </div>
      {statusLabel && <span className="text-xs font-semibold text-[#E1BB60]">{statusLabel}</span>}
    </div>
    {checksum && <p className="text-xs font-mono text-[#94A3B8] break-all">SHA-256: {checksum}</p>}
    {children && <div className="text-sm text-[#CBD5E1]">{children}</div>}
  </section>
);
