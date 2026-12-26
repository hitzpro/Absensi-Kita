import { useState, type ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  GripVertical,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

export type AssignTourSectionId =
  | 'assign-manual'
  | 'assign-auto'
  | 'assign-move'
  | 'assign-role';

const AI_CONVERT_PROMPT = `Tolong konversi file Excel jadwal asisten yang saya lampirkan agar mengikuti format EXACT dari file template-jadwal-aslab.xlsx yang juga saya lampirkan.

Aturan wajib:
1. Isi data jadwal pada Sheet 2 (blok OFFLINE saja, abaikan blok ONLINE).
2. Pertahankan nama sheet, header kolom, urutan hari (Senin–Sabtu), dan posisi Shift 1–5 (khusus Jumat Shift 3 kosong/libur) persis seperti template.
3. Normalisasi penulisan nama asisten yang sama (hapus spasi ganda / beda huruf besar-kecil) agar tidak menjadi duplikat akun.
4. Abaikan baris atau nama admin jika ada.
5. Outputkan hasil akhirnya dalam format file .xlsx siap upload ke Open Attendance.`;

/** Crisp animated pointer arrow SVG shared across all looping cursor demos */
function DemoCursor({ animationStyle }: { animationStyle: string }) {
  return (
    <div
      aria-hidden="true"
      className="oa-demo-anim pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
      style={{ animation: animationStyle }}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        className="drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)]"
      >
        <path
          d="M4.5 3L19.5 11.5L12.6 13.4L9.8 20L4.5 3Z"
          fill="#ffffff"
          stroke="#0f172a"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/** Shared stage frame mimicking the real Open Attendance dark/light UI surface */
function DemoStage({ children, heightClass = 'min-h-[168px]' }: { children: ReactNode; heightClass?: string }) {
  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4 shadow-inner select-none ${heightClass}`}
    >
      {children}
    </div>
  );
}

interface SlideDef {
  badge: string;
  title: string;
  description: ReactNode;
  note?: ReactNode;
  visual: ReactNode;
}

function SlideCarousel({
  eyebrow,
  heading,
  slides,
}: {
  eyebrow: string;
  heading: string;
  slides: SlideDef[];
}) {
  const [slide, setSlide] = useState(0);
  const current = slides[slide] ?? slides[0];

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
          {eyebrow}
        </p>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
          {heading}
        </h2>
      </div>

      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/60 p-5 sm:p-7 space-y-5">
        <div key={slide} className="oa-tab-panel space-y-4">
          <div className="space-y-2">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--color-accent)]/12 text-[var(--color-accent)] text-xs font-semibold">
              {current.badge}
            </span>
            <h3 className="text-lg font-bold text-[var(--color-text)]">{current.title}</h3>
            <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
              {current.description}
            </p>
          </div>

          {current.visual}

          {current.note && (
            <div className="rounded-xl border border-[var(--color-accent)]/30 bg-[var(--color-accent)]/[0.06] px-3.5 py-2.5 text-xs text-[var(--color-text)] leading-relaxed">
              {current.note}
            </div>
          )}
        </div>

        {/* Carousel Footer */}
        <div className="flex items-center justify-between gap-3 pt-4 border-t border-[var(--color-border)]">
          <button
            type="button"
            disabled={slide === 0}
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
            className="oa-press inline-flex items-center gap-1 h-9 px-3 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-text)] disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            Sebelumnya
          </button>

          <div className="flex items-center gap-2">
            {slides.map((s, idx) => (
              <button
                key={s.badge}
                type="button"
                aria-label={`Slide ${idx + 1}: ${s.title}`}
                onClick={() => setSlide(idx)}
                className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                  slide === idx ? 'w-7 bg-[var(--color-accent)]' : 'w-2 bg-[var(--color-border-strong)]/40'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={slide === slides.length - 1}
            onClick={() => setSlide((s) => Math.min(slides.length - 1, s + 1))}
            className="oa-press inline-flex items-center gap-1 h-9 px-3 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Berikutnya
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** 1. Cara Tambah Jadwal Manual (3 slides with animated cursor demos matching real UI) */
function ManualScheduleCarousel() {
  const slides: SlideDef[] = [
    {
      badge: 'Langkah 1 / 3 · Pilih Hari',
      title: 'Pilih Hari yang Ingin Diisi',
      description: (
        <>
          Pada tab <strong>Tambah Manual</strong>, pilih tombol hari seperti <strong>Senin</strong>,{' '}
          <strong>Selasa</strong>, hingga <strong>Sabtu</strong> untuk melihat atau menyusun jadwal hari
          tersebut.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[120px]">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {[
                { label: 'Senin (4)', active: false },
                { label: 'Selasa (0)', active: true },
                { label: 'Rabu (4)', active: false },
                { label: 'Kamis (0)', active: false },
                { label: 'Jumat (0)', active: false },
                { label: 'Sabtu (0)', active: false },
              ].map((pill) => (
                <span
                  key={pill.label}
                  className={`px-2.5 py-1.5 rounded-lg border font-medium whitespace-nowrap ${
                    pill.active
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold ring-2 ring-[var(--color-accent)]/25'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                  }`}
                >
                  {pill.label}
                </span>
              ))}
            </div>
            <p className="text-[11px] text-[var(--color-text-subtle)]">
              Angka dalam kurung menunjukkan jumlah slot jadwal yang sudah terisi pada hari tersebut.
            </p>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-day 3.4s ease-in-out infinite" />
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 2 / 3 · Buka Form',
      title: 'Klik Tombol + Tambah Jadwal [Nama Hari]',
      description: (
        <>
          Saat hari yang dipilih masih kosong, klik tombol{' '}
          <strong>+ Tambah Jadwal [Nama Hari]</strong> di sisi kanan atas untuk membuka modal pengisian
          jadwal Shift 1 sampai Shift 5.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[132px]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--color-border)]">
            <div className="flex items-center gap-1 text-[10px]">
              <span className="px-2 py-1 rounded-md border border-[var(--color-border)] text-[var(--color-text-muted)]">
                Senin (4)
              </span>
              <span className="px-2 py-1 rounded-md border border-[var(--color-accent)] bg-[var(--color-accent)]/10 text-[var(--color-accent)] font-semibold">
                Selasa (0)
              </span>
              <span className="px-2 py-1 rounded-md border border-[var(--color-border)] text-[var(--color-text-muted)]">
                Rabu (4)
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--color-danger-border)] text-[var(--color-danger)]">
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                Hapus Semua Jadwal
              </span>
              <span className="relative inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold shadow-sm">
                <span
                  aria-hidden="true"
                  className="oa-demo-anim absolute inset-0 rounded-md border-2 border-[var(--color-accent)]"
                  style={{ animation: 'oa-demo-pulse-ring 3s ease-out infinite' }}
                />
                <Plus className="w-3 h-3" aria-hidden="true" />
                Tambah Jadwal Selasa
              </span>
            </div>
          </div>
          <p className="pt-4 text-center text-[11px] text-[var(--color-text-subtle)]">
            Belum ada jadwal OFFLINE untuk hari Selasa. Klik tombol di atas untuk menyusun Shift 1 s/d Shift 5.
          </p>
          <DemoCursor animationStyle="oa-demo-cursor-add 3s ease-in-out infinite" />
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 3 / 3 · Isi & Submit',
      title: 'Isi Jadwal Shift 1–5 lalu Simpan Jadwal',
      description: (
        <>
          Pilih nama asisten melalui dropdown pencarian (jika nama belum terdaftar, Anda bisa langsung klik{' '}
          <strong>+ Tambah baru</strong>). Setelah selesai, klik <strong>Simpan Jadwal</strong>.
        </>
      ),
      note: (
        <>
          <strong>Catatan:</strong> Di dalam form modal masih tersedia pemilih hari (
          <strong>Senin–Sabtu</strong>), jadi Anda bisa mengisi jadwal Shift 1–5 untuk semua hari terlebih
          dahulu sebelum menekan tombol <strong>Simpan Jadwal</strong>.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[192px]">
          <div className="max-w-[320px] rounded-xl border border-[var(--color-border-strong)]/40 bg-[var(--color-surface)] p-3 space-y-2.5 shadow-md text-[10px]">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs text-[var(--color-text)]">Jadwal Manual · Selasa</span>
              <span className="text-[var(--color-text-subtle)]">Pilih Hari</span>
            </div>
            <div className="flex items-center gap-1">
              {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'].map((d) => (
                <span
                  key={d}
                  className={`px-1.5 py-0.5 rounded border ${
                    d === 'Selasa'
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold'
                      : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                  }`}
                >
                  {d}
                </span>
              ))}
            </div>
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[var(--color-text)] font-semibold">
                <span>Shift 1 · 07:30–09:30</span>
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              </div>
              <div className="flex items-center gap-1.5 rounded-md border border-[var(--color-accent)] px-2 py-1 text-[var(--color-text)]">
                <Search className="w-3 h-3 text-[var(--color-text-subtle)]" aria-hidden="true" />
                <span>john</span>
              </div>
              <div className="rounded-md border border-dashed border-[var(--color-accent)]/50 px-2 py-1 text-[var(--color-accent)] font-medium">
                + Tambah baru: &ldquo;john&rdquo;
              </div>
            </div>
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <span className="px-2 py-1 rounded border border-[var(--color-border)] text-[var(--color-text-muted)]">
                Batal
              </span>
              <span className="px-2.5 py-1 rounded bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold">
                Simpan Jadwal
              </span>
            </div>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-form 4.2s ease-in-out infinite" />
        </DemoStage>
      ),
    },
  ];

  return (
    <SlideCarousel
      eyebrow="Assign · 1 / 4"
      heading="Cara Tambah Jadwal Manual"
      slides={slides}
    />
  );
}

