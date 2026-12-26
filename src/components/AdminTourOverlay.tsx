import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderOpen,
  GripVertical,
  Lock,
  Monitor,
  MousePointerClick,
  Plus,
  QrCode,
  Search,
  Settings,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useModalAnimation } from '../hooks/useModalAnimation';

export const ADMIN_TOUR_STORAGE_KEY = 'oa_admin_tour_completed_v1';

export type AdminTourPage = 'dashboard' | 'kiosk' | 'assign' | 'settings';

export interface AdminTourOverlayProps {
  open: boolean;
  activePage: string;
  onNavigate: (page: AdminTourPage) => void;
  onFinish: () => void;
  onSkip: () => void;
}

interface TourSlide {
  badge?: string;
  title: string;
  description: ReactNode;
  tips?: string[];
  preview: ReactNode;
}

interface TourStepDef {
  id: string;
  page: AdminTourPage;
  /** CSS selectors for elements to spotlight (union box when multiple). */
  targets?: string[];
  /** Padding around the dashed rounded cutout (px). */
  cutoutPadding?: number;
  /** Whether clicking the real highlighted target advances automatically. */
  advanceOnTargetClick?: boolean;
  /** Explicit milestone indicator (omit for "no indikator" pointer steps). */
  indicator?: { current: number; total: number; label?: string };
  /** Compact pointer card vs wide custom explanation modal. */
  layout: 'pointer' | 'wide';
  title: string;
  subtitle?: string;
  slides: TourSlide[];
  /** Optional CTA label on the final slide of this step. */
  nextLabel?: string;
  /** Optional start docked/minimized so user sees highlight right away? Keep false for wide clarity, with Eye toggle. */
  icon: ReactNode;
}

interface CutoutRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function PreviewShell({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-3 text-left">
      {title && (
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--color-border)]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)]">
            {title}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--color-accent)]/10 text-[var(--color-accent)]">
            Ilustrasi UI
          </span>
        </div>
      )}
      {children}
    </div>
  );
}

