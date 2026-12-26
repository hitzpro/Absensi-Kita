import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  GripVertical,
  Menu,
  Play,
  QrCode,
  Upload,
  X,
} from 'lucide-react';
import { StoryIllustration } from './ui/StoryIllustration';

export const ADMIN_TOUR_STORAGE_KEY = 'oa_admin_tour_completed_v1';
export type AdminTourPage = 'dashboard' | 'kiosk' | 'assign' | 'settings';

export interface AdminTourOverlayProps {
  open: boolean;
  /** When true (tutorial has already been shown before), skip the intro splash and slide straight into the docs sidebar & content. */
  skipIntro?: boolean;
  activePage: string;
  onNavigate: (page: AdminTourPage) => void;
  onFinish: () => void;
  onSkip: () => void;
}

type DocSectionId =
  | 'video'
  | 'dashboard'
  | 'kiosk'
  | 'daftar'
  | 'assign-manual'
  | 'assign-auto'
  | 'assign-move'
  | 'assign-role'
  | 'settings-general'
  | 'settings-rules'
  | 'settings-backup'
  | 'settings-danger';

type ParentGroupId = 'assign' | 'settings';

const TUTORIAL_VIDEO_SRC = '/assets/aistudio/tutorial_open_attendance_4faf657b.mp4';

const ASSIGN_CHILDREN: ReadonlyArray<{ id: DocSectionId; label: string }> = [
  { id: 'assign-manual', label: '1. Cara tambah jadwal manual' },
  { id: 'assign-auto', label: '2. Cara tambah jadwal otomatis' },
  { id: 'assign-move', label: '3. Cara mindahin shift & asisten' },
  { id: 'assign-role', label: '4. Cara assign role asisten' },
];

const SETTINGS_CHILDREN: ReadonlyArray<{ id: DocSectionId; label: string }> = [
  { id: 'settings-general', label: '1. General' },
  { id: 'settings-rules', label: '2. Atur keterlambatan' },
  { id: 'settings-backup', label: '3. Backup data' },
  { id: 'settings-danger', label: '4. Area berbahaya' },
];

/** Aesthetic curved dashed arrow SVG used to annotate visual mockups gently */
function CurvedArrow({
  d,
  markerId,
  className = '',
}: {
  d: string;
  markerId: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 60"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none shrink-0 ${className}`}
    >
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path
            d="M 1 1 L 9 5 L 1 9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray="5 5"
        strokeLinecap="round"
        markerEnd={`url(#${markerId})`}
      />
    </svg>
  );
}

/** 1. Video Tab — auto-plays ONLY when active, remembers exact timestamp across tab switches */
function VideoDocView({
  videoRef,
  savedTimeRef,
  autoplayBlocked,
  onClearBlocked,
  onSaveTime,
}: {
  videoRef: { current: HTMLVideoElement | null };
  savedTimeRef: { current: number };
  autoplayBlocked: boolean;
  onClearBlocked: () => void;
  onSaveTime: (t: number) => void;
}) {
  return (
    <div className="space-y-5 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
          Video Panduan
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          Tonton Ringkasan Penggunaan
        </h2>
        <p className="text-sm text-[var(--color-text-muted)] max-w-2xl">
          Video otomatis berjalan saat Anda berada di tab ini, dan otomatis berhenti di menit terakhir jika
          Anda berpindah ke menu lain.
        </p>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-[var(--color-border)] bg-slate-950 shadow-lg">
        <video
          ref={(el) => {
            videoRef.current = el;
          }}
          src={TUTORIAL_VIDEO_SRC}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            if (savedTimeRef.current > 0 && Math.abs(e.currentTarget.currentTime - savedTimeRef.current) > 0.4) {
              e.currentTarget.currentTime = savedTimeRef.current;
            }
          }}
          onTimeUpdate={(e) => onSaveTime(e.currentTarget.currentTime)}
          onPlay={onClearBlocked}
          className="w-full aspect-video block bg-slate-950"
        />
        {autoplayBlocked && (
          <button
            type="button"
            onClick={() => {
              const v = videoRef.current;
              if (!v) return;
              v.play().then(onClearBlocked).catch(() => {});
            }}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/45 text-white cursor-pointer transition-opacity hover:bg-slate-950/35"
          >
            <span className="w-14 h-14 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-text)] flex items-center justify-center shadow-xl">
              <Play className="w-6 h-6 translate-x-0.5" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold">Klik untuk memutar video</span>
          </button>
        )}
      </div>
    </div>
  );
}

