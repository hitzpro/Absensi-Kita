import { useEffect, useRef, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { Button } from './Button';
import { StoryIllustration } from './StoryIllustration';

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`oa-skeleton rounded-[var(--radius-sm)] ${className}`} />;
}

/**
 * Ensures any skeleton stays visible for at least 1 full shimmer cycle (default 1200ms)
 * so slow or flaky connections never flash skeletons abruptly.
 */
export function useMinShimmer(loading: boolean, minMs = 1200): boolean {
  const [visible, setVisible] = useState(loading);
  const startedAtRef = useRef<number | null>(loading ? Date.now() : null);

  useEffect(() => {
    if (loading) {
      if (startedAtRef.current === null) {
        startedAtRef.current = Date.now();
      }
      setVisible(true);
      return;
    }

    if (startedAtRef.current === null) {
      setVisible(false);
      return;
    }

    const elapsed = Date.now() - startedAtRef.current;
    const remaining = Math.max(0, minMs - elapsed);
    const id = window.setTimeout(() => {
      startedAtRef.current = null;
      setVisible(false);
    }, remaining);
    return () => window.clearTimeout(id);
  }, [loading, minMs]);

  return loading || visible;
}

/**
 * Tracks when loading or offline state persists for > 5 seconds so pages can
 * display skeleton loading first, then swap to the NoInternetState illustration.
 */
export function useOfflineTimeout(isOnline: boolean, timeoutMs = 5000): boolean {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (isOnline) {
      setTimedOut(false);
      return;
    }
    const id = window.setTimeout(() => {
      setTimedOut(true);
    }, timeoutMs);
    return () => window.clearTimeout(id);
  }, [isOnline, timeoutMs]);

  return !isOnline && timedOut;
}

export function NoInternetState({
  onReload,
  onEnterOfflineMode,
  title = 'Tidak Ada Koneksi Internet',
  message = 'Tidak ada koneksi internet dan belum ada data cache untuk bagian ini. Periksa jaringan Anda lalu coba muat ulang.',
}: {
  onReload?: () => void;
  onEnterOfflineMode?: () => void;
  title?: string;
  message?: string;
}) {
  return (
    <div className="oa-smart-pop rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] py-12 px-6 flex flex-col items-center justify-center text-center gap-4">
      <StoryIllustration variant="offline" className="w-52" />
      <div className="space-y-1.5 max-w-md">
        <h2 className="text-lg font-bold text-[var(--color-text)]">{title}</h2>
        <p className="text-xs sm:text-sm text-[var(--color-text-muted)] leading-relaxed">
          {message}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {onEnterOfflineMode && (
          <Button size="sm" variant="outline" onClick={onEnterOfflineMode}>
            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Mode Offline
          </Button>
        )}
        <Button
          size="sm"
          onClick={() => {
            if (onReload) {
              onReload();
            } else {
              window.location.reload();
            }
          }}
        >
          <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Coba Lagi
        </Button>
      </div>
    </div>
  );
}

export function TableSkeleton({
  rows = 5,
  cols = 4,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div
      aria-label="Memuat data tabel"
      className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)]"
    >
      <div className="bg-[var(--color-surface)] border-b border-[var(--color-border)] px-4 py-3 grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }).map((_, idx) => (
          <SkeletonBlock key={idx} className="h-3.5 w-20" />
        ))}
      </div>
      <div className="divide-y divide-[var(--color-border)]">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div
            key={rIdx}
            className="px-4 py-3.5 grid gap-4 items-center"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: cols }).map((__, cIdx) => (
              <SkeletonBlock
                key={cIdx}
                className={`h-4 ${
                  cIdx === 0 ? 'w-3/4' : cIdx === cols - 1 ? 'w-1/2 ml-auto' : 'w-2/3'
                }`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat ringkasan dashboard" className="space-y-6">
      {/* Archive folder KPI cards skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-0">
            <SkeletonBlock className="h-4 w-24 rounded-t-[10px] rounded-b-none" />
            <div className="rounded-[14px] rounded-tl-none border border-[var(--color-border)] bg-[var(--color-bg)] p-5 space-y-3">
              <SkeletonBlock className="h-3.5 w-20" />
              <SkeletonBlock className="h-9 w-16" />
            </div>
          </div>
        ))}
      </div>

      {/* Attendance Card Skeleton */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SkeletonBlock className="h-5 w-44" />
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-9 w-48" />
            <SkeletonBlock className="h-9 w-36" />
          </div>
        </div>
        <TableSkeleton rows={5} cols={3} />
      </div>
    </div>
  );
}

export function AssignSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat data assign aslab" className="space-y-5">
      {/* Unified Date Header + Shift List Card Skeleton */}
      <div className="rounded-[var(--radius-lg)] bg-[var(--color-bg)] border border-[var(--color-border)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--color-border)] flex items-center justify-between gap-3">
          <SkeletonBlock className="h-5 w-48" />
          <SkeletonBlock className="h-8 w-24" />
        </div>
        <div className="p-3.5 sm:p-4 flex flex-wrap items-center gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBlock key={i} className="h-12 w-24 rounded-[var(--radius-md)]" />
          ))}
        </div>
      </div>

      {/* Active Assign Card Skeleton */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="h-5 w-40" />
            <SkeletonBlock className="h-8 w-64 rounded-[var(--radius-sm)]" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-6 w-24" />
            <SkeletonBlock className="h-9 w-24" />
          </div>
        </div>
        <TableSkeleton rows={5} cols={4} />
      </div>
    </div>
  );
}

export function SettingsSkeleton({ isSplitPane = false }: { isSplitPane?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Memuat pengaturan" className="space-y-5">
      {/* Tab navbar skeleton */}
      <div className="flex items-center gap-2 border-b border-[var(--color-border)] pb-2.5">
        <SkeletonBlock className="h-8 w-24 rounded-[var(--radius-sm)]" />
        <SkeletonBlock className="h-8 w-40 rounded-[var(--radius-sm)]" />
        <SkeletonBlock className="h-8 w-28 rounded-[var(--radius-sm)]" />
      </div>

      {/* Active tab panel card skeleton */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-5 sm:p-6 space-y-5">
        <div className="space-y-2 pb-4 border-b border-[var(--color-border)]">
          <SkeletonBlock className="h-5 w-36" />
          <SkeletonBlock className="h-4 w-2/3" />
        </div>
        {isSplitPane ? (
          <div className="space-y-4">
            <SkeletonBlock className="h-10 w-full" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SkeletonBlock className="h-10 w-full" />
              <SkeletonBlock className="h-10 w-full" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SkeletonBlock className="h-10 w-full" />
            <SkeletonBlock className="h-10 w-full" />
            <SkeletonBlock className="h-10 w-full" />
          </div>
        )}
      </div>
    </div>
  );
}
