import type { ReactNode } from 'react';
import { useTheme } from '../../theme/ThemeContext';
import type { CardLayoutPreset, CardSurfacePreset } from '../../theme/themeConfig';

export interface CardProps {
  title?: ReactNode;
  description?: string;
  action?: ReactNode;
  layoutPreset?: CardLayoutPreset;
  surfacePreset?: CardSurfacePreset;
  children: ReactNode;
  className?: string;
}

const surfaceClasses: Record<CardSurfacePreset, string> = {
  bordered:
    'bg-[var(--color-surface-elevated)] border border-[var(--color-border)] [border-width:var(--border-width)]',
  elevated:
    'bg-[var(--color-surface-elevated)] border border-[var(--color-border)] shadow-sm',
  flat:
    'bg-[var(--color-surface-muted)] border border-transparent',
  dashed:
    'bg-[var(--color-surface-elevated)] border border-dashed border-[var(--color-border-strong)] [border-width:var(--border-width)]',
};

export function Card({
  title,
  description,
  action,
  layoutPreset,
  surfacePreset,
  children,
  className = '',
}: CardProps) {
  const { draftTheme } = useTheme();
  const activeLayout = layoutPreset || draftTheme.cardLayout;
  const activeSurface = surfacePreset || draftTheme.cardSurface;

  const hasHeader = Boolean(title || description || action);

  if (activeLayout === 'split' && hasHeader) {
    return (
      <section
        className={`rounded-[var(--radius-lg)] p-6 transition-colors duration-150 ${surfaceClasses[activeSurface]} ${className}`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-2">
            {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
            {description && (
              <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">{description}</p>
            )}
            {action && <div className="pt-2">{action}</div>}
          </div>
          <div className="lg:col-span-8 min-w-0">{children}</div>
        </div>
      </section>
    );
  }

  if (activeLayout === 'gradient' && hasHeader) {
    return (
      <section
        className={`overflow-hidden rounded-[var(--radius-lg)] transition-colors duration-150 ${surfaceClasses[activeSurface]} ${className}`}
      >
        <div
          className="px-6 py-4 border-b border-[var(--color-border)] flex flex-wrap items-start justify-between gap-4"
          style={{
            background:
              'linear-gradient(135deg, var(--color-surface-muted) 0%, var(--color-surface-elevated) 100%)',
          }}
        >
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
            {description && (
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">{description}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
        <div className="p-6">{children}</div>
      </section>
    );
  }

  const isCentered = activeLayout === 'centered';

  return (
    <section
      className={`rounded-[var(--radius-lg)] p-6 transition-colors duration-150 ${surfaceClasses[activeSurface]} ${className}`}
    >
      {hasHeader && (
        <div
          className={`pb-4 mb-5 border-b border-[var(--color-border)] ${
            isCentered
              ? 'flex flex-col items-center text-center gap-3'
              : 'flex flex-wrap items-start justify-between gap-4'
          }`}
        >
          <div className={isCentered ? 'max-w-xl' : 'min-w-0'}>
            {title && <h2 className="text-base font-semibold tracking-tight">{title}</h2>}
            {description && (
              <p className="mt-1 text-sm text-[var(--color-text-muted)]">{description}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={isCentered ? 'text-center' : ''}>{children}</div>
    </section>
  );
}