/** 2. Dashboard Tab — Minimalist annotated diagram with curved dashed arrows + Storyset character */
function DashboardDocView() {
  return (
    <div className="space-y-8 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
          Dashboard
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          Pusat Pantau Kehadiran Hari Ini
        </h2>
        <p className="text-sm text-[var(--color-text-muted)] max-w-xl">
          Sekilas gambaran fungsi area utama yang langsung Anda lihat setelah login.
        </p>
      </div>

      {/* Annotated visual layout with curved dashed arrows */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-5 sm:p-8 space-y-6">
        {/* Top annotation + folder cards */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_210px] gap-6 items-center">
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2 sm:gap-4">
              <div className="inline-flex items-center gap-2 rounded-xl border border-dashed border-[var(--color-accent)] bg-[var(--color-bg)] px-3.5 py-2 text-xs text-[var(--color-text)]">
                Kartu arsip untuk melihat siapa yang <strong>Hadir</strong>, <strong>Belum Hadir</strong>, &amp;{' '}
                <strong>Terlambat</strong>.
              </div>
              <CurvedArrow
                markerId="oa-dash-arrow-1"
                d="M10 14 Q 62 2 98 46"
                className="w-20 h-10 text-[var(--color-accent)] hidden sm:block"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {[
                { label: 'Hadir', value: '6', dot: 'bg-emerald-500' },
                { label: 'Belum Hadir', value: '3', dot: 'bg-slate-400' },
                { label: 'Terlambat', value: '1', dot: 'bg-amber-500' },
              ].map((card) => (
                <div key={card.label} className="pt-2.5">
                  <div className="mx-2.5 h-2.5 rounded-t-md border border-b-0 border-[#dfd7cd] bg-[#faf7f2] translate-y-1" />
                  <div className="rounded-xl border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] px-3 py-3 space-y-1 shadow-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-[var(--color-text-muted)] truncate">
                        {card.label}
                      </span>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${card.dot}`} />
                    </div>
                    <p className="text-2xl font-bold font-mono tabular-nums text-[var(--color-text)]">
                      {card.value}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-center text-center gap-2">
            <StoryIllustration variant="empty" className="w-36 sm:w-44" />
            <p className="text-[11px] text-[var(--color-text-muted)]">
              Semua ringkasan diperbarui otomatis saat asisten absen.
            </p>
          </div>
        </div>

        {/* Bottom annotation + table */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-3">
            <CurvedArrow
              markerId="oa-dash-arrow-2"
              d="M95 8 Q 45 12 20 50"
              className="w-16 h-10 text-[var(--color-accent)] hidden sm:block"
            />
            <div className="inline-flex items-center rounded-xl border border-dashed border-[var(--color-accent)] bg-[var(--color-bg)] px-3.5 py-2 text-xs text-[var(--color-text)]">
              Tabel riwayat masuk hari ini beserta pencarian nama &amp; filter status.
            </div>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--color-border)] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--color-text)]">Absensi Terbaru</span>
              <span className="text-[11px] text-[var(--color-text-subtle)]">Cari · Filter Status</span>
            </div>
            <div className="divide-y divide-[var(--color-border)] text-xs">
              {[
                { name: 'Marsel Pratama', time: '07:28', status: 'Tepat Waktu', tone: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12' },
                { name: 'Raka Wijaya', time: '07:42', status: 'Terlambat', tone: 'text-amber-600 dark:text-amber-400 bg-amber-500/12' },
              ].map((row) => (
                <div key={row.name} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--color-text)]">{row.name}</span>
                  <span className="font-mono text-[11px] text-[var(--color-text-muted)]">{row.time}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${row.tone}`}>
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 3. Layar Kiosk Tab — Flex side-by-side QR Code + curved dashed arrow + speaking Storyset character + 3 notes below */
function KioskDocView() {
  return (
    <div className="space-y-8 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
          Layar Kiosk
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          QR Code Absensi Asisten
        </h2>
      </div>

      {/* Side-by-side Flex Hero: QR Card — Curved Arrow — Speaking Character */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 sm:p-8 flex flex-col md:flex-row items-center justify-center gap-6 md:gap-5">
        {/* Left: Stylized QR Card */}
        <div className="shrink-0 rounded-2xl border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] p-5 flex flex-col items-center gap-3 shadow-sm">
          <div className="flex items-center justify-between w-full gap-4 text-[11px]">
            <span className="font-semibold text-[var(--color-text)]">QR Dinamis</span>
            <span className="px-2 py-0.5 rounded-full bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-mono font-semibold">
              20d
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-white border border-[var(--color-border)] text-slate-900">
            <QrCode className="w-32 h-32 sm:w-36 sm:h-36" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="text-[11px] font-mono text-[var(--color-text-subtle)]">Diperbarui otomatis</p>
        </div>

        {/* Center: Aesthetic curved dashed arrow pointing from character to QR */}
        <CurvedArrow
          markerId="oa-kiosk-arrow"
          d="M110 20 Q 60 2 10 42"
          className="w-24 h-12 text-[var(--color-accent)] hidden md:block -mt-12"
        />

        {/* Right: Storyset Character speaking */}
        <div className="flex flex-col items-center md:items-start gap-3 max-w-xs">
          <div className="relative rounded-2xl border border-dashed border-[var(--color-accent)] bg-[var(--color-bg)] px-4 py-3 text-sm text-[var(--color-text)] shadow-xs">
            <p className="leading-relaxed">
              &ldquo;Asisten cukup buka aplikasi di HP, lalu <strong>scan QR ini</strong> untuk melakukan
              absensi!&rdquo;
            </p>
          </div>
          <StoryIllustration variant="holiday" className="w-40 sm:w-44 md:self-center" />
        </div>
      </div>

      {/* Exact 3 explanation points below */}
      <div className="space-y-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 sm:p-6">
        <ul className="space-y-3 text-sm text-[var(--color-text-muted)] leading-relaxed">
          <li className="flex items-start gap-3">
            <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
            <span>
              Token QR hanya berlaku singkat — jika waktu hampir habis, sistem otomatis memperbarui QR baru.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
            <span>
              Jika jaringan asisten lambat saat mendekati batas waktu, pengajuan konfirmasi telat masuk ke tab
              Notifikasi Admin.
            </span>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
            <span>
              Mode Layar Kiosk juga bisa ditampilkan dalam Layar Penuh atau Split Pane di sisi kanan dashboard.
            </span>
          </li>
        </ul>
      </div>
    </div>
  );
}

/** 4. Daftar Asisten Tab — 2-slide Carousel (Manual + Drag & Drop / Otomatis Excel) */
function DaftarAsistenDocView() {
  const [slide, setSlide] = useState(0);

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
          Daftar Asisten
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          Dua Cara Menyusun Jadwal Jaga
        </h2>
        <p className="text-sm text-[var(--color-text-muted)]">
          Geser carousel di bawah untuk melihat cara manual dan otomatis lewat Excel.
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-5 sm:p-7 space-y-5">
        <div key={slide} className="oa-tab-panel space-y-5">
          {slide === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px] gap-6 items-center">
              <div className="space-y-4">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--color-accent)]/12 text-[var(--color-accent)] text-xs font-semibold">
                  Cara 1 · Manual
                </span>
                <h3 className="text-lg font-bold text-[var(--color-text)]">
                  Tambah Jadwal per Hari &amp; Pindah dengan Drag &amp; Drop
                </h3>
                <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
                  Klik tombol <strong>Tambah Jadwal (hari)</strong>, lalu form pengisian akan muncul. Isi nama
                  asisten pada shift yang tersedia, dan jadwal langsung tampil. Jika ingin memindahkan jadwal
                  shift, cukup <strong>drag and drop</strong> kartu asisten ke shift tujuan.
                </p>
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--color-accent)] bg-[var(--color-accent)]/8 font-medium text-[var(--color-text)]">
                    <GripVertical className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                    Marsel → Shift 2
                  </div>
                  <span className="px-3 py-1.5 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold">
                    + Tambah Jadwal Sabtu
                  </span>
                </div>
              </div>
              <div className="flex justify-center">
                <StoryIllustration variant="off-hours" className="w-40" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px] gap-6 items-center">
              <div className="space-y-4">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--color-accent)]/12 text-[var(--color-accent)] text-xs font-semibold">
                  Cara 2 · Otomatis Excel
                </span>
                <h3 className="text-lg font-bold text-[var(--color-text)]">
                  Import Jadwal Langsung dari File Excel
                </h3>
                <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
                  Syaratnya, Anda harus <strong>menghapus semua data jadwal dulu</strong> sampai kosong, baru
                  kolom import Excel akan terbuka. Pastikan isi file sudah sesuai dengan{' '}
                  <strong>template Excel</strong> yang disediakan agar jadwal masuk dengan tepat.
                </p>
                <div className="rounded-xl border border-dashed border-[var(--color-accent)] bg-[var(--color-bg)] p-4 flex items-center gap-3 text-xs text-[var(--color-text)]">
                  <Upload className="w-5 h-5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                  <span>
                    Kosongkan jadwal → Unduh template → Upload file <strong>.xlsx / .csv</strong>
                  </span>
                </div>
              </div>
              <div className="flex justify-center">
                <StoryIllustration variant="empty" className="w-40" />
              </div>
            </div>
          )}
        </div>

        {/* Carousel controls */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[var(--color-border)]">
          <button
            type="button"
            disabled={slide === 0}
            onClick={() => setSlide(0)}
            className="oa-press inline-flex items-center gap-1 h-9 px-3 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-text)] disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            Manual
          </button>

          <div className="flex items-center gap-2">
            {[0, 1].map((idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setSlide(idx)}
                className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                  slide === idx ? 'w-7 bg-[var(--color-accent)]' : 'w-2 bg-[var(--color-border-strong)]/40'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={slide === 1}
            onClick={() => setSlide(1)}
            className="oa-press inline-flex items-center gap-1 h-9 px-3 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Excel
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** 5. Assign Children Views */
function AssignDocView({ section }: { section: 'assign-manual' | 'assign-auto' | 'assign-move' | 'assign-role' }) {
  if (section === 'assign-manual') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            Assign · 1 / 4
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            Cara Tambah Jadwal Manual
          </h2>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_180px] gap-6 items-center">
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
              Pilih hari pada tab <strong>Daftar Asisten</strong>, lalu klik <strong>Tambah Jadwal</strong>.
              Form default langsung menyiapkan <strong>5 shift</strong> (khusus hari Jumat, Shift 3 otomatis
              ditiadakan). Cari nama asisten lewat dropdown pencarian cepat lalu simpan.
            </p>
            <div className="flex flex-wrap gap-2 text-xs">
              {['Shift 1', 'Shift 2', 'Shift 3 (Jumat Libur)', 'Shift 4', 'Shift 5'].map((label, idx) => (
                <span
                  key={label}
                  className={`px-3 py-1.5 rounded-lg border ${
                    idx === 2
                      ? 'border-dashed border-[var(--color-border-strong)]/40 text-[var(--color-text-subtle)] line-through'
                      : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] font-medium'
                  }`}
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
          <StoryIllustration variant="empty" className="w-36 mx-auto" />
        </div>
      </div>
    );
  }

  if (section === 'assign-auto') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            Assign · 2 / 4
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            Cara Tambah Jadwal Otomatis (Excel)
          </h2>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_180px] gap-6 items-center">
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
              Kosongkan seluruh jadwal terlebih dahulu dengan tombol <strong>Hapus Semua Jadwal</strong>.
              Setelah kosong, buka tab <strong>Import Excel</strong>, unduh template resmi, isi sesuai format
              pada <strong>Sheet 2 (blok OFFLINE)</strong>, lalu unggah file tersebut.
            </p>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] font-medium">
                1. Kosongkan jadwal
              </span>
              <span className="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] font-medium">
                2. Unduh template
              </span>
              <span className="px-3 py-1.5 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10 text-[var(--color-accent)] font-semibold">
                3. Upload file Excel
              </span>
            </div>
          </div>
          <StoryIllustration variant="off-hours" className="w-36 mx-auto" />
        </div>
      </div>
    );
  }

  if (section === 'assign-move') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            Assign · 3 / 4
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            Cara Mindahin Shift &amp; Edit Asisten
          </h2>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 space-y-5">
          <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
            Seret kartu asisten ke shift lain untuk memindahkan jadwal. Untuk memindahkan banyak asisten
            sekaligus, tahan tombol <strong>Shift</strong> lalu klik asisten yang ingin dipilih, lepas Shift,
            kemudian seret seperti biasa. Anda juga bisa mengganti atau menghapus nama asisten langsung dari
            ikon aksi di kartu shift.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 space-y-2">
              <p className="text-[11px] font-semibold text-[var(--color-text-muted)]">Shift 1</p>
              {['Marsel Pratama', 'Dinda Putri'].map((name) => (
                <div
                  key={name}
                  className="flex items-center gap-2 rounded-lg border border-[var(--color-accent)] bg-[var(--color-accent)]/10 px-3 py-2 text-xs font-medium text-[var(--color-text)]"
                >
                  <GripVertical className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                  {name}
                </div>
              ))}
            </div>
            <div className="rounded-xl border-2 border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/[0.06] p-6 text-center space-y-1">
              <p className="text-xs font-semibold text-[var(--color-accent)]">Shift 2</p>
              <p className="text-sm font-bold text-[var(--color-text)]">Lepas untuk memindahkan 2 data</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
          Assign · 4 / 4
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          Cara Assign Role Asisten
        </h2>
      </div>
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 space-y-5">
        <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
          Asisten yang sudah memiliki jadwal akan muncul otomatis di shift yang sedang berjalan. Pilih dan
          tentukan perannya (<strong>PJ</strong>, <strong>PJL</strong>, atau <strong>Penilai + Baris</strong>).
          Jika status asisten <strong>Terlambat</strong>, maka tidak bisa di-assign role. Setelah selesai,
          klik <strong>Assign / Submit</strong> lalu salin hasilnya untuk dibagikan ke grup WA asisten jaga
          hari itu.
        </p>

        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] divide-y divide-[var(--color-border)] text-xs">
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--color-text)]">Marsel Pratama</p>
              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">Hadir</span>
            </div>
            <span className="px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 font-semibold">
              PJ
            </span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-2 opacity-65">
            <div>
              <p className="font-semibold text-[var(--color-text)]">Nadia Safira</p>
              <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">Terlambat</span>
            </div>
            <span className="px-2.5 py-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[var(--color-text-subtle)]">
              Dinonaktifkan
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold">
            Submit Assign
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-text)]">
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            Salin ke Grup WA
          </span>
        </div>
      </div>
    </div>
  );
}

