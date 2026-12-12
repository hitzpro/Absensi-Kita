import { useEffect, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ModalVariant = 'default' | 'success' | 'error' | 'warning' | 'info';

export interface ModalProps {
  open: boolean;
  variant?: ModalVariant;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

const modalVariantMeta: Record<
  ModalVariant,
  { border: string; iconClass: string; badgeText?: string; Icon?: typeof Info }
> = {
  default: {
    border: 'border-[var(--color-border-strong)]',
    iconClass: 'text-[var(--color-text)]',
  },
  success: {
    border: 'border-[var(--color-success-border)]',
    iconClass: 'text-[var(--color-success)]',
    badgeText: 'Berhasil',
    Icon: CheckCircle2,
  },
  error: {
    border: 'border-[var(--color-danger-border)]',
    iconClass: 'text-[var(--color-danger)]',
    badgeText: 'Gagal',
    Icon: XCircle,
  },
  warning: {
    border: 'border-[var(--color-warning-border)]',
    iconClass: 'text-[var(--color-warning)]',
    badgeText: 'Peringatan',
    Icon: AlertTriangle,
  },
  info: {
    border: 'border-[var(--color-info-border)]',
    iconClass: 'text-[var(--color-info)]',
    badgeText: 'Informasi',
    Icon: Info,
  },
};

export function Modal({
  open,
  variant = 'default',
  title,
  description,
  onClose,
  children,
  footer,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const meta = modalVariantMeta[variant];
  const Icon = meta.Icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-lg bg-[var(--color-bg)] border-2 rounded-[var(--radius-lg)] p-6 shadow-xl ${meta.border}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--color-border)]">
          <div className="flex items-start gap-3 min-w-0">
            {Icon && (
              <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${meta.iconClass}`} aria-hidden="true" />
            )}
            <div className="min-w-0">
              {meta.badgeText && (
                <p className={`text-xs font-semibold mb-0.5 ${meta.iconClass}`}>
                  {meta.badgeText}
                </p>
              )}
              <h3 id="modal-title" className="text-base font-semibold text-[var(--color-text)]">
                {title}
              </h3>
              {description && (
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">{description}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="py-5 text-sm text-[var(--color-text)]">{children}</div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
