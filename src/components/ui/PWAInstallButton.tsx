import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export function PWAInstallButton({
  compact = false,
  iconOnlyTutorial = false,
}: {
  compact?: boolean;
  iconOnlyTutorial?: boolean;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled && !iconOnlyTutorial) {
    return null;
  }

  if (iconOnlyTutorial) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          title="Install Aplikasi"
          aria-label="Cara Install Aplikasi"
          className="w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
        </button>

        <Modal
          open={showGuide}
          variant="info"
          onClose={() => setShowGuide(false)}
          title="Tutorial Install Aplikasi"
          description="Pasang aplikasi di layar utama untuk akses lebih cepat dan dukungan shortcut Scan QR."
          footer={
            <div className="flex items-center gap-2">
              {isInstallable && !isInstalled && (
                <Button
                  size="sm"
                  onClick={() => {
                    void install().then(() => setShowGuide(false));
                  }}
                >
                  <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Install Sekarang
                </Button>
              )}
              <Button variant={isInstallable && !isInstalled ? 'outline' : 'primary'} size="sm" onClick={() => setShowGuide(false)}>
                Tutup
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-left">
            {isInstalled && (
              <p className="text-xs font-medium text-[var(--color-success)]">
                Aplikasi sudah terpasang di perangkat ini.
              </p>
            )}
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[var(--color-text)]">
                Android / Chrome / Edge
              </p>
              <ol className="space-y-1.5 text-xs text-[var(--color-text-muted)] list-decimal pl-4">
                <li>
                  Buka halaman <code className="font-mono text-[var(--color-text)]">/portal</code> di browser.
                </li>
                <li>
                  Ketuk menu browser (⋮) lalu pilih <strong>Install aplikasi</strong> atau{' '}
                  <strong>Tambahkan ke layar utama</strong>.
                </li>
                <li>
                  Setelah terpasang, tahan ikon aplikasi untuk langsung membuka pintasan{' '}
                  <strong>Pindai QR Absensi</strong>.
                </li>
              </ol>
            </div>
            <div className="space-y-1.5 pt-2 border-t border-[var(--color-border)]">
              <p className="text-xs font-semibold text-[var(--color-text)]">
                iPhone / iPad (Safari)
              </p>
              <ol className="space-y-1.5 text-xs text-[var(--color-text-muted)] list-decimal pl-4">
                <li>
                  Buka halaman <code className="font-mono text-[var(--color-text)]">/portal</code> di Safari.
                </li>
                <li>
                  Ketuk ikon <strong>Bagikan (Share)</strong> di bilah bawah Safari.
                </li>
                <li>
                  Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong> lalu ketuk{' '}
                  <strong>Tambah</strong>.
                </li>
              </ol>
            </div>
          </div>
        </Modal>
      </>
    );
  }

  if (isInstallable) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => void install()}
        title="Pasang Aplikasi Pengguna (PWA)"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {!compact && <span>Pasang Aplikasi</span>}
      </Button>
    );
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setShowGuide(true)}
        title="Cara Pasang Aplikasi Pengguna"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {!compact && <span>{isIOS ? 'Pasang di iOS' : 'Pasang Aplikasi'}</span>}
      </Button>

      <Modal
        open={showGuide}
        variant="info"
        onClose={() => setShowGuide(false)}
        title="Pasang Aplikasi Absensi Pengguna"
        description="Instalasi aplikasi khusus untuk akun Pengguna dan mendukung pintasan Pindai QR saat ikon ditekan lama."
        footer={
          <Button size="sm" onClick={() => setShowGuide(false)}>
            Tutup
          </Button>
        }
      >
        {isIOS ? (
          <ol className="space-y-2 text-xs text-[var(--color-text-muted)] list-decimal pl-4 text-left">
            <li>
              Buka halaman <code className="font-mono text-[var(--color-text)]">/portal</code> di Safari.
            </li>
            <li>
              Ketuk ikon <strong>Bagikan (Share)</strong> di bilah Safari.
            </li>
            <li>
              Pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
            </li>
          </ol>
        ) : (
          <ol className="space-y-2 text-xs text-[var(--color-text-muted)] list-decimal pl-4 text-left">
            <li>
              Pastikan Anda berada di alamat <code className="font-mono text-[var(--color-text)]">/portal</code>.
            </li>
            <li>
              Buka menu browser (⋮) lalu pilih <strong>Tambahkan ke layar utama</strong> atau{' '}
              <strong>Install aplikasi</strong>.
            </li>
            <li>
              Setelah terpasang, tahan ikon aplikasi untuk langsung membuka pintasan{' '}
              <strong>Pindai QR Absensi</strong>.
            </li>
          </ol>
        )}
      </Modal>
    </>
  );
}
