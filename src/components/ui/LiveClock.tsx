import { useEffect, useState } from 'react';
import { useTheme } from '../../theme/ThemeContext';

export interface LiveClockProps {
  compact?: boolean;
}

export function LiveClock({ compact = false }: LiveClockProps) {
  const { draftTheme } = useTheme();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!draftTheme.showClock) return;
    const intervalMs = draftTheme.showClockSeconds ? 1000 : 15000;
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [draftTheme.showClock, draftTheme.showClockSeconds]);

  if (!draftTheme.showClock) return null;

  const timeString = now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: draftTheme.showClockSeconds ? '2-digit' : undefined,
    hour12: draftTheme.clockFormat === '12h',
  });

  const dateString = now.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: compact ? 'short' : 'long',
    year: 'numeric',
  });

  if (compact) {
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
