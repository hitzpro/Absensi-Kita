import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ModalVariant = 'default' | 'success' | 'error' | 'warning' | 'info';

export interface ModalProps {
  open: boolean;
  variant?: ModalVariant;
  /** 'drawer' renders as a bottom sheet on mobile and centered modal on desktop (use for input/form modals); 'dialog' stays centered on all viewports (use for alerts/confirmations). */
  mode?: 'dialog' | 'drawer';
  title: string;
  description?: ReactNode;
  subtitleLeft?: ReactNode;
  subtitleRight?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** When false, disables outer modal body scrolling so an inner list container can scroll independently. */
  bodyScrollable?: boolean;
}

// Fast, crisp macOS-style pop-up animation constants
const MODAL_SMALL: Keyframe = { opacity: 0, transform: 'scale(0.86)' };
const MODAL_NORMAL: Keyframe = { opacity: 1, transform: 'scale(1)' };
const MODAL_OPEN_TIMING: KeyframeAnimationOptions = {
  duration: 150,
  easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.08)',
  fill: 'both',
};
const MODAL_CLOSE_TIMING: KeyframeAnimationOptions = {
  duration: 95,
  easing: 'cubic-bezier(0.4, 0, 1, 1)',
  fill: 'forwards',
};

const modalVariantMeta: Record<
  ModalVariant,
  {
    border: string;
    iconClass: string;
    iconBgClass: string;
    Icon?: typeof Info;
  }
> = {
  default: {
    border: 'border-[var(--color-border-strong)]',
    iconClass: 'text-[var(--color-text)]',
    iconBgClass: 'bg-[var(--color-surface-muted)] border-[var(--color-border-strong)]',
  },
  success: {
    border: 'border-[var(--color-success-border)]',
    iconClass: 'text-[var(--color-success)]',
    iconBgClass: 'bg-[var(--color-success-soft)] border-[var(--color-success-border)]',
    Icon: CheckCircle2,
  },
  error: {
    border: 'border-[var(--color-danger-border)]',
    iconClass: 'text-[var(--color-danger)]',
    iconBgClass: 'bg-[var(--color-danger-soft)] border-[var(--color-danger-border)]',
    Icon: XCircle,
  },
  warning: {
    border: 'border-[var(--color-warning-border)]',
    iconClass: 'text-[var(--color-warning)]',
    iconBgClass: 'bg-[var(--color-warning-soft)] border-[var(--color-warning-border)]',
    Icon: AlertTriangle,
  },
  info: {
    border: 'border-[var(--color-info-border)]',
    iconClass: 'text-[var(--color-info)]',
    iconBgClass: 'bg-[var(--color-info-soft)] border-[var(--color-info-border)]',
    Icon: Info,
  },
};

export function Modal({
  open,
  variant = 'default',
  mode = 'dialog',
  title,
  description,
  subtitleLeft,
  subtitleRight,
  onClose,
  children,
  footer,
  bodyScrollable = true,
}: ModalProps) {
  const [rendered, setRendered] = useState(open);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);
  const runningAnimsRef = useRef<Animation[]>([]);

  const cancelRunningAnims = useCallback(() => {
    for (const anim of runningAnimsRef.current) {
      try {
        anim.cancel();
      } catch {
        // ignore finished animations
      }
    }
    runningAnimsRef.current = [];
  }, []);

  // Coordinate mount + fast exit animation
  useLayoutEffect(() => {
    if (open) {
      closingRef.current = false;
      if (!rendered) {
        setRendered(true);
      }
      return;
    }

    if (!rendered || closingRef.current) return;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel || !backdrop || typeof panel.animate !== 'function') {
      setRendered(false);
      return;
    }

    closingRef.current = true;
    cancelRunningAnims();
    const panelAnim = panel.animate([MODAL_NORMAL, MODAL_SMALL], MODAL_CLOSE_TIMING);
    const backdropAnim = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], MODAL_CLOSE_TIMING);
    runningAnimsRef.current = [panelAnim, backdropAnim];

    panelAnim.finished
      .catch(() => {})
      .finally(() => {
        if (closingRef.current) {
          cancelRunningAnims();
          closingRef.current = false;
          setRendered(false);
        }
      });
  }, [open, rendered, cancelRunningAnims]);

  // Play crisp macOS-style pop animation before first paint (zero open delay)
  useLayoutEffect(() => {
    if (!open || !rendered) return;
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (!panel || !backdrop || typeof panel.animate !== 'function') return;

    cancelRunningAnims();
    const panelAnim = panel.animate([MODAL_SMALL, MODAL_NORMAL], MODAL_OPEN_TIMING);
    const backdropAnim = backdrop.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 110,
      easing: 'ease-out',
      fill: 'both',
    });
    runningAnimsRef.current = [panelAnim, backdropAnim];
  }, [open, rendered, cancelRunningAnims]);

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

  useEffect(() => {
    return () => cancelRunningAnims();
  }, [cancelRunningAnims]);

  if (!rendered) return null;

  const meta = modalVariantMeta[variant];
  const Icon = meta.Icon;
  const hasSplitSubtitle = Boolean(subtitleLeft || subtitleRight);
  const isDrawer = mode === 'drawer';

  return (
    <div
      ref={backdropRef}
      className={`fixed inset-0 z-50 flex justify-center bg-slate-950/55 ${
        isDrawer ? 'items-end sm:items-center p-0 sm:p-4' : 'items-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        style={{ transformOrigin: 'center center' }}
        className={`w-full bg-[var(--color-surface)] border shadow-2xl flex flex-col max-h-[90vh] ${meta.border} ${
          isDrawer
            ? 'sm:max-w-lg rounded-t-2xl sm:rounded-[var(--radius-lg)] p-5 sm:p-6 border-b-0 sm:border-b'
            : 'max-w-lg rounded-[var(--radius-lg)] p-6'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {isDrawer && (
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-[var(--color-border-strong)]/30 mx-auto mb-3 shrink-0"
          />
        )}

        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--color-border)] shrink-0">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            {Icon && (
              <div
                className={`w-11 h-11 rounded-[var(--radius-md)] border flex items-center justify-center shrink-0 ${meta.iconBgClass}`}
              >
                <Icon className={`w-6 h-6 shrink-0 ${meta.iconClass}`} aria-hidden="true" />
              </div>
            )}
            <div className="flex flex-col min-w-0 flex-1 gap-1 text-left">
              <h3
                id="modal-title"
                className="text-base font-semibold text-[var(--color-text)] leading-snug truncate"
              >
                {title}
              </h3>
              {hasSplitSubtitle ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
                  {subtitleLeft && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--color-surface-muted)] border border-[var(--color-border)] font-mono text-[11px] font-medium text-[var(--color-text)]">
                      {subtitleLeft}
                    </span>
                  )}
                  {subtitleRight && <span className="shrink-0">{subtitleRight}</span>}
                </div>
              ) : (
                description && (
                  <div className="text-xs text-[var(--color-text-muted)] leading-snug">
                    {description}
                  </div>
                )
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="oa-press p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div
          className={`py-4 text-sm text-[var(--color-text)] flex-1 min-h-0 ${
            bodyScrollable ? 'overflow-y-auto' : 'overflow-hidden flex flex-col'
          }`}
        >
          {children}
        </div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-[var(--color-border)] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
