import { useCallback, useEffect, useState } from 'react';
import { Bell, Clock } from 'lucide-react';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { useToast } from './ui/Toast';
import { apiRequest, ApiError } from '../services/api';
import {
  isWebPushSupported,
  subscribeUserToWebPush,
  syncExistingWebPushSubscription,
} from '../utils/webPush';

interface AtLateUserStatus {
  applicable: boolean;
  date: string;
  status: 'none' | 'pending' | 'confirmed' | 'expired' | 'revoked';
  triggeredAt: string | null;
  triggeredTimeLabel: string | null;
  expiresAt: string | null;
  expiresTimeLabel: string | null;
  remainingSeconds: number;
  graceMinutes: number;
  shiftNumbers: number[];
  confirmedTimeLabel: string | null;
  atHolderName: string;
  label: string | null;
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function AtLateConfirmModal({
  onConfirmed,
}: {
  onConfirmed?: () => void;
}) {
  const { pushToast } = useToast();
  const [status, setStatus] = useState<AtLateUserStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tick, setTick] = useState(0);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    isWebPushSupported() ? Notification.permission : 'unsupported'
  );

  const loadStatus = useCallback(async () => {
    try {
      const res = await apiRequest<AtLateUserStatus>('/user/at-late-status', {
        authScope: 'user',
      });
      setStatus(res.data);
      const fromNotif = new URLSearchParams(window.location.search).get('atLateConfirm') === '1';
      if (res.data.applicable && (res.data.status === 'pending' || fromNotif)) {
        setOpen(true);
      }
    } catch {
      // ignore if endpoint unreachable
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    void syncExistingWebPushSubscription();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadStatus();
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.applicable || status.status !== 'pending') return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [status?.applicable, status?.status]);

  const remaining = status?.expiresAt
    ? Math.max(0, Math.floor((new Date(status.expiresAt).getTime() - Date.now()) / 1000))
    : 0;
  void tick;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const res = await apiRequest<AtLateUserStatus>('/user/at-late-confirm', {
        method: 'POST',
        authScope: 'user',
      });
      setStatus(res.data);
      setOpen(false);
      pushToast({
        type: 'success',
        title: 'Kehadiran dikonfirmasi',
        message: 'Kamu mendapat label Toleransi AT Terlambat (nilai aman).',
      });
      onConfirmed?.();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Konfirmasi gagal',
        message: err instanceof ApiError ? err.message : undefined,
      });
      void loadStatus();
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableWebPush = async () => {
    const res = await subscribeUserToWebPush();
    setNotifPerm(isWebPushSupported() ? Notification.permission : 'unsupported');
    if (res.ok) {
      pushToast({
        type: 'success',
        title: 'Notifikasi aktif',
        message: 'Kamu akan menerima pemberitahuan jika AT datang terlambat saat jadwalmu.',
      });
    } else if (res.reason === 'denied') {
      pushToast({
        type: 'error',
        title: 'Izin notifikasi ditolak',
        message: 'Aktifkan notifikasi lewat pengaturan browser/HP untuk menerima push notif.',
      });
    }
  };

  return (
    <>
      {/* Subtle opt-in notification bar for PWA/iOS users when permission not yet granted */}
      {notifPerm === 'default' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-4 py-2.5 text-left">
          <div className="flex items-center gap-2 text-xs text-[var(--color-text)]">
            <Bell className="w-4 h-4 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
            <span>Aktifkan notifikasi agar langsung dapat info jika Asisten Tetap terlambat.</span>
          </div>
          <Button size="sm" variant="outline" onClick={() => void handleEnableWebPush()}>
            Aktifkan
          </Button>
        </div>
      )}

      {/* Active badge once confirmed */}
      {status?.applicable && status.status === 'confirmed' && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-4 py-2.5 text-xs text-[var(--color-success)]">
          <span>
            Kehadiranmu hari ini sudah aman ({status.confirmedTimeLabel || 'terkonfirmasi'}).
          </span>
          <Badge variant="success" label="Toleransi AT Terlambat" />
        </div>
      )}

      {/* Confirmation Popup Modal */}
      <Modal
        open={Boolean(open && status?.applicable)}
        onClose={() => {
          if (!submitting) setOpen(false);
        }}
        title="Konfirmasi Kehadiran (AT Terlambat)"
        description="Asisten Tetap (AT) tercatat terlambat hari ini. Konfirmasi sebelum batas waktu habis agar kehadiranmu tidak terkena label terlambat."
      >
        {status && (
          <div className="space-y-4 text-left">
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3.5 py-2.5 text-xs">
              <span className="text-[var(--color-text-muted)]">
                Shift {status.shiftNumbers.join(', ')} · Batas pukul{' '}
                <strong className="text-[var(--color-text)] font-mono">
                  {status.expiresTimeLabel || '—'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--color-warning)]">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {status.status === 'pending' && remaining > 0
                  ? formatCountdown(remaining)
                  : status.status === 'confirmed'
                    ? 'Aman'
                    : 'Habis'}
              </span>
            </div>

            {status.status === 'confirmed' ? (
              <div className="flex items-center justify-between rounded-[var(--radius-sm)] border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-3 text-xs text-[var(--color-success)]">
                <span>Kamu sudah dikonfirmasi hadir tepat waktu.</span>
                <Badge variant="success" label="Toleransi AT Terlambat" />
              </div>
            ) : status.status === 'expired' || (status.status === 'pending' && remaining <= 0) ? (
              <p className="text-xs text-[var(--color-danger)] bg-[var(--color-danger-bg)] border border-[var(--color-danger-border)] rounded-[var(--radius-sm)] p-3">
                Batas waktu konfirmasi sudah habis. Jika kamu baru absen sekarang, sistem akan mencatat status sesuai jam kedatangan sebenarnya.
              </p>
            ) : status.status === 'revoked' ? (
              <p className="text-xs text-[var(--color-danger)] bg-[var(--color-danger-bg)] border border-[var(--color-danger-border)] rounded-[var(--radius-sm)] p-3">
                Dispensasi kehadiranmu dibatalkan oleh Admin.
              </p>
            ) : (
              <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                Tekan tombol konfirmasi di bawah <strong>hanya jika kamu sudah berada di lab</strong>. Admin dapat mencabut dispensasi apabila asisten belum berada di lokasi.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
              <Button variant="outline" size="sm" disabled={submitting} onClick={() => setOpen(false)}>
                Tutup
              </Button>
              {status.status === 'pending' && remaining > 0 && (
                <Button size="sm" loading={submitting} onClick={() => void handleConfirm()}>
                  Konfirmasi Hadir
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
