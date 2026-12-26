import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { tr } from '../lib/i18n';

type Toast = { id: number; text: string; kind: 'error' | 'success' };
type ToastFn = (text: string, kind?: Toast['kind']) => void;

const ToastContext = createContext<ToastFn>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback<ToastFn>((text, kind = 'error') => {
    const id = nextId++;
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 3000);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex max-w-md animate-pop items-start gap-2 rounded-xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900"
          >
            {t.kind === 'error'
              ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-red-400 dark:text-red-600" />
              : <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-400 dark:text-emerald-600" />}
            <span className="flex-1">{t.text}</span>
            <button onClick={() => dismiss(t.id)} className="-mr-1 opacity-60 hover:opacity-100" aria-label={tr('Dismiss')}>
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
