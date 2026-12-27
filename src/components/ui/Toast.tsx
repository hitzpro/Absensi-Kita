import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  key: string;
  type: ToastType;
  title: string;
  message?: string;
  action?: ToastAction;
  durationMs: number;
  createdAt: number;
}

interface ToastGroup {
  key: string;
  type: ToastType;
  items: ToastItem[];
  expanded: boolean;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id' | 'key' | 'durationMs' | 'createdAt'>, durationMs?: number) => void;
  dismissToast: (id: string) => void;
  dismissGroup: (key: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toastStyles: Record<
  ToastType,
  {
    container: string;
    barColor: string;
    iconColor: string;
    label: string;
    Icon: typeof CheckCircle2;
    requiresAction: boolean;
  }
> = {
  success: {
    container: 'bg-[var(--color-bg)] border-[var(--color-success-border)] text-[var(--color-text)]',
    barColor: 'bg-[var(--color-success)]',
    iconColor: 'text-[var(--color-success)]',
    label: 'Berhasil',
    Icon: CheckCircle2,
    requiresAction: false,
  },
  info: {
    container: 'bg-[var(--color-bg)] border-[var(--color-info-border)] text-[var(--color-text)]',
    barColor: 'bg-[var(--color-info)]',
    iconColor: 'text-[var(--color-info)]',
    label: 'Informasi',
    Icon: Info,
    requiresAction: false,
  },
  warning: {
    container: 'bg-[var(--color-bg)] border-[var(--color-warning-border)] text-[var(--color-text)]',
    barColor: 'bg-[var(--color-warning)]',
    iconColor: 'text-[var(--color-warning)]',
    label: 'Peringatan',
    Icon: AlertTriangle,
    requiresAction: true,
  },
  error: {
    container: 'bg-[var(--color-bg)] border-[var(--color-danger-border)] text-[var(--color-text)]',
    barColor: 'bg-[var(--color-danger)]',
    iconColor: 'text-[var(--color-danger)]',
    label: 'Gagal',
    Icon: XCircle,
    requiresAction: true,
  },
};

function ToastCard({
  toast,
  onDismiss,
  showCloseOverride = false,
  closeTitle = 'Tutup notifikasi',
  stackCount = 1,
  onExpandStack,
  onCloseAll,
}: {
  toast: ToastItem;
  onDismiss: (id: string) => void;
  showCloseOverride?: boolean;
  closeTitle?: string;
  stackCount?: number;
  onExpandStack?: () => void;
  onCloseAll?: () => void;
}) {
  const style = toastStyles[toast.type];
  const Icon = style.Icon;
  const isActionToast = style.requiresAction;
  const hasCountdown = !isActionToast && toast.durationMs > 0;
  const isStacked = stackCount > 1;

  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(1); // 1 -> 0
  const remainingRef = useRef(toast.durationMs);
  const lastTickRef = useRef<number | null>(null);

  useEffect(() => {
    if (!hasCountdown) return;
    remainingRef.current = toast.durationMs;
    lastTickRef.current = performance.now();
    setProgress(1);
  }, [hasCountdown, toast.id, toast.durationMs]);

  useEffect(() => {
    if (!hasCountdown) return;
    if (paused) {
      lastTickRef.current = null;
      return;
    }

    let rafId = 0;
    const step = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      remainingRef.current = Math.max(0, remainingRef.current - delta);
      const nextProgress = toast.durationMs > 0 ? remainingRef.current / toast.durationMs : 0;
      setProgress(nextProgress);

      if (remainingRef.current <= 0) {
        onDismiss(toast.id);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [hasCountdown, onDismiss, paused, toast.durationMs, toast.id]);

  // Subtle close button appears for action toasts (error/warning),
  // OR whenever stacked (to close all at once), OR via override.
  const showCloseBtn = isActionToast || isStacked || showCloseOverride;

  const handleCloseClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isStacked && onCloseAll) {
      onCloseAll();
    } else {
      onDismiss(toast.id);
    }
  };

  return (
    <div
      className={`relative pointer-events-auto oa-toast-in ${isStacked ? 'pb-2.5' : ''}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* Back deck layers when identical messages are stacked */}
      {isStacked && stackCount >= 3 && (
        <div
          aria-hidden="true"
          className={`absolute inset-x-3 top-2.5 bottom-0 rounded-[var(--radius-lg)] border opacity-55 pointer-events-none transition-transform duration-200 ${style.container}`}
        />
      )}
      {isStacked && (
        <div
          aria-hidden="true"
          className={`absolute inset-x-1.5 top-1.5 bottom-1 rounded-[var(--radius-lg)] border opacity-80 pointer-events-none transition-transform duration-200 ${style.container}`}
        />
      )}

      <div
        role={isActionToast ? 'alert' : 'status'}
        onClick={isStacked ? onExpandStack : undefined}
        title={isStacked ? 'Klik untuk membuka tumpukan notifikasi' : undefined}
        className={`relative overflow-hidden flex items-start gap-3 p-4 border rounded-[var(--radius-lg)] shadow-md transition-all duration-150 ${style.container} ${
          isStacked ? 'cursor-pointer hover:-translate-y-0.5' : ''
        }`}
      >
        <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${style.iconColor}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-[var(--color-text)] leading-snug">
                <span className="sr-only">{style.label}: </span>
                {toast.title}
              </p>
              {isStacked && (
                <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--color-surface-muted)] border border-[var(--color-border)] text-[var(--color-text)] shrink-0">
                  ×{stackCount}
                </span>
              )}
            </div>
            {toast.message && (
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)] leading-relaxed">
                {toast.message}
              </p>
            )}
            {hasCountdown && (
              <p className="mt-1.5 text-[10px] font-mono text-[var(--color-text-subtle)]">
                {paused
                  ? 'Tertahan'
                  : `Tutup otomatis ${Math.max(1, Math.ceil((progress * toast.durationMs) / 1000))}d`}
              </p>
            )}
          </div>
          {toast.action && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toast.action?.onClick();
                onDismiss(toast.id);
              }}
              className={`oa-press shrink-0 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                toast.type === 'warning'
                  ? 'border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] hover:opacity-90'
                  : toast.type === 'error'
                  ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)] hover:opacity-90'
                  : 'border-[var(--color-accent)]/45 bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              {toast.action.label}
            </button>
          )}
        </div>

