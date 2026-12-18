import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface ToastAction {
  label: string;
  onClick: () => void;
}
interface Toast {
  id: number;
  message: string;
  action?: ToastAction;
}

let counter = 1;
const ToastCtx = createContext<(message: string, action?: ToastAction) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((message: string, action?: ToastAction) => {
    const id = counter++;
    setToasts((t) => [...t, { id, message, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="toast-stack pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex max-w-full break-words items-center gap-3 rounded-ctl border border-brass-line bg-surface-l2 px-4 py-2.5 text-sm shadow-pop dark:bg-surface-2"
          >
            <span className="text-ink-l2 dark:text-ink-2">{t.message}</span>
            {t.action && (
              <button
                className="rounded-ctl px-2.5 py-1 text-xs font-semibold text-brass-deep hover:bg-brass-dim dark:text-brass"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}