/** 2. Cara Tambah Jadwal Otomatis / Import Excel (3 slides with real Copy Prompt button) */
function AutoExcelCarousel() {
  const [copied, setCopied] = useState(false);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_CONVERT_PROMPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback for restricted clipboard environments
      const area = document.createElement('textarea');
      area.value = AI_CONVERT_PROMPT;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      } finally {
        area.remove();
      }
    }
  };

  const slides: SlideDef[] = [
    {
      badge: 'Langkah 1 / 3 · Unduh Template',
      title: 'Download Template Excel yang Disediakan',
      description: (
        <>
          Buka tab <strong>Import Excel</strong> (pastikan jadwal sudah dikosongkan terlebih dahulu lewat{' '}
          <strong>Hapus Semua Jadwal</strong>), lalu klik tautan <strong>Disini</strong> untuk mengunduh
          template resmi.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[120px]">
          <div className="space-y-3 text-xs text-[var(--color-text-muted)] leading-relaxed">
            <p className="max-w-lg">
              Sistem otomatis membaca <strong>Sheet 2</strong> dan hanya mengambil blok{' '}
              <strong>OFFLINE</strong>. Nama ganda digabung jadi 1 akun, dan nama admin dilewati otomatis.
              Silahkan unduh template excelnya{' '}
              <span className="relative inline-block underline font-bold text-[var(--color-accent)]">
                <span
                  aria-hidden="true"
                  className="oa-demo-anim absolute -inset-1 rounded border-2 border-[var(--color-accent)]"
                  style={{ animation: 'oa-demo-pulse-ring 3s ease-out infinite' }}
                />
                Disini
              </span>
              .
            </p>
            <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] text-[var(--color-text)]">
              <FileSpreadsheet className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <span>template-jadwal-aslab.xlsx</span>
            </div>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-click-center 3s ease-in-out infinite" />
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 2 / 3 · Opsional (AI Agent)',
      title: 'Konversi Excel Lama Agar Sesuai Template',
      description: (
        <>
          <strong>(OPSIONAL)</strong> Jika Anda sudah memiliki file Excel jadwal asisten sendiri yang
          formatnya berbeda dari template, salin prompt di bawah lalu kirim bersama kedua file Excel ke AI
          Agent untuk dikonversi otomatis mengikuti template.
        </>
      ),
      visual: (
        <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--color-accent)]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Prompt Konversi Jadwal Excel
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className="oa-press inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Prompt Tersalin!
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Salin Prompt
                </>
              )}
            </button>
          </div>
          <pre className="whitespace-pre-wrap break-words rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-[11px] leading-relaxed text-[var(--color-text-muted)] font-mono max-h-40 overflow-y-auto">
            {AI_CONVERT_PROMPT}
          </pre>
        </div>
      ),
    },
    {
      badge: 'Langkah 3 / 3 · Upload File',
      title: 'Drag & Drop atau Pilih File Excel ke Sistem',
      description: (
        <>
          Tarik file <strong>.xlsx / .csv</strong> yang sudah sesuai template ke area kotak putus-putus
          atau klik untuk memilih file dari perangkat. Sistem otomatis memuat seluruh jadwal ke halaman.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[150px]">
          {/* Animated floating Excel file */}
          <div
            aria-hidden="true"
            className="oa-demo-anim pointer-events-none absolute top-4 left-4 z-10 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-[var(--color-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-text)] shadow-md"
            style={{ animation: 'oa-demo-file-drop 3.6s ease-in-out infinite' }}
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
            jadwal-final.xlsx
          </div>

          <div className="mt-4 rounded-xl border-2 border-dashed border-[var(--color-accent)]/55 bg-[var(--color-accent)]/[0.04] px-4 py-7 text-center space-y-1.5">
            <div className="w-9 h-9 mx-auto rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-center text-[var(--color-accent)]">
              <Upload className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-xs font-semibold text-[var(--color-text)]">
              Tarik &amp; letakkan file Excel / CSV di sini
            </p>
            <p className="text-[11px] text-[var(--color-text-muted)]">
              atau <span className="underline">klik untuk memilih file</span> (.xlsx / .csv)
            </p>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-file 3.6s ease-in-out infinite" />
        </DemoStage>
      ),
    },
  ];

  return (
    <SlideCarousel
      eyebrow="Assign · 2 / 4"
      heading="Cara Tambah Jadwal Otomatis (Import Excel)"
      slides={slides}
    />
  );
}

