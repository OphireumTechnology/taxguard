import React, { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/**
 * The darkened layer with a dialog on it. It is announced by its name, takes the keyboard focus, keeps it, closes with
 * Escape like its own close button, and gives the focus back to the place it was opened from.
 */
export function DialogLayer({ label, onClose, className, children }: { label: string; onClose: () => void; className: string; children: React.ReactNode }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    if (!layer.current?.contains(opener)) layer.current?.focus();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, []);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    if (event.key !== 'Tab' || !layer.current) return;
    const stops = [...layer.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(e => e.getClientRects().length > 0);
    const first = stops[0], last = stops[stops.length - 1], at = document.activeElement;
    if (!first) event.preventDefault();
    else if (event.shiftKey ? at === first || at === layer.current : at === last) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  };
  return <div ref={layer} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown} className={className}>{children}</div>;
}
