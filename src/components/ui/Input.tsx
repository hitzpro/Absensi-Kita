import { forwardRef, type InputHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, id, className = '', ...rest },
  ref
) {
  const inputId = id || `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-[var(--color-text)]"
      >
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error)}
        className={`w-full h-10 px-3 text-sm bg-[var(--color-bg)] text-[var(--color-text)] border rounded-[var(--radius-md)] transition-colors duration-150 placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)] ${
          error
            ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger)]'
            : 'border-[var(--color-border)] hover:border-[var(--color-text-subtle)]'
        } ${className}`}
        {...rest}
      />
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
