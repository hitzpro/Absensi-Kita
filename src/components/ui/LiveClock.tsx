import { useEffect, useState } from 'react';
import { useTheme } from '../../theme/ThemeContext';

export interface LiveClockProps {
  compact?: boolean;
  variant?: 'default' | 'compact' | 'header';
}

export function LiveClock({ compact = false, variant }: LiveClockProps) {
  const { draftTheme } = useTheme();
  const [now, setNow] = useState(() => new Date());

  const resolvedVariant = variant ?? (compact ? 'compact' : 'default');

  useEffect(() => {
    if (!draftTheme.showClock && resolvedVariant !== 'header') return;
    const intervalMs = draftTheme.showClockSeconds ? 1000 : 15000;
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [draftTheme.showClock, draftTheme.showClockSeconds, resolvedVariant]);

  if (!draftTheme.showClock && resolvedVariant !== 'header') return null;

  const timeString = now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: draftTheme.showClockSeconds ? '2-digit' : undefined,
    hour12: draftTheme.clockFormat === '12h',
  });

  const dateString = now.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: resolvedVariant === 'compact' ? 'short' : 'long',
    year: 'numeric',
  });

  if (resolvedVariant === 'header') {
    return (
      <div className="text-left min-w-0">
        <p className="text-2xl sm:text-[28px] font-bold font-mono tabular-nums tracking-tight leading-none text-[var(--color-text)]">
          {timeString}
        </p>
        <p className="mt-1 text-xs text-[var(--color-text-muted)] truncate">
          {dateString}
        </p>
      </div>
    );
  }

  if (resolvedVariant === 'compact') {
    return (
      <div className="text-right whitespace-nowrap shrink-0">
        <span className="text-xs font-mono tabular-nums font-semibold text-[var(--color-text)]">
          {timeString}
        </span>
        <span className="hidden sm:inline text-xs text-[var(--color-text-subtle)] ml-2">
          · {dateString}
        </span>
      </div>
    );
  }

  return (
    <div className="text-center">
      <p className="text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight text-[var(--color-text)]">
        {timeString}
      </p>
      <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">{dateString}</p>
    </div>
  );
}