/** 6. Pengaturan Children Views */
function SettingsDocView({
  section,
}: {
  section: 'settings-general' | 'settings-rules' | 'settings-backup' | 'settings-danger';
}) {
  if (section === 'settings-general') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            Pengaturan · General
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            Keamanan Akun (Lock Admin)
          </h2>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_180px] gap-6 items-center">
          <div className="space-y-4">
            <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
              Aktifkan <strong>Lock Admin</strong> untuk mengunci sesi admin di perangkat ini agar tidak bisa
              dipakai login dari perangkat lain secara bersamaan. Fitur ini menyala otomatis saat Shift 1 dan
              lepas kembali pukul <strong>18:00 WIB</strong>.
            </p>
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3 flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-[var(--color-text)]">Lock Admin</span>
              <span className="inline-flex h-6 w-11 items-center rounded-full bg-[var(--color-accent)] px-1 justify-end">
                <span className="h-4 w-4 rounded-full bg-white" />
              </span>
            </div>
          </div>
          <StoryIllustration variant="off-hours" className="w-36 mx-auto" />
        </div>
      </div>
    );
  }

  if (section === 'settings-rules') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            Pengaturan · Atur Keterlambatan
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            Batas Waktu &amp; Default Sesi
          </h2>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 space-y-5">
          <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
            Sesuaikan toleransi keterlambatan (menit), jumlah maksimal asisten per sesi assign, serta jumlah
            baris default. Pengaturan ini langsung berlaku global untuk absensi QR dan penugasan.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { label: 'Batas Keterlambatan', value: '10 menit' },
              { label: 'Maks. Assign / Sesi', value: '6 asisten' },
              { label: 'Jumlah Baris Default', value: '3 baris' },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4 space-y-1"
              >
                <p className="text-xs text-[var(--color-text-muted)]">{item.label}</p>
                <p className="text-lg font-bold font-mono text-[var(--color-text)]">{item.value}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'settings-backup') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
            Pengaturan · Backup Data
          </p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            Arsip Harian JSON &amp; Simulasi
          </h2>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-6 space-y-4">
          <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
            Setiap hasil assign harian otomatis tersimpan dalam format <strong>JSON</strong>. Anda bisa
            memfilter berdasarkan Bulan &amp; Tahun, mengurutkan kolom tabel, melihat simulasi lewat{' '}
            <strong>Muat Data</strong>, serta mengunduh atau mengimpor kembali file backup JSON.
          </p>
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--color-text)]">Rabu, 23 Des 2026</span>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg border border-[var(--color-border)] font-medium">
                Muat Data
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--color-border)]">
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                JSON
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-danger)]">
          Pengaturan · Area Berbahaya
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          Destroy &amp; Reset Sistem
        </h2>
      </div>
      <div className="rounded-2xl border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)]/50 p-6 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_180px] gap-6 items-center">
        <div className="space-y-3">
          <p className="text-sm text-[var(--color-text)] leading-relaxed">
            Gunakan hanya saat pergantian periode besar. Sebelum menghapus seluruh data, sistem akan{' '}
            <strong>mengunduh backup JSON otomatis</strong> dan meminta verifikasi soal matematika berbatas
            waktu <strong>30 detik</strong>.
          </p>
          <span className="inline-flex items-center px-3.5 py-2 rounded-lg bg-[var(--color-danger)] text-white text-xs font-semibold">
            Destroy &amp; Reset
          </span>
        </div>
        <StoryIllustration variant="error" className="w-36 mx-auto" />
      </div>
    </div>
  );
}

