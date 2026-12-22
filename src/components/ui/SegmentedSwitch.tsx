import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label: ReactNode;
}

export interface SegmentedSwitchProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: 'xs' | 'sm';
  variant?: 'pill' | 'underline';
  className?: string;
}

/**
 * Smart-animate switch tab / filter bar with a sliding active indicator.
 */
export function SegmentedSwitch<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  variant = 'pill',
  className = '',
}: SegmentedSwitchProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeBtn = btnRefs.current[value];
    if (!container || !activeBtn) return;
    const cRect = container.getBoundingClientRect();
    const bRect = activeBtn.getBoundingClientRect();
    setIndicator({
      left: bRect.left - cRect.left,
      width: bRect.width,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
  }, [measure, options.length]);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [measure]);

  if (variant === 'underline') {
    return (
      <div
        ref={containerRef}
        role="tablist"
        aria-label={ariaLabel}
        className={`relative flex items-center gap-5 border-b border-[var(--color-border)] ${className}`}
      >
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              ref={(el) => {
                btnRefs.current[opt.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.id)}
              className={`oa-press pb-2.5 text-xs whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'text-[var(--color-text)] font-semibold'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
        {indicator.ready && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-px h-0.5 rounded-full bg-[var(--color-accent)]"
            style={{
              width: `${indicator.width}px`,
              transform: `translateX(${indicator.left}px)`,
              transition: 'transform 200ms cubic-bezier(0.2, 0.9, 0.25, 1), width 200ms cubic-bezier(0.2, 0.9, 0.25, 1)',
            }}
          />
        )}
      </div>
    );
  }

  const paddingClass = size === 'xs' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex items-center gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] border border-[var(--color-border)] ${className}`}
    >
      {indicator.ready && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-[var(--radius-sm)] bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xs"
          style={{
            width: `${indicator.width}px`,
            transform: `translateX(${indicator.left}px)`,
            transition: 'transform 200ms cubic-bezier(0.2, 0.9, 0.25, 1), width 200ms cubic-bezier(0.2, 0.9, 0.25, 1)',
          }}
        />
      )}
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[opt.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`oa-press relative z-10 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] whitespace-nowrap cursor-pointer transition-colors ${paddingClass} ${
              active
                ? 'text-[var(--color-text)] font-semibold'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
