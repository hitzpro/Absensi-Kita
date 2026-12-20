import { useEffect, useState } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { useToast } from './ui/Toast';
import { apiRequest, ApiError } from '../services/api';

export interface AtLateConfirmationItem {
  memberId: number;
  memberName: string;
  username: string;
  status: 'pending' | 'confirmed' | 'expired' | 'revoked';
  shiftNumbers: number[];
  confirmedAt: string | null;
  confirmedTimeLabel: string | null;
}

export interface AtLateTodayOverview {
  hasEvent: boolean;
  date: string;
  triggeredAt: string | null;
  triggeredTimeLabel: string | null;
  expiresAt: string | null;
  expiresTimeLabel: string | null;
  graceMinutes: number;
  isExpired: boolean;
  remainingSeconds: number;
  atHolderName: string;
  affectedShifts: number[];
  items: AtLateConfirmationItem[];
  counts: {
    total: number;
    pending: number;
    confirmed: number;
    expired: number;
    revoked: number;
  };
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function AtLateOverviewPanel({ refreshTrigger = 0 }: { refreshTrigger?: number }) {
  const { pushToast } = useToast();
  const [overview, setOverview] = useState<AtLateTodayOverview | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    apiRequest<AtLateTodayOverview>('/admin/at-late/today')
      .then((res) => {
        if (active) setOverview(res.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshTrigger]);

  useEffect(() => {
    if (!overview?.hasEvent || overview.isExpired) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [overview?.hasEvent, overview?.isExpired]);

  if (!overview?.hasEvent) return null;

  const remaining = overview.expiresAt
    ? Math.max(0, Math.floor((new Date(overview.expiresAt).getTime() - Date.now()) / 1000))
    : 0;
  void tick;

  const handleRevoke = async (memberId: number, name: string) => {
    setRevokingId(memberId);
    try {
      const res = await apiRequest<AtLateTodayOverview>(`/admin/at-late/revoke/${memberId}`, {
        method: 'POST',
      });
      setOverview(res.data);
      pushToast({
        type: 'info',
        title: 'Dispensasi dibatalkan',
        message: `${name} dikembalikan menjadi status Terlambat.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal membatalkan dispensasi',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Card>
      <div className="space-y-4 text-left">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-text)]">
              Konfirmasi Toleransi AT Terlambat
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Shift terdampak:{' '}
              <span className="font-medium text-[var(--color-text)]">
                {overview.affectedShifts.length > 0
                  ? overview.affectedShifts.map((s) => `Shift ${s}`).join(', ')
                  : '-'}
              </span>{' '}
              · Batas konfirmasi hingga{' '}
              <span className="font-mono font-semibold text-[var(--color-text)]">
                {overview.expiresTimeLabel || '—'}
              </span>
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold px-3 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface-muted)]">
            <Clock className="w-3.5 h-3.5 text-[var(--color-warning)]" aria-hidden="true" />
            <span>{remaining > 0 ? `Sisa ${formatCountdown(remaining)}` : 'Waktu habis'}</span>
          </div>
        </div>

        {overview.items.length === 0 ? (
          <p className="text-xs text-[var(--color-text-muted)] py-2">
            Tidak ada asisten OFFLINE terjadwal yang belum absen pada shift terdampak (pastikan jadwal sudah di-import di menu Assign).
          </p>
        ) : (
          <div className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
            {overview.items.map((item) => (
              <div
                key={item.memberId}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--color-text)]">{item.memberName}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Shift {item.shiftNumbers.join(', ')}
                    {item.confirmedTimeLabel ? ` · Konfirmasi ${item.confirmedTimeLabel}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {item.status === 'confirmed' ? (
                    <Badge variant="success" label="Toleransi AT Terlambat" />
                  ) : item.status === 'pending' && remaining > 0 ? (
                    <Badge variant="warning" label="Menunggu Konfirmasi" />
                  ) : item.status === 'revoked' ? (
                    <Badge variant="danger" label="Dibatalkan" />
                  ) : (
                    <Badge variant="neutral" label="Kedaluwarsa" />
                  )}
                  {item.status === 'confirmed' && (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={revokingId === item.memberId}
                      onClick={() => void handleRevoke(item.memberId, item.memberName)}
                      title="Cabut dispensasi jika asisten belum hadir di lab"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Cabut
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
