import { useLayoutEffect, useId, useRef, type ReactNode } from 'react';
import { IconClose } from './icons';
import { cx } from '../lib/format';

export function Modal({ open, onClose, title, children, wide, busy = false }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !open) return;
    const opener = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      // React may have detached the dialog before native focus restoration.
      if (opener instanceof HTMLElement && opener.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref} aria-labelledby={label} className={cx('modal', wide ? 'max-w-3xl' : 'max-w-lg')}
      aria-busy={busy}
      onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
      onClick={e => { if (!busy && e.target === e.currentTarget) onClose(); }}>
      <div>
        <header className="modal-header">
          <h2 className="section-title" id={label}>{title}</h2>
          <button type="button" className="icon-btn" disabled={busy} onClick={onClose} aria-label="Close"><IconClose /></button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </dialog>
  );
}