export function AdminTourOverlay({
  open,
  skipIntro = false,
  onFinish,
  onSkip,
}: AdminTourOverlayProps) {
  const [phase, setPhase] = useState<'intro' | 'docs'>(() => (skipIntro ? 'docs' : 'intro'));
  const [activeSection, setActiveSection] = useState<DocSectionId>('video');
  const [expandedGroup, setExpandedGroup] = useState<Record<ParentGroupId, boolean>>({
    assign: false,
    settings: false,
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [closing, setClosing] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const savedVideoTimeRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);
  const skipIntroRef = useRef(skipIntro);
  skipIntroRef.current = skipIntro;

  const triggerClose = useCallback((action: 'skip' | 'finish') => {
    if (closing) return;
    if (videoRef.current) {
      savedVideoTimeRef.current = videoRef.current.currentTime || savedVideoTimeRef.current;
      videoRef.current.pause();
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false);
      if (action === 'skip') onSkip();
      else onFinish();
    }, 380);
  }, [closing, onFinish, onSkip]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Reset cleanly every time the guide opens
  useEffect(() => {
    if (!open) {
      if (videoRef.current) {
        savedVideoTimeRef.current = videoRef.current.currentTime || savedVideoTimeRef.current;
        videoRef.current.pause();
      }
      return;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setPhase(skipIntroRef.current ? 'docs' : 'intro');
    setActiveSection('video');
    setExpandedGroup({ assign: false, settings: false });
    setMobileNavOpen(false);
    setAutoplayBlocked(false);
  }, [open]);

  // Strict video autoplay / pause / resume timestamp manager
  useEffect(() => {
    const vid = videoRef.current;
    if (!open || phase !== 'docs') {
      if (vid && !vid.paused) {
        savedVideoTimeRef.current = vid.currentTime || savedVideoTimeRef.current;
        vid.pause();
      }
      return;
    }

    if (activeSection === 'video') {
      if (vid) {
        if (savedVideoTimeRef.current > 0 && Math.abs(vid.currentTime - savedVideoTimeRef.current) > 0.4) {
          vid.currentTime = savedVideoTimeRef.current;
        }
        vid
          .play()
          .then(() => setAutoplayBlocked(false))
          .catch(() => setAutoplayBlocked(true));
      }
    } else if (vid) {
      savedVideoTimeRef.current = vid.currentTime || savedVideoTimeRef.current;
      vid.pause();
    }
  }, [open, phase, activeSection]);

  const handleSelectSection = useCallback((id: DocSectionId) => {
    // Save current video timestamp right before switching away from video
    if (videoRef.current && activeSection === 'video') {
      savedVideoTimeRef.current = videoRef.current.currentTime || savedVideoTimeRef.current;
      videoRef.current.pause();
    }
    setActiveSection(id);
    setMobileNavOpen(false);
  }, [activeSection]);

  const toggleGroup = useCallback((group: ParentGroupId) => {
    setExpandedGroup((prev) => ({ ...prev, [group]: !prev[group] }));
  }, []);

  if (!open) return null;

  const isAssignChildActive = activeSection.startsWith('assign-');
  const isSettingsChildActive = activeSection.startsWith('settings-');

  const renderNavContent = () => (
    <nav aria-label="Menu Dokumentasi Panduan" className="space-y-1 text-sm">
      {[
        { id: 'video' as const, label: '1. Video' },
        { id: 'dashboard' as const, label: '2. Dashboard' },
        { id: 'kiosk' as const, label: '3. Layar Kiosk' },
        { id: 'daftar' as const, label: '4. Daftar Asisten' },
      ].map((item) => {
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelectSection(item.id)}
            className={`oa-press w-full text-left px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
              active
                ? 'bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
            }`}
          >
            {item.label}
          </button>
        );
      })}

      {/* 5. Assign (Parent ONLY expands/collapses — children MUST be clicked) */}
      <div className="pt-1">
        <button
          type="button"
          aria-expanded={expandedGroup.assign}
          onClick={() => toggleGroup('assign')}
          className={`oa-press w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
            isAssignChildActive
              ? 'text-[var(--color-accent)] font-semibold'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
          }`}
        >
          <span>5. Assign</span>
          <ChevronDown
            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
              expandedGroup.assign ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
        {expandedGroup.assign && (
          <div className="oa-tour-fade-in mt-1 ml-3 pl-3 border-l border-[var(--color-border)] space-y-0.5">
            {ASSIGN_CHILDREN.map((child) => {
              const active = activeSection === child.id;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => handleSelectSection(child.id)}
                  className={`oa-press w-full text-left px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  {child.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. Pengaturan (Parent ONLY expands/collapses — children MUST be clicked) */}
      <div className="pt-1">
        <button
          type="button"
          aria-expanded={expandedGroup.settings}
          onClick={() => toggleGroup('settings')}
          className={`oa-press w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer ${
            isSettingsChildActive
              ? 'text-[var(--color-accent)] font-semibold'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
          }`}
        >
          <span>6. Pengaturan</span>
          <ChevronDown
            className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
              expandedGroup.settings ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
        {expandedGroup.settings && (
          <div className="oa-tour-fade-in mt-1 ml-3 pl-3 border-l border-[var(--color-border)] space-y-0.5">
            {SETTINGS_CHILDREN.map((child) => {
              const active = activeSection === child.id;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => handleSelectSection(child.id)}
                  className={`oa-press w-full text-left px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  {child.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Panduan Penggunaan Aplikasi"
      className={`${
        closing ? 'oa-tour-slide-down' : 'oa-tour-slide-up'
      } fixed inset-0 z-[95] flex flex-col overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)]`}
    >
      {/* PHASE 1: FULL-SCREEN THEME-AWARE INTRO MOTION GRAPHIC */}
      {phase === 'intro' ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center bg-[var(--color-bg)] text-[var(--color-text)]">
          <div className="max-w-2xl space-y-6">
            <p
              className="oa-tour-text-rise text-xs font-semibold uppercase tracking-[0.22em] text-[var(--color-accent)]"
              style={{ animationDelay: '120ms' }}
            >
              Panduan Open Attendance
            </p>
            <h1
              className="oa-tour-text-rise text-4xl sm:text-6xl font-bold tracking-tight leading-[1.1] text-[var(--color-text)]"
              style={{ animationDelay: '220ms' }}
            >
              Yuk Lihat Cara Penggunaannya
            </h1>
            <p
              className="oa-tour-text-rise text-sm sm:text-base text-[var(--color-text-muted)] max-w-md mx-auto leading-relaxed"
              style={{ animationDelay: '340ms' }}
            >
              Panduan singkat berbentuk dokumentasi agar Anda langsung siap mengelola absensi dan jadwal.
            </p>
            <div
              className="oa-tour-text-rise flex flex-wrap items-center justify-center gap-3 pt-4"
              style={{ animationDelay: '460ms' }}
            >
              <button
                type="button"
                onClick={() => triggerClose('skip')}
                className="oa-press h-11 px-6 rounded-xl border border-[var(--color-border-strong)]/45 bg-transparent text-[var(--color-text)] text-sm font-semibold hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
              >
                Skip
              </button>
              <button
                type="button"
                onClick={() => setPhase('docs')}
                className="oa-press inline-flex items-center gap-2 h-11 px-7 rounded-xl bg-[var(--color-accent)] text-[var(--color-accent-text)] text-sm font-bold shadow-lg hover:opacity-95 transition-opacity cursor-pointer"
              >
                <span>Lanjut</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* PHASE 2: FULL-SCREEN DOCUMENTATION SHELL WITH FADE-IN SIDEBAR */
        <div className="oa-tour-fade-in flex-1 flex flex-col md:flex-row min-h-0 bg-[var(--color-bg)] text-[var(--color-text)]">
          {/* Desktop Fade-in Sidebar */}
          <aside className="hidden md:flex md:w-72 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)] p-5 overflow-y-auto">
            <div className="pb-5 mb-4 border-b border-[var(--color-border)] flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
                  Dokumentasi
                </p>
                <p className="text-base font-bold tracking-tight text-[var(--color-text)]">
                  Panduan Admin
                </p>
              </div>
            </div>

            <div className="flex-1 min-h-0">{renderNavContent()}</div>

            <div className="pt-5 mt-5 border-t border-[var(--color-border)]">
              <button
                type="button"
                onClick={() => triggerClose('finish')}
                className="oa-press w-full h-10 rounded-xl bg-[var(--color-accent)] text-[var(--color-accent-text)] text-sm font-semibold cursor-pointer"
              >
                Selesai &amp; Masuk App
              </button>
            </div>
          </aside>

          {/* Mobile Drawer */}
          {mobileNavOpen && (
            <div className="fixed inset-0 z-50 flex md:hidden">
              <div
                className="fixed inset-0 bg-slate-950/50"
                onClick={() => setMobileNavOpen(false)}
              />
              <aside className="relative z-10 w-72 max-w-[82vw] h-full flex flex-col bg-[var(--color-surface)] border-r border-[var(--color-border)] p-5 overflow-y-auto shadow-2xl">
                <div className="pb-4 mb-4 border-b border-[var(--color-border)] flex items-center justify-between">
                  <p className="text-base font-bold text-[var(--color-text)]">Panduan Admin</p>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Tutup menu"
                    className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex-1">{renderNavContent()}</div>
              </aside>
            </div>
          )}

          {/* Main Documentation Area */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <header className="shrink-0 h-14 px-4 sm:px-8 border-b border-[var(--color-border)] flex items-center justify-between gap-3 bg-[var(--color-bg)]">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Buka daftar panduan"
                  className="md:hidden oa-press w-9 h-9 rounded-lg border border-[var(--color-border)] inline-flex items-center justify-center text-[var(--color-text)] cursor-pointer"
                >
                  <Menu className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="text-xs font-medium text-[var(--color-text-muted)]">
                  Open Attendance · Panduan Penggunaan
                </span>
              </div>

              <button
                type="button"
                onClick={() => triggerClose('finish')}
                aria-label="Tutup panduan"
                className="oa-press inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
              >
                <span>Tutup</span>
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </header>

            <main className="oa-scroll-smooth flex-1 min-h-0 overflow-y-auto px-5 sm:px-10 py-8 sm:py-10">
              <div key={activeSection} className="oa-tab-panel">
                {activeSection === 'video' ? (
                  <VideoDocView
                    videoRef={videoRef}
                    savedTimeRef={savedVideoTimeRef}
                    autoplayBlocked={autoplayBlocked}
                    onClearBlocked={() => setAutoplayBlocked(false)}
                    onSaveTime={(t) => {
                      savedVideoTimeRef.current = t;
                    }}
                  />
                ) : activeSection === 'dashboard' ? (
                  <DashboardDocView />
                ) : activeSection === 'kiosk' ? (
                  <KioskDocView />
                ) : activeSection === 'daftar' ? (
                  <DaftarAsistenDocView />
                ) : activeSection === 'assign-manual' ||
                  activeSection === 'assign-auto' ||
                  activeSection === 'assign-move' ||
                  activeSection === 'assign-role' ? (
                  <AssignDocView section={activeSection} />
                ) : (
                  <SettingsDocView section={activeSection} />
                )}
              </div>
            </main>
          </div>
        </div>
      )}
    </div>
  );
}