        {showCloseBtn && (
          <button
            type="button"
            onClick={handleCloseClick}
            aria-label={isStacked ? 'Tutup semua notifikasi serupa' : closeTitle}
            title={isStacked ? 'Tutup semua' : closeTitle}
            className="oa-press p-1 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {/* Animated shrinking bottom countdown border (left-anchored, pauses on hover) */}
        {hasCountdown && (
          <div
            aria-hidden="true"
            className="absolute bottom-0 left-0 right-0 h-[3px] bg-[var(--color-border)]/40"
          >
            <div
              className={`h-full origin-left ${style.barColor}`}
              style={{
                transform: `scaleX(${Math.max(0, Math.min(1, progress))})`,
                transition: paused ? 'none' : 'transform 60ms linear',
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [groups, setGroups] = useState<ToastGroup[]>([]);

  const dismissToast = useCallback((id: string) => {
    setGroups((prev) =>
      prev
        .map((g) => ({
          ...g,
          items: g.items.filter((item) => item.id !== id),
        }))
        .filter((g) => g.items.length > 0)
    );
  }, []);

  const dismissGroup = useCallback((key: string) => {
    setGroups((prev) => prev.filter((g) => g.key !== key));
  }, []);

  const expandGroup = useCallback((key: string) => {
    setGroups((prev) =>
      prev.map((g) => (g.key === key ? { ...g, expanded: true } : g))
    );
  }, []);

  const pushToast = useCallback(
    (
      toast: Omit<ToastItem, 'id' | 'key' | 'durationMs' | 'createdAt'>,
      durationMs = 4500
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const key = `${toast.type}::${toast.title.trim()}::${(toast.message || '').trim()}`;
      const effectiveDuration =
        toast.type === 'error' || toast.type === 'warning' ? 0 : Math.max(1000, durationMs);
      const nextItem: ToastItem = {
        ...toast,
        id,
        key,
        durationMs: effectiveDuration,
        createdAt: Date.now(),
      };

      setGroups((prev) => {
        const existingIdx = prev.findIndex((g) => g.key === key);
        if (existingIdx >= 0) {
          const updated = [...prev];
          const group = updated[existingIdx];
          updated[existingIdx] = {
            ...group,
            items: [...group.items, nextItem].slice(-6),
          };
          return updated;
        }
        return [
          ...prev.slice(-4),
          { key, type: toast.type, items: [nextItem], expanded: false },
        ];
      });
    },
    []
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast, dismissGroup }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifikasi sistem"
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        {groups.map((group) => {
          if (group.expanded && group.items.length > 1) {
            return (
              <div key={group.key} className="flex flex-col gap-2 pointer-events-auto oa-smart-pop">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-mono text-[var(--color-text-muted)]">
                    {group.items.length} notifikasi serupa
                  </span>
                  <button
                    type="button"
                    onClick={() => dismissGroup(group.key)}
                    className="oa-press text-[10px] font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-danger)] cursor-pointer px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--color-surface)] border border-[var(--color-border)]"
                  >
                    Tutup semua
                  </button>
                </div>
                {group.items.map((item) => (
                  <ToastCard
                    key={item.id}
                    toast={item}
                    onDismiss={dismissToast}
                    showCloseOverride
                  />
                ))}
              </div>
            );
          }

          const latest = group.items[group.items.length - 1];
          return (
            <ToastCard
              key={`${group.key}-${group.items.length}`}
              toast={latest}
              onDismiss={dismissToast}
              stackCount={group.items.length}
              onExpandStack={() => expandGroup(group.key)}
              onCloseAll={() => dismissGroup(group.key)}
            />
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
