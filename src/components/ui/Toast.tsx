import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>, durationMs?: number) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toastStyles: Record<
  ToastType,
  { container: string; iconColor: string; label: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    container: 'bg-[var(--color-bg)] border-[var(--color-success-border)] text-[var(--color-text)]',
    iconColor: 'text-[var(--color-success)]',
    label: 'Berhasil',
    Icon: CheckCircle2,
  },
  error: {
    container: 'bg-[var(--color-bg)] border-[var(--color-danger-border)] text-[var(--color-text)]',
    iconColor: 'text-[var(--color-danger)]',
    label: 'Gagal',
    Icon: XCircle,
  },
  warning: {
    container: 'bg-[var(--color-bg)] border-[var(--color-warning-border)] text-[var(--color-text)]',
    iconColor: 'text-[var(--color-warning)]',
    label: 'Peringatan',
    Icon: AlertTriangle,
  },
  info: {
    container: 'bg-[var(--color-bg)] border-[var(--color-info-border)] text-[var(--color-text)]',
    iconColor: 'text-[var(--color-info)]',
    label: 'Informasi',
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>, durationMs = 4500) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);

      if (durationMs > 0) {
        window.setTimeout(() => {
          dismissToast(id);
        }, durationMs);
      }
    },
    [dismissToast]
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifikasi sistem"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((toast) => {
          const style = toastStyles[toast.type];
          const Icon = style.Icon;
          return (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-3 p-4 border rounded-[var(--radius-lg)] shadow-sm transition-all duration-150 ${style.container}`}
            >
              <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${style.iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--color-text)]">
                  <span className="sr-only">{style.label}: </span>
                  {toast.title}
                </p>
                {toast.message && (
                  <p className="mt-0.5 text-xs text-[var(--color-text-muted)] leading-relaxed">
                    {toast.message}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Tutup notifikasi"
                className="p-1 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
