import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from './Button';
import { StoryIllustration } from './StoryIllustration';

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`oa-skeleton rounded-[var(--radius-sm)] ${className}`} />;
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
  message = 'Tidak dapat terhubung ke internet setelah 5 detik. Periksa koneksi Anda lalu coba muat ulang.',
}: {
  onReload?: () => void;
  message?: string;
}) {
  return (
    <div className="oa-smart-pop rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] py-12 px-6 flex flex-col items-center justify-center text-center gap-4">
      <StoryIllustration variant="error" className="w-48" />
      <div className="space-y-1.5 max-w-md">
        <h2 className="text-lg font-bold text-[var(--color-text)]">Tidak Ada Koneksi Internet</h2>
        <p className="text-xs sm:text-sm text-[var(--color-text-muted)] leading-relaxed">
          {message}
        </p>
      </div>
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
        Muat Ulang
      </Button>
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
    <div
      aria-busy="true"
      aria-label="Memuat pengaturan"
      className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden"
    >
      <div className={isSplitPane ? 'p-5 space-y-8' : 'flex flex-col md:flex-row'}>
        {!isSplitPane && (
          <div className="md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-[var(--color-border)] p-4 sm:p-6 space-y-2">
            <SkeletonBlock className="h-9 w-full rounded-[var(--radius-md)]" />
            <SkeletonBlock className="h-9 w-4/5 rounded-[var(--radius-md)]" />
            <SkeletonBlock className="h-9 w-3/4 rounded-[var(--radius-md)]" />
          </div>
        )}
        <div className={`flex-1 space-y-10 ${isSplitPane ? '' : 'p-5 sm:p-8'}`}>
          <div className="flex items-center justify-between gap-4 pb-8 border-b border-[var(--color-border)]">
            <div className="space-y-2 flex-1">
              <SkeletonBlock className="h-5 w-24" />
              <SkeletonBlock className="h-4 w-3/4" />
            </div>
            <SkeletonBlock className="h-6 w-11 rounded-full shrink-0" />
          </div>
          <div className="space-y-4 pb-8 border-b border-[var(--color-border)]">
            <SkeletonBlock className="h-5 w-44" />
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
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <SkeletonBlock className="h-5 w-32" />
              <SkeletonBlock className="h-9 w-28" />
            </div>
            <TableSkeleton rows={6} cols={5} />
          </div>
        </div>
      </div>
    </div>
  );
}
