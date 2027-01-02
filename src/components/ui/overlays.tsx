import React, { useId, useState } from 'react';
import { X } from 'lucide-react';
import { DialogLayer } from '../common/DialogLayer';
import { Button } from './primitives';

export interface DialogProps {
  open: boolean;
  label: string;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

/** Accessible modal dialog built directly on the verified DialogLayer focus-trap component. */
export const Dialog: React.FC<DialogProps> = ({
  open,
  label,
  onClose,
  title,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  if (!open) return null;
  return (
    <DialogLayer
      label={label}
      onClose={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
    >
      <div className={`w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto rounded-2xl border border-[rgba(148,163,184,0.22)] bg-[#0D2745] p-5 text-[#F8FAFC] shadow-2xl space-y-4`}>
        <div className="flex items-start justify-between gap-3 border-b border-[rgba(148,163,184,0.18)] pb-3">
          <h2 className="font-serif text-lg font-bold text-[#F8FAFC]">{title || label}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${label}`}
            className="rounded-lg p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#143657] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </DialogLayer>
  );
};

export interface ConfirmationDialogProps {
  open: boolean;
  label: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmationDialog: React.FC<ConfirmationDialogProps> = ({
  open,
  label,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}) => (
  <Dialog open={open} label={label} onClose={onCancel} maxWidthClass="max-w-md">
    <p className="text-sm text-[#CBD5E1] leading-relaxed">{message}</p>
    <div className="flex flex-wrap justify-end gap-2 pt-2">
      <Button variant="outline" size="sm" onClick={onCancel} disabled={busy}>
        {cancelLabel}
      </Button>
      <Button variant={destructive ? 'danger' : 'primary'} size="sm" onClick={onConfirm} isLoading={busy}>
        {confirmLabel}
      </Button>
    </div>
  </Dialog>
);

export interface DrawerProps {
  open: boolean;
  label: string;
  side?: 'left' | 'right';
  onClose: () => void;
  children: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({ open, label, side = 'right', onClose, children }) => {
  if (!open) return null;
  const align = side === 'left' ? 'justify-start' : 'justify-end';
  return (
    <DialogLayer label={label} onClose={onClose} className={`fixed inset-0 z-50 flex ${align} bg-slate-950/75`}>
      <div className="flex h-full w-full max-w-md flex-col overflow-y-auto border-x border-[rgba(148,163,184,0.22)] bg-[#071A2E] p-5 text-[#F8FAFC] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-[rgba(148,163,184,0.18)] pb-3 mb-4">
          <h2 className="font-serif text-lg font-bold">{label}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${label}`}
            className="rounded-lg p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#143657] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </DialogLayer>
  );
};

export const Tooltip: React.FC<{ content: string; children: React.ReactElement }> = ({ content, children }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        'aria-describedby': open ? id : undefined,
      })}
      {open && (
        <span
          id={id}
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#020D18] px-2.5 py-1 text-xs text-[#F8FAFC] shadow-lg"
        >
          {content}
        </span>
      )}
    </span>
  );
};

export interface DropdownMenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  destructive?: boolean;
}

export const DropdownMenu: React.FC<{
  label: string;
  items: DropdownMenuItem[];
  triggerClassName?: string;
}> = ({ label, items, triggerClassName = '' }) => {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  return (
    <div
      className="relative inline-block"
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(v => !v)}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-[rgba(148,163,184,0.22)] bg-[#102D4F] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#D4A843]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E1BB60] ${triggerClassName}`}
      >
        {label}
      </button>
      {open && (
        <ul
          id={menuId}
          role="menu"
          className="absolute right-0 z-40 mt-1.5 min-w-[180px] rounded-xl border border-[rgba(148,163,184,0.25)] bg-[#0D2745] py-1 shadow-xl"
        >
          {items.map(item => (
            <li key={item.id} role="none">
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => { setOpen(false); item.onSelect(); }}
                className={`block w-full px-3.5 py-2 text-left text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E1BB60] disabled:opacity-40 disabled:cursor-not-allowed ${
                  item.destructive ? 'text-[#F87171] hover:bg-red-950/50' : 'text-[#F8FAFC] hover:bg-[#143657]'
                }`}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
