import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';

export type AlertVariant = 'success' | 'error' | 'warning' | 'info';

export interface AlertBannerProps {
  variant: AlertVariant;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

const alertVariants: Record<
  AlertVariant,
  { wrapper: string; iconClass: string; Icon: typeof Info }
> = {
  success: {
    wrapper: 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-text)]',
    iconClass: 'text-[var(--color-success)]',
    Icon: CheckCircle2,
  },
  error: {
    wrapper: 'bg-[var(--color-danger-bg)] border-[var(--color-danger-border)] text-[var(--color-text)]',
    iconClass: 'text-[var(--color-danger)]',
    Icon: XCircle,
  },
  warning: {
    wrapper: 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-text)]',
    iconClass: 'text-[var(--color-warning)]',
    Icon: AlertTriangle,
  },
  info: {
    wrapper: 'bg-[var(--color-info-bg)] border-[var(--color-info-border)] text-[var(--color-text)]',
    iconClass: 'text-[var(--color-info)]',
    Icon: Info,
  },
};

export function AlertBanner({ variant, title, children, action }: AlertBannerProps) {
  const { wrapper, iconClass, Icon } = alertVariants[variant];
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-start justify-between gap-4 p-4 border rounded-[var(--radius-md)] ${wrapper}`}
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconClass}`} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          {children && (
            <div className="mt-1 text-sm text-[var(--color-text-muted)]">{children}</div>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
