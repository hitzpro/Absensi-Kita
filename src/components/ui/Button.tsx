import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Check } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Optional custom text shown briefly during optimistic submit state. Defaults to "Berhasil". */
  loadingLabel?: string;
  children: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--color-accent)] text-[var(--color-accent-text)] border border-[var(--color-accent)] hover:bg-[var(--color-accent-hover)]',
  secondary:
    'bg-[var(--color-surface-muted)] text-[var(--color-text)] border border-[var(--color-border)] hover:bg-[var(--color-border)]',
  outline:
    'bg-[var(--color-bg)] text-[var(--color-text)] border border-[var(--color-border-strong)] hover:bg-[var(--color-surface)]',
  danger:
    'bg-[var(--color-danger)] text-white border border-[var(--color-danger)] hover:opacity-90',
  ghost:
    'bg-transparent text-[var(--color-text-muted)] border border-transparent hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs',
  md: 'h-10 px-4 text-sm',
  lg: 'h-11 px-5 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  loadingLabel = 'Berhasil',
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const optimisticClass = loading
    ? variant === 'danger'
      ? '!opacity-95'
      : '!bg-[var(--color-success)] !border-[var(--color-success)] !text-white !opacity-95'
    : '';

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`oa-press inline-flex flex-row items-center justify-center gap-2 font-medium rounded-[var(--radius-md)] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${optimisticClass} ${className}`}
      {...rest}
    >
      {loading ? (
        <span className="oa-check-pop inline-flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.75]" aria-hidden="true" />
          <span>{loadingLabel}</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
}
