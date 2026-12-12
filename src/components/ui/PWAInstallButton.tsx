import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => void install()}
        title="Install Aplikasi User (PWA)"
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {!compact && <span>Install App</span>}
      </Button>
    );
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setShowGuide(true)}
        title="Cara Install Aplikasi User"
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {!compact && <span>{isIOS ? 'Install iOS' : 'Install App'}</span>}
      </Button>

      <Modal
        open={showGuide}
        variant="info"
        onClose={() => setShowGuide(false)}
        title="Install Aplikasi Absensi User"
        description="Instalasi aplikasi khusus untuk akun User/Karyawan dan mendukung shortcut Scan QR saat ikon ditekan lama."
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
              Setelah terpasang, tahan ikon aplikasi untuk langsung membuka shortcut{' '}
              <strong>Scan QR Absensi</strong>.
            </li>
          </ol>
        )}
      </Modal>
    </>
  );
}
