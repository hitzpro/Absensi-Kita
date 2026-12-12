import { AlertTriangle, Check, Minus, X } from 'lucide-react';
import { useTheme } from '../../theme/ThemeContext';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral';

export interface BadgeProps {
  variant?: BadgeVariant;
  label: string;
}

const badgeStyles: Record<
  BadgeVariant,
  { box: string; text: string; Icon: typeof Check }
> = {
  success: {
    box: 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]',
    text: 'text-[var(--color-success)]',
    Icon: Check,
  },
  warning: {
    box: 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning)]',
    text: 'text-[var(--color-warning)]',
    Icon: AlertTriangle,
  },
  danger: {
    box: 'bg-[var(--color-danger-bg)] border-[var(--color-danger-border)] text-[var(--color-danger)]',
    text: 'text-[var(--color-danger)]',
    Icon: X,
  },
  neutral: {
    box: 'bg-[var(--color-surface-muted)] border-[var(--color-border)] text-[var(--color-text-muted)]',
    text: 'text-[var(--color-text-muted)]',
    Icon: Minus,
  },
};

export function Badge({ variant = 'neutral', label }: BadgeProps) {
  const { draftTheme } = useTheme();
  const style = badgeStyles[variant];
  const Icon = style.Icon;

  if (!draftTheme.showStatusBadges) {
    return (
      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${style.text}`}>
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium border rounded-[var(--radius-sm)] whitespace-nowrap ${style.box}`}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