function buildTourSteps(): TourStepDef[] {
  return [
    // 1. Highlight Stats Card + Dashboard Table (Indicator 1/5)
    {
      id: 'dashboard-overview',
      page: 'dashboard',
      targets: ['[data-tour="dashboard-stats"]', '[data-tour="dashboard-table"]'],
      cutoutPadding: 10,
      indicator: { current: 1, total: 5, label: 'Langkah 1' },
      layout: 'wide',
      icon: <FolderOpen className="w-5 h-5" aria-hidden="true" />,
      title: 'Pantau Kehadiran Asisten Secara Real-Time',
      subtitle: 'Lihat siapa saja yang sudah hadir, belum hadir, dan terlambat hari ini.',
      nextLabel: 'Lanjut ke Layar Kiosk',
      slides: [
        {
          title: 'Kartu Arsip & Tabel Absensi Terbaru',
          description: (
            <>
              Area yang disorot menampilkan <strong>3 kartu arsip interaktif</strong> (Hadir, Belum Hadir, dan
              Terlambat) beserta <strong>tabel Absensi Terbaru</strong>. Arahkan kursor ke kartu arsip untuk
              melihat daftar nama asisten di dalamnya, lalu gunakan kolom pencarian dan filter status di tabel
              untuk memantau detail jam masuk.
            </>
          ),
          tips: [
            'Hover atau tap kartu folder untuk membuka lembar nama asisten (maks. 9 kertas, sisanya "+N lainnya").',
            'Klik nama kertas di dalam folder untuk memperbesarnya ke tengah layar.',
            'Gunakan filter status & klik judul kolom tabel untuk mengurutkan data dengan animasi perpindahan.',
          ],
          preview: (
            <PreviewShell title="Ringkasan Dashboard">
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: 'Hadir', value: '6', dot: 'bg-emerald-500', peek: true },
                  { label: 'Belum Hadir', value: '3', dot: 'bg-slate-400', peek: true },
                  { label: 'Terlambat', value: '1', dot: 'bg-amber-500', peek: true },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="relative pt-3"
                  >
                    {card.peek && (
                      <div className="mx-3 h-3 rounded-t-md border border-b-0 border-[#dfd7cd] bg-[#faf7f2] translate-y-1 shadow-xs" />
                    )}
                    <div className="rounded-xl border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] px-3 py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-[var(--color-text-muted)] truncate">
                          {card.label}
                        </span>
                        <span className={`w-2 h-2 rounded-full shrink-0 ${card.dot}`} />
                      </div>
                      <p className="text-xl font-bold font-mono tabular-nums text-[var(--color-text)]">
                        {card.value}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden">
                <div className="px-3 py-2 border-b border-[var(--color-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--color-text-muted)]">
                  <span className="font-semibold text-[var(--color-text)]">Absensi Terbaru</span>
                  <span className="px-2 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)]">
                    Semua Status ▾
                  </span>
                </div>
                <div className="divide-y divide-[var(--color-border)] text-xs">
                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--color-text)]">Marsel Pratama</span>
                    <span className="font-mono text-[11px] text-[var(--color-text-muted)]">07:28</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      Tepat Waktu
                    </span>
                  </div>
                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--color-text)]">Raka Wijaya</span>
                    <span className="font-mono text-[11px] text-[var(--color-text-muted)]">07:42</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      Terlambat
                    </span>
                  </div>
                </div>
              </div>
            </PreviewShell>
          ),
        },
      ],
    },

    // 2. Pointer: Click Layar Kiosk link (NO indicator)
    {
      id: 'pointer-kiosk',
      page: 'dashboard',
      targets: ['[data-tour="nav-kiosk"]'],
      cutoutPadding: 6,
      advanceOnTargetClick: true,
      layout: 'pointer',
      icon: <Monitor className="w-5 h-5" aria-hidden="true" />,
      title: 'Buka Menu Layar Kiosk',
      subtitle: 'Klik menu Layar Kiosk yang disorot di sidebar untuk melihat QR absensi.',
      nextLabel: 'Buka Layar Kiosk',
      slides: [
        {
          title: 'Petunjuk Navigasi',
          description: (
            <>
              Klik langsung link <strong>Layar Kiosk</strong> yang diberi garis putus-putus, atau tekan tombol{' '}
              <strong>Buka Layar Kiosk</strong> di bawah untuk melanjutkan.
            </>
          ),
          preview: (
            <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/[0.06] px-4 py-3 text-xs text-[var(--color-text)]">
              <MousePointerClick className="w-5 h-5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
              <span>
                Menu <strong>Layar Kiosk</strong> juga mendukung mode split-screen (dual layer) di layar desktop.
              </span>
            </div>
          ),
        },
      ],
    },

    // 3. Highlight QR Code (Indicator 2/5 — continuing from Step 1)
    {
      id: 'kiosk-qr',
      page: 'kiosk',
      targets: ['[data-tour="kiosk-qr"]'],
      cutoutPadding: 10,
      indicator: { current: 2, total: 5, label: 'Langkah 2' },
      layout: 'wide',
      icon: <QrCode className="w-5 h-5" aria-hidden="true" />,
      title: 'Absensi Menggunakan QR Code Dinamis',
      subtitle: 'Asisten membuka aplikasi di HP mereka lalu memindai QR Code ini.',
      nextLabel: 'Lanjut ke Menu Assign',
      slides: [
        {
          title: 'Cara Asisten Melakukan Absensi',
          description: (
            <>
              QR Code yang disorot akan <strong>berganti otomatis setiap 20 detik</strong> agar absensi tetap
              aman dan tidak bisa disebarkan lewat tangkapan layar. Minta asisten membuka aplikasi di ponsel
              mereka, masuk ke menu <strong>Scan QR Absensi</strong>, lalu arahkan kamera ke layar ini.
            </>
          ),
          tips: [
            'Token QR hanya berlaku singkat — jika waktu hampir habis, sistem otomatis memperbarui QR baru.',
            'Jika jaringan asisten lambat saat mendekati batas waktu, pengajuan konfirmasi telat masuk ke tab Notifikasi Admin.',
            'Mode Layar Kiosk juga bisa ditampilkan dalam Layar Penuh atau Split Pane di sisi kanan dashboard.',
          ],
          preview: (
            <PreviewShell title="Alur Scan Absensi">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 flex flex-col items-center text-center gap-2">
                  <div className="w-10 h-10 rounded-full bg-[var(--color-accent)]/12 text-[var(--color-accent)] flex items-center justify-center">
                    <Smartphone className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-text)]">1. Buka Portal User</p>
                  <p className="text-[11px] text-[var(--color-text-muted)]">Asisten login dari HP terdaftar</p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-accent)] bg-[var(--color-bg)] p-3 flex flex-col items-center text-center gap-2">
                  <div className="w-10 h-10 rounded-[var(--radius-sm)] bg-white border border-[var(--color-border)] text-slate-900 flex items-center justify-center">
                    <QrCode className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-text)]">2. Scan QR 20 Detik</p>
                  <p className="text-[11px] text-[var(--color-text-muted)]">Arahkan kamera ke Layar Kiosk</p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 flex flex-col items-center text-center gap-2">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <p className="text-xs font-semibold text-[var(--color-text)]">3. Langsung Tercatat</p>
                  <p className="text-[11px] text-[var(--color-text-muted)]">Status Hadir/Telat muncul otomatis</p>
                </div>
              </div>
            </PreviewShell>
          ),
        },
      ],
    },

    // 4. Pointer: Click Assign menu (NO indicator)
    {
      id: 'pointer-assign',
      page: 'kiosk',
      targets: ['[data-tour="nav-assign"]'],
      cutoutPadding: 6,
      advanceOnTargetClick: true,
      layout: 'pointer',
      icon: <ClipboardCheck className="w-5 h-5" aria-hidden="true" />,
      title: 'Buka Menu Assign',
      subtitle: 'Klik menu Assign di sidebar untuk mengatur pembagian tugas praktikum.',
      nextLabel: 'Buka Menu Assign',
      slides: [
        {
          title: 'Petunjuk Navigasi',
          description: (
            <>
              Klik menu <strong>Assign</strong> yang disorot, atau tekan tombol <strong>Buka Menu Assign</strong>{' '}
              untuk masuk ke halaman penugasan asisten per shift.
            </>
          ),
          preview: (
            <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/[0.06] px-4 py-3 text-xs text-[var(--color-text)]">
              <ClipboardCheck className="w-5 h-5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
              <span>
                Di halaman <strong>Assign</strong> tersedia dua tab utama: <strong>Assign</strong> dan{' '}
                <strong>Daftar Asisten</strong>.
              </span>
            </div>
          ),
        },
      ],
    },

    // 5. Highlight Shift strip (NO indicator — explain it's automatic)
    {
      id: 'assign-shifts-auto',
      page: 'assign',
      targets: ['[data-tour="assign-shifts"]'],
      cutoutPadding: 8,
      layout: 'wide',
      icon: <Clock className="w-5 h-5" aria-hidden="true" />,
      title: 'Pemilihan Shift Bersifat Otomatis',
      subtitle: 'Admin tidak perlu mengganti shift secara manual.',
      nextLabel: 'Lanjut ke Area Assign',
      slides: [
        {
          title: 'Deteksi Shift Otomatis Mengikuti Jam Server',
          description: (
            <>
              Daftar shift yang disorot akan <strong>otomatis menandai shift yang sedang aktif</strong>{' '}
              berdasarkan waktu server (WIB). Shift yang sudah memiliki hasil assign tersimpan akan ditandai
              ikon centang hijau beserta jumlah asisten yang bertugas.
            </>
          ),
          preview: (
            <PreviewShell title="Simulasi Baris Shift Otomatis">
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'Shift 1', time: '07:30–09:30', active: false, saved: 5 },
                  { label: 'Shift 2', time: '09:30–11:30', active: true, saved: 0 },
                  { label: 'Shift 3', time: '11:30–13:30', active: false, saved: 0, breakTag: true },
                  { label: 'Shift 4', time: '13:30–15:30', active: false, saved: 0 },
                  { label: 'Shift 5', time: '15:30–17:30', active: false, saved: 0 },
                ].map((s) => (
                  <div
                    key={s.label}
                    className={`px-3 py-1.5 rounded-[var(--radius-md)] border text-left ${
                      s.active
                        ? 'bg-[var(--color-accent)]/12 text-[var(--color-accent)] border-[var(--color-accent)]/50'
                        : 'bg-[var(--color-bg)] text-[var(--color-text-muted)] border-[var(--color-border)] opacity-80'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold">{s.label}</span>
                      {s.active && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-text)]">
                          Auto Aktif
                        </span>
                      )}
                      {s.saved > 0 && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          ✓ {s.saved}
                        </span>
                      )}
                      {s.breakTag && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--color-surface-muted)]">
                          Istirahat
                        </span>
                      )}
                    </div>
                    <span className="block text-[10px] font-mono mt-0.5">{s.time}</span>
                  </div>
                ))}
              </div>
            </PreviewShell>
          ),
        },
      ],
    },

    // 6. Highlight Assign Container (Indicator 3/5 — Carousel UI Guide)
    {
      id: 'assign-container-guide',
      page: 'assign',
      targets: ['[data-tour="assign-container"]'],
      cutoutPadding: 8,
      indicator: { current: 3, total: 5, label: 'Langkah 3' },
      layout: 'wide',
      icon: <ClipboardCheck className="w-5 h-5" aria-hidden="true" />,
      title: 'Cara Melakukan Assign Shift',
      subtitle: 'Ikuti semua slide panduan untuk memahami pembagian peran dan penyimpanan.',
      nextLabel: 'Lanjut ke Tab Daftar Asisten',
      slides: [
        {
          badge: '1 / 3 · Peran',
          title: 'Tentukan PJ, PJL, dan Penilai',
          description: (
            <>
              Di dalam container assign, setiap asisten yang hadir pada shift aktif dapat diberi peran{' '}
              <strong>PJ</strong> (Penanggung Jawab), <strong>PJL</strong> (Penanggung Jawab Lab), atau{' '}
              <strong>Penilai</strong> beserta nomor baris praktikan yang dinilai.
            </>
          ),
          preview: (
            <PreviewShell title="Preview Tabel Assign">
              <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] divide-y divide-[var(--color-border)] text-xs">
                {[
                  { name: 'Marsel Pratama', time: '07:28 · 1', role: 'PJ', badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
                  { name: 'Dinda Putri', time: '07:31 · 1', role: 'PJL', badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
                  { name: 'Raka Wijaya', time: '07:34 · 1', role: 'Penilai · Baris 1', badge: 'bg-[var(--color-surface-muted)] text-[var(--color-text)]' },
                ].map((row) => (
                  <div key={row.name} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--color-text)] truncate">{row.name}</p>
                      <p className="text-[10px] font-mono text-[var(--color-text-muted)]">{row.time}</p>
                    </div>
                    <span className={`px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-semibold border border-[var(--color-border)] ${row.badge}`}>
                      {row.role} ▾
                    </span>
                  </div>
                ))}
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '2 / 3 · Backup & Jam Kos',
          title: 'Tambahkan Asisten Backup atau Tandai Shift Tamat',
          description: (
            <>
              Jika ada asisten yang berhalangan hadir atau butuh pengganti, tambahkan{' '}
              <strong>Backup</strong> beserta catatannya. Bila praktikum di shift tersebut selesai lebih awal
              atau jam kosong, aktifkan saklar <strong>Shift Tamat</strong> di pojok kanan atas container.
            </>
          ),
          preview: (
            <PreviewShell title="Aksi Tambahan Shift">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[var(--color-text-muted)]">Shift Tamat</span>
                  <span className="inline-flex h-5 w-9 items-center rounded-full bg-[var(--color-warning)] px-0.5 justify-end">
                    <span className="h-3.5 w-3.5 rounded-full bg-white shadow-xs" />
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border-strong)]/40 text-xs font-medium text-[var(--color-text)]">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Tambah Backup
                </span>
              </div>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Tip: Asisten backup ditandai badge kuning khusus agar mudah dibedakan di rekap harian.
              </p>
            </PreviewShell>
          ),
        },
        {
          badge: '3 / 3 · Simpan & Salin',
          title: 'Simpan Hasil & Salin Format Laporan',
          description: (
            <>
              Setelah pembagian peran selesai, klik tombol <strong>Assign / Simpan</strong> agar data langsung
              masuk ke arsip harian (JSON). Gunakan tombol <strong>Salin</strong> untuk menyalin teks laporan
              yang siap dikirim ke grup.
            </>
          ),
          preview: (
            <PreviewShell title="Simpan & Bagikan">
              <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 space-y-2.5">
                <pre className="text-[11px] font-mono leading-relaxed text-[var(--color-text-muted)] whitespace-pre-wrap">
                  {`Shift 1 (07:30–09:30)\n• PJ: Marsel Pratama\n• PJL: Dinda Putri\n• Penilai Baris 1: Raka Wijaya`}
                </pre>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text)]">
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Salin
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Simpan Assign
                  </span>
                </div>
              </div>
            </PreviewShell>
          ),
        },
      ],
    },

    // 7. Pointer: Tab Daftar Asisten (NO indicator)
    {
      id: 'pointer-assistants-tab',
      page: 'assign',
      targets: ['[data-tour="assign-tabs"]'],
      cutoutPadding: 6,
      layout: 'pointer',
      icon: <Users className="w-5 h-5" aria-hidden="true" />,
      title: 'Buka Tab Daftar Asisten',
      subtitle: 'Di tab Daftar Asisten Anda bisa menyusun jadwal jaga mingguan dan mengimpor Excel.',
      nextLabel: 'Buka Tab Daftar Asisten',
      slides: [
        {
          title: 'Pindah ke Pengelolaan Jadwal',
          description: (
            <>
              Silakan pilih tab <strong>Daftar Asisten</strong> pada area yang disorot, atau tekan tombol{' '}
              <strong>Buka Tab Daftar Asisten</strong> untuk melanjutkan panduan.
            </>
          ),
          preview: (
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
              <span className="flex-1 text-center py-1.5 rounded-[var(--radius-sm)] text-xs text-[var(--color-text-muted)]">
                Assign
              </span>
              <span className="flex-1 text-center py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold bg-[var(--color-accent)] text-[var(--color-accent-text)] border border-dashed border-white/40">
                Daftar Asisten
              </span>
            </div>
          ),
        },
      ],
    },

    // 8. Daftar Asisten & Jadwal Manual interactive UI Carousel (Indicator 4/5)
    {
      id: 'assistants-manual-guide',
      page: 'assign',
      targets: ['[data-tour="schedule-manual-area"]'],
      cutoutPadding: 8,
      indicator: { current: 4, total: 5, label: 'Langkah 4' },
      layout: 'wide',
      icon: <CalendarDays className="w-5 h-5" aria-hidden="true" />,
      title: 'Panduan Lengkap Daftar Asisten & Jadwal Manual',
      subtitle: 'Pelajari semua interaksi penyusunan jadwal di dalam modal ini.',
      nextLabel: 'Lanjut ke Import Excel',
      slides: [
        {
          badge: '1 / 4 · Tambah Manual',
          title: 'Pilih Hari & Form Default 5 Shift',
          description: (
            <>
              Pilih hari (<strong>Senin s/d Sabtu</strong>) di bar atas lalu klik{' '}
              <strong>Tambah Jadwal</strong>. Form otomatis menyediakan <strong>5 shift standar</strong> tanpa
              perlu menekan tombol tambah shift. Khusus hari <strong>Jumat</strong>, Shift 3 ditiadakan
              otomatis.
            </>
          ),
          preview: (
            <PreviewShell title="Pilih Hari & Tambah Manual">
              <div className="flex flex-wrap gap-1.5">
                {['Senin (4)', 'Selasa (0)', 'Rabu (4)', 'Kamis (0)', 'Jumat (4)', 'Sabtu (0)'].map(
                  (d, idx) => (
                    <span
                      key={d}
                      className={`px-2 py-1 rounded-[var(--radius-sm)] text-[11px] border ${
                        idx === 4
                          ? 'bg-[var(--color-accent)]/12 border-[var(--color-accent)]/40 text-[var(--color-accent)] font-semibold'
                          : 'bg-[var(--color-bg)] border-[var(--color-border)] text-[var(--color-text-muted)]'
                      }`}
                    >
                      {d}
                    </span>
                  )
                )}
              </div>
              <div className="grid grid-cols-5 gap-1.5 text-center text-[10px]">
                {['S1', 'S2', 'S3 (Libur)', 'S4', 'S5'].map((label, i) => (
                  <div
                    key={label}
                    className={`rounded-[var(--radius-sm)] border py-2 font-medium ${
                      i === 2
                        ? 'border-dashed border-[var(--color-border-strong)]/40 bg-[var(--color-surface-muted)] text-[var(--color-text-subtle)] line-through'
                        : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)]'
                    }`}
                  >
                    {label}
                  </div>
                ))}
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '2 / 4 · Cari & Highlight',
          title: 'Dropdown Pencarian Asisten',
          description: (
            <>
              Saat menambah jadwal manual, mengganti asisten, atau mengedit shift, klik kolom nama untuk membuka{' '}
              <strong>dropdown pencarian cepat</strong>. Ketik sebagian nama (misal{' '}
              <code className="px-1.5 py-0.5 rounded bg-[var(--color-surface-muted)] font-mono text-[11px]">
                mar
              </code>
              ) dan kata yang cocok akan otomatis disorot.
            </>
          ),
          preview: (
            <PreviewShell title="Preview Dropdown Pencarian">
              <div className="rounded-[var(--radius-md)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] overflow-hidden">
                <div className="px-3 py-2 border-b border-[var(--color-border)] flex items-center gap-2 text-xs">
                  <Search className="w-3.5 h-3.5 text-[var(--color-text-subtle)]" aria-hidden="true" />
                  <span className="font-mono text-[var(--color-text)]">mar</span>
                </div>
                <div className="divide-y divide-[var(--color-border)] text-xs">
                  <div className="px-3 py-2 bg-[var(--color-accent)]/8 font-medium text-[var(--color-text)]">
                    <mark className="bg-amber-300/70 dark:bg-amber-400/35 text-inherit rounded px-0.5">
                      Mar
                    </mark>
                    sel Pratama
                  </div>
                  <div className="px-3 py-2 text-[var(--color-text-muted)]">
                    A
                    <mark className="bg-amber-300/70 dark:bg-amber-400/35 text-inherit rounded px-0.5">
                      mar
                    </mark>{' '}
                    Hidayat
                  </div>
                </div>
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '3 / 4 · Drag & Shift',
          title: 'Pindah Jadwal dengan Drag & Tahan Shift',
          description: (
            <>
              Seret ikon pegangan di samping nama asisten ke kartu shift lain untuk memindahkan jadwal. Ingin
              memindahkan <strong>lebih dari 1 asisten sekaligus</strong>? Tahan tombol{' '}
              <kbd className="px-1.5 py-0.5 rounded border border-[var(--color-border-strong)]/50 bg-[var(--color-surface-muted)] font-mono text-[11px]">
                Shift
              </kbd>{' '}
              lalu klik asisten yang ingin dipilih — setelah terpilih, lepas Shift dan seret kartu seperti
              biasa (tampilan preview otomatis bertumpuk).
            </>
          ),
          preview: (
            <PreviewShell title="Simulasi Multi-Drag">
              <div className="grid grid-cols-2 gap-3 items-center">
                <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 space-y-1.5">
                  <p className="text-[10px] font-semibold text-[var(--color-text-muted)]">Shift 1 (Sumber)</p>
                  {['Marsel Pratama', 'Dinda Putri'].map((n) => (
                    <div
                      key={n}
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-[var(--radius-sm)] border border-[var(--color-accent)] bg-[var(--color-accent)]/10 text-[11px] font-medium text-[var(--color-text)]"
                    >
                      <GripVertical className="w-3 h-3 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                      <span className="truncate">{n}</span>
                    </div>
                  ))}
                </div>
                <div className="rounded-[var(--radius-md)] border-2 border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/[0.06] p-3 text-center space-y-1">
                  <p className="text-[10px] font-semibold text-[var(--color-accent)]">Shift 2 (Tujuan)</p>
                  <p className="text-xs font-semibold text-[var(--color-text)]">Lepas di sini → 2 data</p>
                </div>
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '4 / 4 · Kelola Kartu',
          title: 'Edit, Ganti Asisten & Hapus Jadwal',
          description: (
            <>
              Setiap baris asisten pada kartu shift menyediakan kontrol cepat untuk{' '}
              <strong>mengganti asisten</strong>, <strong>menghapus dari shift</strong>, atau klik tombol{' '}
              <strong>Hapus Semua Jadwal</strong> jika ingin mereset seluruh jadwal mingguan sebelum impor
              Excel baru.
            </>
          ),
          preview: (
            <PreviewShell title="Aksi pada Baris Jadwal">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <GripVertical className="w-3.5 h-3.5 text-[var(--color-text-subtle)]" aria-hidden="true" />
                  <span className="font-semibold text-[var(--color-text)]">Raka Wijaya</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-1 rounded border border-[var(--color-border)] text-[11px] text-[var(--color-text-muted)]">
                    Ganti
                  </span>
                  <span className="p-1.5 rounded border border-[var(--color-danger-border)] text-[var(--color-danger)]">
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                </div>
              </div>
            </PreviewShell>
          ),
        },
      ],
    },

    // 9. Import Excel (NO indicator — Carousel detail)
    {
      id: 'schedule-excel-guide',
      page: 'assign',
      targets: ['[data-tour="schedule-excel-area"]'],
      cutoutPadding: 8,
      layout: 'wide',
      icon: <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />,
      title: 'Fungsi & Cara Kerja Import Excel',
      subtitle: 'Masukkan jadwal satu minggu penuh sekaligus dari file spreadsheet.',
      nextLabel: 'Lanjut ke Pengaturan',
      slides: [
        {
          badge: '1 / 2 · Syarat Wajib',
          title: 'Kosongkan Semua Jadwal Terlebih Dahulu',
          description: (
            <>
              Area seret/unggah file Excel <strong>hanya muncul jika tidak ada satu pun jadwal tersimpan</strong>{' '}
              di semua hari. Bila masih ada jadwal (walau hanya di 1 hari), sistem akan meminta Anda menekan{' '}
              <strong>Hapus Semua Jadwal</strong> terlebih dahulu untuk mencegah data ganda.
            </>
          ),
          preview: (
            <PreviewShell title="Status Sebelum Upload">
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)]/50 bg-[var(--color-bg)] p-4 flex flex-col items-center text-center gap-2">
                <Upload className="w-6 h-6 text-[var(--color-accent)]" aria-hidden="true" />
                <p className="text-xs font-semibold text-[var(--color-text)]">
                  Jadwal Kosong → Dropzone Aktif
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Mendukung file <code className="font-mono">.xlsx</code> dan{' '}
                  <code className="font-mono">.csv</code> sesuai template resmi.
                </p>
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '2 / 2 · Aturan Baca',
          title: 'Membaca Sheet 2 & Blok OFFLINE Otomatis',
          description: (
            <>
              Unduh template resmi lewat tautan <strong>Disini</strong>. Saat diimpor, sistem otomatis membaca{' '}
              <strong>Sheet 2</strong>, hanya mengambil blok <strong>OFFLINE</strong>, menggabungkan nama ganda
              menjadi satu akun asisten, dan melewati akun admin secara otomatis.
            </>
          ),
          tips: [
            'Password bawaan untuk akun asisten baru yang dibuat dari impor adalah "asisten".',
            'Pastikan format nama hari & shift mengikuti struktur template agar tidak ada baris terlewat.',
          ],
          preview: (
            <PreviewShell title="Aturan Otomatisasi Impor">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                {[
                  { title: 'Sheet 2', desc: 'Fokus blok jadwal OFFLINE' },
                  { title: 'Anti Duplikat', desc: 'Nama sama digabung 1 akun' },
                  { title: 'Aman Admin', desc: 'Akun admin otomatis dilewati' },
                ].map((box) => (
                  <div
                    key={box.title}
                    className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 space-y-0.5"
                  >
                    <p className="font-semibold text-[var(--color-text)]">{box.title}</p>
                    <p className="text-[11px] text-[var(--color-text-muted)]">{box.desc}</p>
                  </div>
                ))}
              </div>
            </PreviewShell>
          ),
        },
      ],
    },

    // 10. Pengaturan — All 4 Tabs with UI preview Carousel (Indicator 5/5)
    {
      id: 'settings-all-tabs',
      page: 'settings',
      indicator: { current: 5, total: 5, label: 'Langkah 5' },
      layout: 'wide',
      icon: <Settings className="w-5 h-5" aria-hidden="true" />,
      title: 'Mengenal Semua Tab Pengaturan',
      subtitle: 'Geser keempat slide untuk mengenal fungsi keamanan, aturan waktu, backup, dan reset.',
      nextLabel: 'Selesai Panduan',
      slides: [
        {
          badge: '1 / 4 · Tab General',
          title: 'Lock Admin (Kunci Perangkat)',
          description: (
            <>
              Tab <strong>General</strong> mengatur fitur <strong>Lock Admin</strong> untuk mengunci akun admin
              pada satu perangkat agar tidak dapat digunakan login dari perangkat lain secara bersamaan. Kunci
              aktif otomatis saat login Shift 1 dan nonaktif otomatis pukul <strong>18:00 WIB</strong>.
            </>
          ),
          preview: (
            <PreviewShell title="Tab General">
              <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3">
                <div className="flex items-center gap-3">
                  <Lock className="w-4 h-4 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-[var(--color-text)]">Lock Admin</p>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      Kunci akses hanya pada perangkat ini
                    </p>
                  </div>
                </div>
                <span className="inline-flex h-6 w-11 items-center rounded-full bg-[var(--color-accent)] px-1 justify-end">
                  <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
                </span>
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '2 / 4 · Tab Aturan Keterlambatan',
          title: 'Batas Menit Telat & Default Sesi',
          description: (
            <>
              Atur <strong>Batas Keterlambatan AT &amp; Asisten (Menit)</strong>,{' '}
              <strong>Maksimal Assign per Sesi</strong>, dan <strong>Jumlah Baris Default</strong>. Seluruh
              perubahan langsung berlaku global pada absensi QR maupun form assign.
            </>
          ),
          preview: (
            <PreviewShell title="Tab Aturan Keterlambatan">
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: 'Batas Telat', value: '10 mnt' },
                  { label: 'Maks. Assign', value: '6 orang' },
                  { label: 'Baris Default', value: '3 baris' },
                ].map((f) => (
                  <div
                    key={f.label}
                    className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 space-y-1"
                  >
                    <p className="text-[10px] font-medium text-[var(--color-text-muted)]">{f.label}</p>
                    <p className="text-xs font-mono font-bold text-[var(--color-text)]">{f.value}</p>
                  </div>
                ))}
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '3 / 4 · Tab Backup Data',
          title: 'Arsip Harian JSON, Filter & Simulasi',
          description: (
            <>
              Setiap hasil assign harian tersimpan otomatis sebagai <strong>JSON</strong>. Anda dapat memfilter
              berdasarkan <strong>Bulan &amp; Tahun</strong>, mengurutkan kolom (ascending/descending dengan
              animasi baris), membuka <strong>Muat Data</strong> dalam mode simulasi, serta{' '}
              <strong>Unduh / Impor JSON</strong>.
            </>
          ),
          preview: (
            <PreviewShell title="Tab Backup Data">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg)]">
                      Semua Bulan ▾
                    </span>
                    <span className="px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg)]">
                      2026 ▾
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg)]">
                    <Database className="w-3 h-3" aria-hidden="true" />
                    Impor JSON
                  </span>
                </div>
                <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--color-text)]">Rabu, 23 Des 2026</span>
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--color-border)] text-[10px]">
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      Muat Data
                    </span>
                    <span className="p-1 rounded border border-[var(--color-border)]">
                      <Download className="w-3 h-3" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </div>
            </PreviewShell>
          ),
        },
        {
          badge: '4 / 4 · Tab Area Berbahaya',
          title: 'Destroy & Reset Sistem dengan Aman',
          description: (
            <>
              Gunakan fitur <strong>Destroy &amp; Reset</strong> hanya saat pergantian periode besar. Sistem
              akan <strong>mengunduh backup JSON otomatis</strong> terlebih dahulu dan meminta verifikasi soal
              matematika berbatas waktu <strong>30 detik</strong> sebelum mereset seluruh data ke akun default
              (<code className="font-mono text-[11px]">admin</code> /{' '}
              <code className="font-mono text-[11px]">admin1234</code>).
            </>
          ),
          preview: (
            <PreviewShell title="Tab Area Berbahaya">
              <div className="rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)]/50 px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ShieldAlert className="w-5 h-5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                      Destroy &amp; Reset
                    </p>
                    <p className="text-[11px] text-[var(--color-text-muted)] truncate">
                      Auto-backup JSON + verifikasi 30 detik
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-danger)] text-white text-[11px] font-semibold shrink-0">
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                  Reset
                </span>
              </div>
            </PreviewShell>
          ),
        },
      ],
    },
  ];
}

// Helper for multi-event dispatch per step
function dispatchStepEvents(stepId: string) {
  if (stepId === 'kiosk-qr') {
    window.dispatchEvent(new CustomEvent('oa:tour-force-qr'));
  } else if (stepId === 'assign-shifts-auto' || stepId === 'assign-container-guide' || stepId === 'pointer-assistants-tab') {
    window.dispatchEvent(new CustomEvent('oa:tour-assign-tab', { detail: 'main' }));
  } else if (stepId === 'assistants-manual-guide') {
    window.dispatchEvent(new CustomEvent('oa:tour-assign-tab', { detail: 'assistants' }));
    window.dispatchEvent(new CustomEvent('oa:tour-schedule-tab', { detail: 'manual' }));
  } else if (stepId === 'schedule-excel-guide') {
    window.dispatchEvent(new CustomEvent('oa:tour-assign-tab', { detail: 'assistants' }));
    window.dispatchEvent(new CustomEvent('oa:tour-schedule-tab', { detail: 'excel' }));
  }
}

export function AdminTourOverlay({
  open,
  activePage,
  onNavigate,
  onFinish,
  onSkip,
}: AdminTourOverlayProps) {
  const steps = useMemo(() => buildTourSteps(), []);
  const [stepIdx, setStepIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);
  const [minimized, setMinimized] = useState(false);
  const [cutout, setCutout] = useState<CutoutRect | null>(null);
  const lastScrolledStepRef = useRef<string>('');
  const { rendered, backdropRef, panelRef } = useModalAnimation(open && !minimized);

  const step = steps[stepIdx];
  const slides = step.slides;
  const totalSlides = slides.length;
  const activeSlide = slides[Math.min(slideIdx, totalSlides - 1)];
  const isAtLastSlide = slideIdx >= totalSlides - 1;
  const isLastStep = stepIdx >= steps.length - 1;

  // Reset to Step 1 every time the tour opens
  useEffect(() => {
    if (!open) return;
    setStepIdx(0);
    setSlideIdx(0);
    setMinimized(false);
    lastScrolledStepRef.current = '';
  }, [open]);

  // Navigate to the step's page and dispatch any required tab switches
  useEffect(() => {
    if (!open) return;
    setSlideIdx(0);
    if (activePage !== step.page) {
      onNavigate(step.page);
    }
    dispatchStepEvents(step.id);
    const retry = window.setTimeout(() => dispatchStepEvents(step.id), 140);
    return () => window.clearTimeout(retry);
  }, [open, step.id, step.page, activePage, onNavigate]);

  // Measure target elements continuously while spotlighting
  const measureTargets = useCallback(() => {
    if (!open || !step.targets || step.targets.length === 0) {
      setCutout(null);
      return;
    }

    const rects: DOMRect[] = [];
    let firstEl: HTMLElement | null = null;
    for (const sel of step.targets) {
      const matches = Array.from(document.querySelectorAll<HTMLElement>(sel));
      for (const el of matches) {
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) {
          rects.push(r);
          if (!firstEl) firstEl = el;
          break;
        }
      }
    }

    if (rects.length === 0) {
      setCutout(null);
      return;
    }

    if (firstEl && lastScrolledStepRef.current !== step.id) {
      lastScrolledStepRef.current = step.id;
      try {
        firstEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      } catch {
        // ignore scroll errors
      }
    }

    const pad = step.cutoutPadding ?? 8;
    const minLeft = Math.min(...rects.map((r) => r.left));
    const minTop = Math.min(...rects.map((r) => r.top));
    const maxRight = Math.max(...rects.map((r) => r.right));
    const maxBottom = Math.max(...rects.map((r) => r.bottom));

    const left = Math.max(4, minLeft - pad);
    const top = Math.max(4, minTop - pad);
    const width = Math.min(window.innerWidth - 8 - left, maxRight - minLeft + pad * 2);
    const height = Math.min(window.innerHeight - 8 - top, maxBottom - minTop + pad * 2);

    setCutout({ top, left, width: Math.max(0, width), height: Math.max(0, height) });
  }, [open, step.cutoutPadding, step.id, step.targets]);

  useLayoutEffect(() => {
    if (!open) {
      setCutout(null);
      return;
    }
    measureTargets();
    const t1 = window.setTimeout(measureTargets, 90);
    const t2 = window.setTimeout(measureTargets, 280);
    const interval = window.setInterval(measureTargets, 320);

    window.addEventListener('resize', measureTargets);
    window.addEventListener('scroll', measureTargets, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearInterval(interval);
      window.removeEventListener('resize', measureTargets);
      window.removeEventListener('scroll', measureTargets, true);
    };
  }, [open, measureTargets]);

  const handleNextStep = useCallback(() => {
    if (!isAtLastSlide) {
      setSlideIdx((prev) => Math.min(prev + 1, totalSlides - 1));
      return;
    }
    if (isLastStep) {
      onFinish();
      return;
    }
    const nextIdx = stepIdx + 1;
    const nextStep = steps[nextIdx];
    setMinimized(false);
    setSlideIdx(0);
    if (nextStep.page !== activePage) {
      onNavigate(nextStep.page);
    }
    dispatchStepEvents(nextStep.id);
    setStepIdx(nextIdx);
  }, [activePage, isAtLastSlide, isLastStep, onFinish, onNavigate, stepIdx, steps, totalSlides]);

  const handlePrevStep = useCallback(() => {
    if (slideIdx > 0) {
      setSlideIdx((prev) => Math.max(0, prev - 1));
      return;
    }
    if (stepIdx > 0) {
      const prevStep = steps[stepIdx - 1];
      setMinimized(false);
      setSlideIdx(0);
      if (prevStep.page !== activePage) {
        onNavigate(prevStep.page);
      }
      dispatchStepEvents(prevStep.id);
      setStepIdx(stepIdx - 1);
    }
  }, [activePage, onNavigate, slideIdx, stepIdx, steps]);

  // Allow clicking the real highlighted nav target to advance on pointer steps
  useEffect(() => {
    if (!open || !step.advanceOnTargetClick || !step.targets) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      for (const sel of step.targets || []) {
        if (target.closest(sel)) {
          window.setTimeout(() => {
            setStepIdx((cur) => (cur === stepIdx ? Math.min(cur + 1, steps.length - 1) : cur));
            setSlideIdx(0);
            setMinimized(false);
          }, 80);
          return;
        }
      }
    };
    document.addEventListener('click', onDocClick, true);
    return () => document.removeEventListener('click', onDocClick, true);
  }, [open, step.advanceOnTargetClick, step.targets, stepIdx, steps.length]);

  // Keyboard support (Left/Right for carousel slides, Escape to minimize or skip)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && totalSlides > 1 && slideIdx < totalSlides - 1) {
        setSlideIdx((s) => s + 1);
      } else if (e.key === 'ArrowLeft' && slideIdx > 0) {
        setSlideIdx((s) => s - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, slideIdx, totalSlides]);

  if (!open && !rendered) return null;

  const hasHighlight = Boolean(open && cutout);
  const progressPct = step.indicator
    ? Math.round((step.indicator.current / step.indicator.total) * 100)
    : 0;

  return (
    <>
      {/* STRICT 4-PANEL CLICK-BLOCKING SPOTLIGHT OVERLAY (leaves only highlighted cutout interactive) */}
      {hasHighlight && cutout && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[70] pointer-events-none"
        >
          {/* Top blocker */}
          <div
            className="fixed left-0 right-0 top-0 bg-slate-950/55 pointer-events-auto"
            style={{ height: `${Math.max(0, cutout.top)}px` }}
          />
          {/* Bottom blocker */}
          <div
            className="fixed left-0 right-0 bottom-0 bg-slate-950/55 pointer-events-auto"
            style={{ top: `${cutout.top + cutout.height}px` }}
          />
          {/* Left blocker */}
          <div
            className="fixed left-0 bg-slate-950/55 pointer-events-auto"
            style={{
              top: `${cutout.top}px`,
              height: `${cutout.height}px`,
              width: `${Math.max(0, cutout.left)}px`,
            }}
          />
          {/* Right blocker */}
          <div
            className="fixed right-0 bg-slate-950/55 pointer-events-auto"
            style={{
              top: `${cutout.top}px`,
              height: `${cutout.height}px`,
              left: `${cutout.left + cutout.width}px`,
            }}
          />

          {/* Glowing Rounded Dashed Highlight Border around target */}
          <div
            className="fixed rounded-2xl border-2 border-dashed border-[var(--color-accent)] shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent)_22%,transparent)] pointer-events-none transition-[top,left,width,height] duration-200 ease-out"
            style={{
              top: `${cutout.top}px`,
              left: `${cutout.left}px`,
              width: `${cutout.width}px`,
              height: `${cutout.height}px`,
            }}
          />
        </div>
      )}

      {/* MINIMIZED FLOATING BAR (lets user inspect & click inside the highlighted cutout freely) */}
      {open && minimized && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[85] max-w-[92vw]">
          <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--color-border-strong)]/40 bg-[var(--color-surface)] px-4 py-2.5 shadow-2xl">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--color-accent)]/12 text-[var(--color-accent)] shrink-0">
              {step.icon}
            </span>
            <div className="min-w-0 pr-1 text-left">
              <p className="text-xs font-semibold text-[var(--color-text)] truncate max-w-[220px] sm:max-w-[300px]">
                {step.title}
              </p>
              {step.indicator ? (
                <p className="text-[10px] text-[var(--color-accent)] font-semibold">
                  {step.indicator.label || `Langkah ${step.indicator.current}`} ({step.indicator.current}/{step.indicator.total})
                </p>
              ) : (
                <p className="text-[10px] text-[var(--color-text-muted)]">
                  Area yang disorot dapat diklik langsung
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="oa-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Buka Panduan
            </button>
            <button
              type="button"
              disabled={!isAtLastSlide}
              onClick={handleNextStep}
              className="oa-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              <span>{step.nextLabel || (isLastStep ? 'Selesai' : 'Lanjut')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* CUSTOM WIDE TUTORIAL MODAL (NOT the default narrow Modal component) */}
      {rendered && (
        <div
          ref={backdropRef}
          className={`fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-2.5 sm:p-5 pointer-events-none ${
            hasHighlight ? '' : 'bg-slate-950/55 pointer-events-auto'
          }`}
        >
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={step.title}
            style={{ transformOrigin: 'center center' }}
            className={`pointer-events-auto w-full rounded-[var(--radius-lg)] border border-[var(--color-border-strong)]/45 bg-[var(--color-bg)] shadow-[0_24px_70px_rgba(15,23,42,0.35)] flex flex-col overflow-hidden text-left ${
              step.layout === 'pointer'
                ? 'max-w-xl'
                : 'max-w-4xl max-h-[88vh]'
            }`}
          >
            {/* Header */}
            <header className="shrink-0 px-5 sm:px-6 py-4 bg-[var(--color-surface)] border-b border-[var(--color-border)] flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-[var(--radius-md)] border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/12 text-[var(--color-accent)] flex items-center justify-center shrink-0">
                  {step.icon}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-text-muted)]">
                      <BookOpen className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                      Panduan Admin
                    </span>
                    {/* Only show step indicator on steps that explicitly require one */}
                    {step.indicator && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-text)] text-[10px] font-bold tracking-wide">
                        Langkah {step.indicator.current} / {step.indicator.total}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-[var(--color-text)] leading-snug">
                    {step.title}
                  </h2>
                  {step.subtitle && (
                    <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                      {step.subtitle}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasHighlight && (
                  <button
                    type="button"
                    onClick={() => setMinimized(true)}
                    title="Intip & klik area yang disorot"
                    className="oa-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[11px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Intip Area</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSkip}
                  aria-label="Lewati panduan"
                  title="Lewati panduan"
                  className="oa-press inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </header>

            {/* Optional Thin Progress Bar (ONLY on indicator steps) */}
            {step.indicator && (
              <div className="h-1 w-full bg-[var(--color-surface-muted)] shrink-0">
                <div
                  className="h-full bg-[var(--color-accent)] transition-[width] duration-300 ease-out"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}

            {/* Slide Body (with Carousel support) */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
              <div key={`${step.id}-${slideIdx}`} className="oa-tab-panel space-y-4">
                <div className="space-y-1.5">
                  {activeSlide.badge && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[11px] font-semibold font-mono text-[var(--color-accent)]">
                      {activeSlide.badge}
                    </span>
                  )}
                  <h3 className="text-sm sm:text-base font-semibold text-[var(--color-text)]">
                    {activeSlide.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--color-text-muted)] leading-relaxed">
                    {activeSlide.description}
                  </p>
                </div>

                {activeSlide.preview}

                {activeSlide.tips && activeSlide.tips.length > 0 && (
                  <ul className="space-y-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/55 px-4 py-3 text-xs text-[var(--color-text-muted)]">
                    {activeSlide.tips.map((tip) => (
                      <li key={tip} className="flex items-start gap-2">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
                        <span className="leading-relaxed">{tip}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Carousel Controls inside modal body when step has > 1 slide */}
              {totalSlides > 1 && (
                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    disabled={slideIdx === 0}
                    onClick={() => setSlideIdx((s) => Math.max(0, s - 1))}
                    className="oa-press inline-flex items-center gap-1 h-8 px-3 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Slide Sebelumnya
                  </button>

                  <div className="flex items-center gap-1.5" role="tablist" aria-label="Slide penjelasan">
                    {slides.map((sl, i) => (
                      <button
                        key={sl.title}
                        type="button"
                        role="tab"
                        aria-selected={i === slideIdx}
                        aria-label={`Slide ${i + 1}: ${sl.title}`}
                        onClick={() => setSlideIdx(i)}
                        className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                          i === slideIdx
                            ? 'w-6 bg-[var(--color-accent)]'
                            : 'w-2 bg-[var(--color-border-strong)]/40 hover:bg-[var(--color-border-strong)]/70'
                        }`}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={isAtLastSlide}
                    onClick={() => setSlideIdx((s) => Math.min(totalSlides - 1, s + 1))}
                    className="oa-press inline-flex items-center gap-1 h-8 px-3 rounded-[var(--radius-sm)] border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10 text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-accent)]/18 disabled:opacity-40 cursor-pointer"
                  >
                    Slide Berikutnya
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {/* Footer */}
            <footer className="shrink-0 px-5 sm:px-6 py-3.5 bg-[var(--color-surface)] border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onSkip}
                  className="oa-press text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] underline-offset-4 hover:underline cursor-pointer"
                >
                  Lewati Panduan
                </button>
                {!isAtLastSlide && (
                  <span className="text-[11px] text-[var(--color-warning)] font-medium">
                    · Lihat sampai slide terakhir untuk lanjut
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {stepIdx > 0 && (
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="oa-press inline-flex items-center gap-1 h-9 px-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Kembali
                  </button>
                )}

                <button
                  type="button"
                  disabled={!isAtLastSlide}
                  onClick={handleNextStep}
                  className="oa-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold shadow-sm hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>{step.nextLabel || (isLastStep ? 'Selesai' : 'Lanjut')}</span>
                  {isLastStep ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
