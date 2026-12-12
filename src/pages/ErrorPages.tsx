import { AlertOctagon, Ban, Clock, DatabaseZap, FileQuestion, Home, RefreshCw } from 'lucide-react';
import { Button } from '../components/ui/Button';

export type ErrorCodeType = 403 | 404 | 429 | 500 | 503;

interface ErrorSpec {
  code: ErrorCodeType;
  title: string;
  description: string;
  actionHint: string;
  Icon: typeof FileQuestion;
}

const ERROR_SPECS: Record<ErrorCodeType, ErrorSpec> = {
  403: {
    code: 403,
    title: 'Akses Ditolak',
    description:
      'Perangkat atau sesi Anda tidak memiliki izin untuk mengakses halaman maupun endpoint ini.',
    actionHint: 'Pastikan Anda sudah login sebagai admin atau memakai perangkat kiosk terdaftar.',
    Icon: Ban,
  },
  404: {
    code: 404,
    title: 'Halaman Tidak Ditemukan',
    description: 'Rute atau sumber daya yang Anda buka tidak tersedia pada aplikasi ini.',
    actionHint: 'Periksa kembali alamat URL atau kembali ke halaman utama.',
    Icon: FileQuestion,
  },
  429: {
    code: 429,
    title: 'Terlalu Banyak Permintaan',
    description:
      'Batas keamanan rate limit tercapai untuk melindungi sistem dari percobaan berulang.',
    actionHint: 'Tunggu beberapa detik sebelum mengirim permintaan kembali.',
    Icon: Clock,
  },
  500: {
    code: 500,
    title: 'Terjadi Kesalahan Sistem',
    description:
      'Antarmuka atau server mengalami kondisi tak terduga saat memproses permintaan Anda.',
    actionHint: 'Muat ulang halaman atau kembali ke layar utama.',
    Icon: AlertOctagon,
  },
  503: {
    code: 503,
    title: 'Layanan Basis Data Tidak Terjangkau',
    description:
      'Server API sedang tidak dapat terhubung ke database atau dalam proses pemulihan.',
    actionHint: 'Periksa koneksi database di .env atau coba sambungkan ulang beberapa saat lagi.',
    Icon: DatabaseZap,
  },
};

export interface ErrorPageProps {
  code: ErrorCodeType;
  detail?: string;
  onRetry?: () => void;
  onBackHome?: () => void;
}

export function ErrorPage({ code, detail, onRetry, onBackHome }: ErrorPageProps) {
  const spec = ERROR_SPECS[code];
  const Icon = spec.Icon;

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-lg bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-lg)] p-8">
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
          <Icon className="w-5 h-5 text-[var(--color-danger)]" aria-hidden="true" />
          <span>HTTP {spec.code}</span>
          <span aria-hidden="true">·</span>
          <span>Penanganan Error</span>
        </div>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-[var(--color-text)]">
          {spec.title}
        </h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)] leading-relaxed">
          {spec.description}
        </p>

        <div className="mt-5 p-3.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-md)] text-xs text-[var(--color-text-muted)]">
          {detail || spec.actionHint}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {onBackHome && (
            <Button variant="primary" onClick={onBackHome}>
              <Home className="w-4 h-4" aria-hidden="true" />
              Kembali ke Beranda
            </Button>
          )}
          {onRetry && (
            <Button variant="outline" onClick={onRetry}>
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Coba Lagi
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
