import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  rightSlot?: ReactNode;
  labelClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, rightSlot, labelClassName, id, className = '', ...rest },
  ref
) {
  const inputId = id || `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className={labelClassName || 'block text-sm font-medium text-[var(--color-text)]'}
      >
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          className={`w-full h-10 px-3 ${rightSlot ? 'pr-10' : ''} text-sm bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] rounded-[var(--radius-md)] transition-colors duration-150 placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)] ${
            error
              ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger)]'
              : 'border-[var(--color-border-strong)] hover:border-[var(--color-text-subtle)]'
          } ${className}`}
          {...rest}
        />
        {rightSlot && (
          <div className="absolute inset-y-0 right-0 flex items-center pr-2">
            {rightSlot}
          </div>
        )}
      </div>
      {error && (
        <p className="text-xs font-medium text-[var(--color-danger)]" role="alert">
          {error}
        </p>
      )}
      {!error && hint && (
        <p className="text-xs text-[var(--color-text-subtle)]">{hint}</p>
      )}
    </div>
  );
});