/** 3. Cara Mindahin Shift Asisten (3 slides: single drag, Shift+click multi-drag, card swap) */
function MoveShiftCarousel() {
  const slides: SlideDef[] = [
    {
      badge: 'Langkah 1 / 3 · Satu per Satu',
      title: 'Seret Satu Nama ke Card Shift Lain',
      description: (
        <>
          Klik dan tahan list nama asisten (misalnya <strong>brenda</strong>) pada card{' '}
          <strong>Shift 1</strong>, lalu seret dan lepaskan ke card shift tujuan (misalnya{' '}
          <strong>Shift 2</strong>).
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[164px]">
          <div className="grid grid-cols-2 gap-4 max-w-[360px]">
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-2">
              <div className="text-[11px] font-bold text-[var(--color-text)]">Shift 1</div>
              <div
                className="oa-demo-anim relative z-10 flex items-center gap-1.5 rounded-lg border border-[var(--color-accent)] bg-[var(--color-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text)] shadow-sm"
                style={{ animation: 'oa-demo-drag-item 3.6s ease-in-out infinite' }}
              >
                <GripVertical className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                brenda
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-1.5 text-xs text-[var(--color-text-muted)]">
                <GripVertical className="w-3.5 h-3.5 opacity-50" aria-hidden="true" />
                hafiz
              </div>
            </div>

            <div className="rounded-xl border-2 border-dashed border-[var(--color-accent)]/50 bg-[var(--color-accent)]/[0.04] p-3 space-y-2">
              <div className="text-[11px] font-bold text-[var(--color-accent)]">Shift 2</div>
              <div className="h-8 rounded-lg border border-dashed border-[var(--color-border)] flex items-center justify-center text-[10px] text-[var(--color-text-subtle)]">
                Area lepas nama
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-1.5 text-xs text-[var(--color-text-muted)]">
                <GripVertical className="w-3.5 h-3.5 opacity-50" aria-hidden="true" />
                marcel
              </div>
            </div>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-drag 3.6s ease-in-out infinite" />
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 2 / 3 · Multi-Select (Shift)',
      title: 'Pindahkan Banyak Nama Sekaligus',
      description: (
        <>
          Tahan tombol <kbd className="px-1.5 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] font-mono text-xs">Shift</kbd>{' '}
          lalu klik nama-nama asisten yang ingin dipindah untuk masuk ke{' '}
          <strong>mode checkbox</strong>. Setelah terpilih, seret sekaligus ke card shift tujuan.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[164px]">
          <div className="grid grid-cols-2 gap-4 max-w-[360px]">
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[var(--color-text)]">Shift 1</span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--color-accent)]/15 text-[var(--color-accent)] text-[10px] font-semibold">
                  2 dipilih
                </span>
              </div>
              <div
                className="oa-demo-anim relative z-10 space-y-1.5"
                style={{ animation: 'oa-demo-drag-item 3.8s ease-in-out infinite' }}
              >
                {['brenda', 'hafiz'].map((name) => (
                  <div
                    key={name}
                    className="flex items-center gap-2 rounded-lg border border-[var(--color-accent)] bg-[var(--color-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-text)] shadow-sm"
                  >
                    <span className="w-3.5 h-3.5 rounded bg-[var(--color-accent)] text-[var(--color-accent-text)] flex items-center justify-center shrink-0">
                      <Check className="w-2.5 h-2.5" aria-hidden="true" />
                    </span>
                    {name}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border-2 border-dashed border-[var(--color-accent)]/55 bg-[var(--color-accent)]/[0.04] p-3 flex flex-col justify-center items-center text-center gap-1">
              <span className="text-[11px] font-bold text-[var(--color-accent)]">Shift 2</span>
              <span className="text-[11px] text-[var(--color-text-muted)]">Lepas 2 nama di sini</span>
            </div>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-drag 3.8s ease-in-out infinite" />
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 3 / 3 · Swap 1 Card',
      title: 'Tukar Seluruh Isi Card Shift Sekaligus',
      description: (
        <>
          Ingin menukar seluruh jadwal <strong>Shift 1</strong> menjadi <strong>Shift 3</strong>? Seret
          langsung card <strong>Shift 1</strong> lalu letakkan di atas card <strong>Shift 3</strong> — isi
          keduanya otomatis bertukar tempat.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[156px]">
          <div className="grid grid-cols-2 gap-4 max-w-[360px] items-center">
            <div
              className="oa-demo-anim relative z-10 rounded-xl border border-[var(--color-accent)] bg-[var(--color-surface)] p-3 space-y-1.5 shadow-md"
              style={{ animation: 'oa-demo-swap-a 4s ease-in-out infinite' }}
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-[var(--color-accent)]">
                <span>Shift 1</span>
                <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <p className="text-[11px] text-[var(--color-text)]">brenda, hafiz</p>
            </div>

            <div
              className="oa-demo-anim relative z-0 rounded-xl border border-[var(--color-border-strong)]/40 bg-[var(--color-surface)] p-3 space-y-1.5"
              style={{ animation: 'oa-demo-swap-b 4s ease-in-out infinite' }}
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-[var(--color-text)]">
                <span>Shift 3</span>
                <GripVertical className="w-3.5 h-3.5 opacity-50" aria-hidden="true" />
              </div>
              <p className="text-[11px] text-[var(--color-text-muted)]">marcel, dinda</p>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-[var(--color-text-subtle)]">
            Akan muncul modal konfirmasi tukar jadwal sebelum perubahan disimpan permanen.
          </p>
        </DemoStage>
      ),
    },
  ];

  return (
    <SlideCarousel
      eyebrow="Assign · 3 / 4"
      heading="Cara Mindahin Shift Asisten"
      slides={slides}
    />
  );
}

/** 4. Cara Assign Role Asisten (3 slides: info statuses, select role + submit, share to WA) */
function AssignRoleCarousel() {
  const slides: SlideDef[] = [
    {
      badge: 'Langkah 1 / 3 · Informasi Kehadiran',
      title: 'Asisten yang Sudah Absen Muncul Otomatis',
      description: (
        <>
          Asisten yang telah melakukan scan QR otomatis masuk ke tabel assign shift hari ini lengkap
          dengan label status <strong>Tepat Waktu</strong> atau <strong>Terlambat</strong>.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[144px]">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)] text-xs overflow-hidden">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--color-text)]">Marsel Pratama</span>
              <span className="font-mono text-[11px] text-[var(--color-text-muted)]">07:28</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                Tepat Waktu
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--color-text)]">Hafiz Rahman</span>
              <span className="font-mono text-[11px] text-[var(--color-text-muted)]">07:29</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                Tepat Waktu
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 opacity-75">
              <span className="font-semibold text-[var(--color-text)]">Nadia Safira</span>
              <span className="font-mono text-[11px] text-[var(--color-text-muted)]">07:45</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/12 text-amber-600 dark:text-amber-400">
                Terlambat
              </span>
            </div>
          </div>
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 2 / 3 · Pilih Role & Submit',
      title: 'Tentukan Role Tiap Asisten lalu Submit',
      description: (
        <>
          Klik dropdown pada setiap baris asisten untuk memilih role (<strong>PJ</strong>,{' '}
          <strong>PJL</strong>, atau <strong>Penilai + Baris</strong>), lalu tekan tombol{' '}
          <strong>Submit</strong>. Asisten berstatus <strong>Terlambat</strong> otomatis dinonaktifkan.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[164px]">
          <div className="max-w-[320px] space-y-2 text-xs">
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--color-text)]">Marsel Pratama</span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--color-accent)] bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold text-[11px]">
                PJ
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              </span>
            </div>
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--color-text)]">Hafiz Rahman</span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] font-medium text-[11px]">
                PJL
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              </span>
            </div>
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 flex items-center justify-between gap-2 opacity-55">
              <span className="font-medium text-[var(--color-text)]">Nadia Safira</span>
              <span className="px-2 py-1 rounded bg-[var(--color-surface-muted)] text-[10px] text-[var(--color-text-subtle)]">
                Terlambat (dikunci)
              </span>
            </div>
            <div className="flex justify-end pt-1">
              <span className="px-3 py-1.5 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold text-[11px]">
                Submit Assign
              </span>
            </div>
          </div>
          <DemoCursor animationStyle="oa-demo-cursor-role 3.8s ease-in-out infinite" />
        </DemoStage>
      ),
    },
    {
      badge: 'Langkah 3 / 3 · Share Info',
      title: 'Bagikan Hasil Assign ke Grup WhatsApp',
      description: (
        <>
          Setelah penugasan tersubmit, salin ringkasan hasil assignment lalu bagikan langsung ke grup
          WhatsApp asisten jaga hari itu agar semua langsung mengetahui pembagian tugasnya.
        </>
      ),
      visual: (
        <DemoStage heightClass="min-h-[144px]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="space-y-1 text-xs">
              <p className="font-bold text-[var(--color-text)]">Assignment Shift 1 Tersimpan</p>
              <p className="text-[var(--color-text-muted)]">
                PJ: Marsel Pratama · PJL: Hafiz Rahman
              </p>
            </div>
            <span className="relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-semibold shrink-0 self-start sm:self-auto">
              <span
                aria-hidden="true"
                className="oa-demo-anim absolute inset-0 rounded-lg border-2 border-[var(--color-accent)]"
                style={{ animation: 'oa-demo-pulse-ring 3s ease-out infinite' }}
              />
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Salin ke Grup WA
            </span>
          </div>
        </DemoStage>
      ),
    },
  ];

  return (
    <SlideCarousel
      eyebrow="Assign · 4 / 4"
      heading="Cara Assign Role Asisten"
      slides={slides}
    />
  );
}

export function AssignTourCarousels({ section }: { section: AssignTourSectionId }) {
  if (section === 'assign-manual') return <ManualScheduleCarousel />;
  if (section === 'assign-auto') return <AutoExcelCarousel />;
  if (section === 'assign-move') return <MoveShiftCarousel />;
  return <AssignRoleCarousel />;
}
