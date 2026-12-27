import { useEffect, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  FileSpreadsheet,
  GripVertical,
  Info,
  MoreVertical,
  PencilLine,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { StoryIllustration } from './ui/StoryIllustration';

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

/** Infinite looping state-machine timer — guaranteed to run smoothly in all browsers */
function useLoopStep(durationsMs: number[]): number {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const delay = durationsMs[step % durationsMs.length] ?? 900;
    const id = window.setTimeout(() => {
      setStep((prev) => (prev + 1) % durationsMs.length);
    }, delay);
    return () => window.clearTimeout(id);
  }, [step, durationsMs]);

  return step;
}

/** Crisp pointer cursor driven directly by percentage coordinates + live click ripple */
function LiveCursor({
  x,
  y,
  clicking = false,
  visible = true,
  moveMs = 580,
}: {
  x: number;
  y: number;
  clicking?: boolean;
  visible?: boolean;
  moveMs?: number;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-40"
      style={{
        left: `${x}%`,
        top: `${y}%`,
        opacity: visible ? 1 : 0,
        transform: clicking
          ? 'translate(-2px, -2px) scale(0.84)'
          : 'translate(-2px, -2px) scale(1)',
        transition: `left ${moveMs}ms cubic-bezier(0.22, 1, 0.36, 1), top ${moveMs}ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms ease-out, opacity 220ms ease`,
      }}
    >
      {clicking && (
        <span
          className="absolute -left-3 -top-3 w-7 h-7 rounded-full border-2 border-[#dfb4b4] bg-[#dfb4b4]/25"
          style={{
            transform: 'scale(1.25)',
            transition: 'transform 260ms ease-out, opacity 260ms ease-out',
          }}
        />
      )}
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        className="relative drop-shadow-[0_3px_8px_rgba(0,0,0,0.65)]"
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

/** Shared outer frame matching the EXACT real Open Attendance dark navy UI card */
function RealAppFrame({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[#2b3254] bg-[#161b34] text-[#eef1fb] p-4 sm:p-5 shadow-xl select-none ${className}`}
    >
      {children}
    </div>
  );
}

function RealCardHeader() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5">
      <h4 className="text-sm sm:text-[15px] font-bold text-[#f3f5fc] tracking-tight">
        Jadwal Jaga Asisten (OFFLINE)
      </h4>
      <span className="inline-flex items-center px-2.5 py-1 rounded-md border border-[#31385e] bg-[#1d2342] text-[10px] sm:text-[11px] text-[#a7b0d1]">
        Bertugas hari ini: <strong className="ml-1 text-white font-semibold">0 orang</strong>
      </span>
    </div>
  );
}

function RealUnderlineTabs({ active }: { active: 'manual' | 'excel' }) {
  return (
    <div className="flex items-center gap-5 border-b border-[#2b3254] text-[11px] sm:text-xs font-semibold mb-4">
      <span
        className={`pb-2.5 -mb-px border-b-2 transition-colors ${
          active === 'manual'
            ? 'border-[#dfb4b4] text-[#f3f5fc]'
            : 'border-transparent text-[#8c95ba]'
        }`}
      >
        Tambah Manual
      </span>
      <span
        className={`pb-2.5 -mb-px border-b-2 transition-colors ${
          active === 'excel'
            ? 'border-[#dfb4b4] text-[#f3f5fc]'
            : 'border-transparent text-[#8c95ba]'
        }`}
      >
        Import Excel
      </span>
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
  initialSlide = 0,
}: {
  eyebrow: string;
  heading: string;
  slides: SlideDef[];
  initialSlide?: number;
}) {
  const clampSlide = (idx: number) => Math.max(0, Math.min(slides.length - 1, idx));
  const [slide, setSlide] = useState(() => clampSlide(initialSlide));

  useEffect(() => {
    setSlide(clampSlide(initialSlide));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSlide]);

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

/* ──────────────────────────────────────────────────────────────────────────────
   1. CARA TAMBAH JADWAL MANUAL — Exact match to image_fdf917bb & image_28d7ac98
────────────────────────────────────────────────────────────────────────────── */

const MANUAL_DAY_DURATIONS = [700, 650, 350, 950, 650, 350, 1000];
function ManualDayPickerDemo() {
  const step = useLoopStep(MANUAL_DAY_DURATIONS);
  // Active day switches live: Senin -> Selasa -> Rabu
  const activeDay = step >= 5 ? 'Rabu' : step >= 2 ? 'Selasa' : 'Senin';
  const cursorPos =
    step === 0
      ? { x: 12, y: 74, click: false }
      : step === 1
        ? { x: 17, y: 45, click: false }
        : step === 2
          ? { x: 17, y: 45, click: true }
          : step === 3
            ? { x: 17, y: 45, click: false }
            : step === 4
              ? { x: 28, y: 45, click: false }
              : step === 5
                ? { x: 28, y: 45, click: true }
                : { x: 28, y: 45, click: false };

  const days = [
    { name: 'Senin', count: 4 },
    { name: 'Selasa', count: 0 },
    { name: 'Rabu', count: 4 },
    { name: 'Kamis', count: 0 },
    { name: 'Jumat', count: 0 },
    { name: 'Sabtu', count: 0 },
  ];

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="manual" />

      <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {days.map((d) => {
            const isActive = activeDay === d.name;
            return (
              <span
                key={d.name}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-all duration-200 ${
                  isActive
                    ? 'border-[#f3f5fc] ring-1 ring-[#f3f5fc]/45 bg-[#202749] text-white font-semibold'
                    : 'border-[#2f365c] bg-[#141930] text-[#9ea7cb]'
                }`}
              >
                {d.name} ({d.count})
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[10px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#722f3f] bg-[#1f162a] text-[#ef8a97] font-medium">
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            Hapus Semua Jadwal
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#dfb4b4] text-[#171929] font-semibold">
            <Plus className="w-3 h-3" aria-hidden="true" />
            Tambah Jadwal {activeDay}
          </span>
        </div>
      </div>

      <div className="py-5 flex flex-col items-center text-center gap-2">
        <StoryIllustration variant="empty" className="w-28" />
        <p className="text-[11px] text-[#9aa3c7] max-w-md leading-relaxed">
          {activeDay === 'Selasa'
            ? 'Belum ada jadwal OFFLINE untuk hari Selasa. Klik tombol di atas untuk menyusun Shift 1 s/d Shift 5.'
            : `Menampilkan jadwal OFFLINE untuk hari ${activeDay} (Shift 1 s/d Shift 5).`}
        </p>
      </div>

      <LiveCursor x={cursorPos.x} y={cursorPos.y} clicking={cursorPos.click} />
    </RealAppFrame>
  );
}

const MANUAL_ADD_DURATIONS = [700, 750, 380, 1100, 500];
function ManualAddButtonDemo() {
  const step = useLoopStep(MANUAL_ADD_DURATIONS);
  const clicked = step === 2;
  const flashOpen = step === 3;
  const cursorPos =
    step === 0
      ? { x: 48, y: 74 }
      : step === 1
        ? { x: 88, y: 42 }
        : { x: 88, y: 42 };

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="manual" />

      <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            'Senin (4)',
            'Selasa (0)',
            'Rabu (4)',
            'Kamis (0)',
            'Jumat (0)',
            'Sabtu (0)',
          ].map((label) => (
            <span
              key={label}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                label === 'Selasa (0)'
                  ? 'border-[#f3f5fc] ring-1 ring-[#f3f5fc]/45 bg-[#202749] text-white font-semibold'
                  : 'border-[#2f365c] bg-[#141930] text-[#9ea7cb]'
              }`}
            >
              {label}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[10px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#722f3f] bg-[#1f162a] text-[#ef8a97] font-medium">
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            Hapus Semua Jadwal
          </span>
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#dfb4b4] text-[#171929] font-semibold transition-transform duration-150"
            style={{ transform: clicked ? 'scale(0.93)' : 'scale(1)' }}
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            Tambah Jadwal Selasa
          </span>
        </div>
      </div>

      <div className="py-5 flex flex-col items-center text-center gap-2">
        <StoryIllustration variant="empty" className="w-28" />
        <p className="text-[11px] text-[#9aa3c7] max-w-md leading-relaxed">
          Belum ada jadwal OFFLINE untuk hari Selasa. Klik tombol di atas untuk menyusun Shift 1 s/d Shift 5.
        </p>
      </div>

      {/* Quick mini modal pop-in preview on click */}
      {flashOpen && (
        <div className="absolute inset-0 z-30 bg-[#080b1c]/65 backdrop-blur-[2px] flex items-center justify-center p-4 oa-modal-backdrop">
          <div className="oa-modal-panel rounded-xl border border-[#343c66] bg-[#171c36] px-5 py-3.5 text-center shadow-2xl">
            <p className="text-xs font-bold text-white">Modal Jadwal Manual · Selasa terbuka</p>
            <p className="text-[11px] text-[#9aa3c7] mt-0.5">Siap mengisi Shift 1 s/d Shift 5</p>
          </div>
        </div>
      )}

      <LiveCursor x={cursorPos.x} y={cursorPos.y} clicking={clicked} visible={!flashOpen} />
    </RealAppFrame>
  );
}

const MANUAL_FORM_DURATIONS = [650, 500, 320, 480, 260, 260, 260, 260, 620, 340, 620, 360, 1100];
function ManualFormModalDemo() {
  const step = useLoopStep(MANUAL_FORM_DURATIONS);
  const queryText =
    step <= 3 ? '' : step === 4 ? 'j' : step === 5 ? 'jo' : step === 6 ? 'joh' : 'john';
  const dropdownOpen = step >= 3 && step <= 9;
  const addedJohn = step >= 10;
  const saved = step >= 12;

  const cursorPos =
    step === 0
      ? { x: 25, y: 12, click: false }
      : step === 1
        ? { x: 22, y: 27, click: false }
        : step === 2
          ? { x: 22, y: 27, click: true }
          : step >= 3 && step <= 7
            ? { x: 38, y: 47, click: step === 3 }
            : step === 8
              ? { x: 36, y: 69, click: false }
              : step === 9
                ? { x: 36, y: 69, click: true }
                : step === 10
                  ? { x: 82, y: 89, click: false }
                  : { x: 82, y: 89, click: step === 11 };

  return (
    <RealAppFrame className="p-3 sm:p-4 bg-[#0d1126]">
      {/* Subtle dimmed real schedule backdrop matching image_28d7ac98.png */}
      <div className="opacity-25 pointer-events-none">
        <RealCardHeader />
        <RealUnderlineTabs active="manual" />
      </div>

      {/* Exact Jadwal Manual · Selasa modal */}
      <div className="relative z-10 max-w-[440px] mx-auto -mt-14 rounded-2xl border border-[#2f375e] bg-[#131830] shadow-2xl overflow-hidden text-left">
        {/* Modal Header */}
        <div className="px-4 pt-4 pb-3 border-b border-[#252c4e] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-xl border border-[#3a4270] bg-[#1d2444] flex items-center justify-center text-[#9ba6d6] shrink-0">
              <Info className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h4 className="text-sm font-bold text-white leading-tight">Jadwal Manual · Selasa</h4>
              <p className="text-[11px] text-[#98a2c8] mt-0.5 leading-snug">
                Susun daftar asisten per shift. Akun asisten baru dibuat otomatis.
              </p>
            </div>
          </div>
          <X className="w-4 h-4 text-[#8c95ba] shrink-0 mt-0.5" aria-hidden="true" />
        </div>

        {/* Modal Body */}
        <div className="px-4 py-3.5 space-y-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-white">Pilih Hari</p>
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((d) => (
                <span
                  key={d}
                  className={`px-2 py-1 rounded-md border font-medium ${
                    d === 'Selasa'
                      ? 'border-[#dfb4b4] bg-[#dfb4b4]/12 text-[#dfb4b4] font-semibold'
                      : 'border-[#2f375e] bg-[#181e3b] text-[#9aa4ca]'
                  }`}
                >
                  {d}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-white">Kelola Jadwal</p>
            {/* Expanded Shift 1 accordion */}
            <div className="relative rounded-xl border border-[#343c66] bg-[#171d38] p-2.5 space-y-2">
              <div className="flex items-center gap-2 text-[11px]">
                <ChevronUp className="w-3.5 h-3.5 text-[#9aa4ca]" aria-hidden="true" />
                <span className="font-bold text-white">Shift 1</span>
                <span className="font-mono text-[10px] text-[#8f99c2]">07:30–09:30</span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex-1 h-8 rounded-lg border border-[#dfb4b4] bg-[#11152c] px-2.5 flex items-center justify-between text-[11px]">
                  <span className={addedJohn ? 'text-white font-semibold' : 'text-[#8e98bf]'}>
                    {addedJohn ? 'john' : 'Pilih / cari asisten 1...'}
                  </span>
                  <ChevronUp className="w-3.5 h-3.5 text-[#9aa4ca]" aria-hidden="true" />
                </div>
                <span className="w-8 h-8 rounded-lg border border-[#2f375e] bg-[#11152c] flex items-center justify-center text-[#8e98bf]">
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="w-8 h-8 rounded-lg border border-[#2f375e] bg-[#11152c] flex items-center justify-center text-[#8e98bf]">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>

              {/* Exact Searchable Dropdown Popover */}
              {dropdownOpen && (
                <div className="relative z-20 rounded-xl border border-[#3d4675] bg-[#141932] p-2 space-y-2 shadow-xl">
                  <div className="h-8 rounded-lg border border-[#dfb4b4] bg-[#0e1226] px-2.5 flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-white">
                      <Search className="w-3 h-3 text-[#8e98bf]" aria-hidden="true" />
                      {queryText || <span className="text-[#6f789d]">Ketik nama...</span>}
                    </span>
                    <X className="w-3 h-3 text-[#8e98bf]" aria-hidden="true" />
                  </div>
                  {queryText && (
                    <>
                      <p className="text-center text-[10px] text-[#98a2c8] py-0.5">
                        Nama asisten tidak ditemukan.
                      </p>
                      <div className="rounded-lg border border-dashed border-[#dfb4b4]/55 bg-[#191f3d] px-2.5 py-1.5 text-[10px] font-semibold text-[#dfb4b4]">
                        + Tambah baru: &ldquo;{queryText}&rdquo;
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Collapsed shifts preview */}
            {!dropdownOpen && (
              <div className="space-y-1.5 opacity-75">
                {['Shift 2 · 09:30–11:30', 'Shift 3 · 11:30–13:30'].map((lbl) => (
                  <div
                    key={lbl}
                    className="h-7 px-3 rounded-lg border border-[#2a3154] bg-[#151a33] flex items-center gap-2 text-[10px] text-[#8e98bf]"
                  >
                    <ChevronDown className="w-3 h-3" aria-hidden="true" />
                    {lbl}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#2d355a] bg-[#181e3a] px-3 py-2 flex items-center gap-2 text-[10px] text-[#a6afd1]">
            <Info className="w-3.5 h-3.5 shrink-0 text-[#8e98bf]" aria-hidden="true" />
            <span>
              Password bawaan untuk akun asisten baru adalah <strong className="text-white">asisten</strong>.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#252c4e] flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-emerald-400">
            {saved ? '✓ Jadwal berhasil disimpan!' : ''}
          </span>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1.5 rounded-lg border border-[#323a63] text-[11px] font-medium text-[#b5bddb]">
              Batal
            </span>
            <span
              className="px-3.5 py-1.5 rounded-lg bg-[#dfb4b4] text-[#171929] text-[11px] font-bold transition-transform duration-150"
              style={{ transform: step === 11 ? 'scale(0.93)' : 'scale(1)' }}
            >
              Simpan Jadwal
            </span>
          </div>
        </div>
      </div>

      <LiveCursor x={cursorPos.x} y={cursorPos.y} clicking={cursorPos.click} />
    </RealAppFrame>
  );
}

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
      visual: <ManualDayPickerDemo />,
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
      visual: <ManualAddButtonDemo />,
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
      visual: <ManualFormModalDemo />,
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

/* ──────────────────────────────────────────────────────────────────────────────
   2. CARA TAMBAH JADWAL OTOMATIS (EXCEL) — Exact match to image_d006dcc2.png
────────────────────────────────────────────────────────────────────────────── */

const EXCEL_TEMPLATE_DURATIONS = [700, 700, 360, 1200];
function ExcelTemplateDownloadDemo() {
  const step = useLoopStep(EXCEL_TEMPLATE_DURATIONS);
  const downloaded = step >= 3;
  const cursorPos =
    step === 0 ? { x: 64, y: 68 } : { x: 23, y: 49 };

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="excel" />

      <div className="space-y-4">
        <p className="text-[11px] sm:text-xs text-[#9ea7cb] leading-relaxed">
          Sistem otomatis membaca <strong className="text-white">Sheet 2</strong> dan hanya mengambil blok{' '}
          <strong className="text-white">OFFLINE</strong>. Nama ganda digabung jadi 1 akun, dan nama admin
          dilewati otomatis. Silahkan unduh template excelnya{' '}
          <span
            className={`underline font-bold transition-colors ${
              step >= 1 ? 'text-[#dfb4b4]' : 'text-[#f3f5fc]'
            }`}
          >
            Disini
          </span>
          .
        </p>

        <div className="rounded-xl border border-dashed border-[#3b4470] bg-[#131830] py-8 px-4 text-center space-y-2 opacity-65">
          <div className="w-10 h-10 mx-auto rounded-full border border-[#343d66] bg-[#1a203e] flex items-center justify-center text-[#c7cee8]">
            <Upload className="w-4 h-4" aria-hidden="true" />
          </div>
          <p className="text-xs font-bold text-white">Tarik &amp; letakkan file Excel / CSV di sini</p>
          <p className="text-[11px] text-[#98a2c8]">
            atau <span className="underline text-white">klik untuk memilih file</span> (.xlsx / .csv)
          </p>
        </div>
      </div>

      {downloaded && (
        <div className="oa-smart-pop absolute bottom-4 right-4 z-30 inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-[#12262e] px-3 py-2 text-[11px] font-semibold text-emerald-300 shadow-lg">
          <FileSpreadsheet className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          template-jadwal-aslab.xlsx terunduh!
        </div>
      )}

      <LiveCursor x={cursorPos.x} y={cursorPos.y} clicking={step === 2} />
    </RealAppFrame>
  );
}

const EXCEL_UPLOAD_DURATIONS = [650, 420, 820, 380, 1200];
function ExcelDropzoneDemo() {
  const step = useLoopStep(EXCEL_UPLOAD_DURATIONS);
  const dragging = step === 2;
  const loaded = step >= 4;
  const filePos =
    step <= 1
      ? { x: 10, y: 38 }
      : step === 2
        ? { x: 46, y: 66 }
        : { x: 46, y: 66 };
  const cursorPos =
    step === 0
      ? { x: 30, y: 26 }
      : step === 1
        ? { x: 15, y: 42 }
        : { x: 52, y: 70 };

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="excel" />

      <p className="text-[11px] sm:text-xs text-[#9ea7cb] leading-relaxed mb-4">
        Sistem otomatis membaca <strong className="text-white">Sheet 2</strong> dan hanya mengambil blok{' '}
        <strong className="text-white">OFFLINE</strong>. Nama ganda digabung jadi 1 akun, dan nama admin
        dilewati otomatis. Silahkan unduh template excelnya <span className="underline text-white">Disini</span>.
      </p>

      <div
        className={`rounded-xl border-2 border-dashed py-8 px-4 text-center space-y-2 transition-all duration-250 ${
          dragging
            ? 'border-[#dfb4b4] bg-[#dfb4b4]/10'
            : loaded
              ? 'border-emerald-500/60 bg-emerald-500/10'
              : 'border-[#3b4470] bg-[#131830]'
        }`}
      >
        <div className="w-10 h-10 mx-auto rounded-full border border-[#343d66] bg-[#1a203e] flex items-center justify-center text-[#c7cee8]">
          {loaded ? (
            <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          ) : (
            <Upload className={`w-4 h-4 ${dragging ? 'text-[#dfb4b4]' : ''}`} aria-hidden="true" />
          )}
        </div>
        <p className="text-xs font-bold text-white">
          {loaded
            ? 'Semua jadwal berhasil dimuat dari Excel!'
            : dragging
              ? 'Lepaskan file di sini'
              : 'Tarik & letakkan file Excel / CSV di sini'}
        </p>
        <p className="text-[11px] text-[#98a2c8]">
          {loaded ? (
            <span className="text-emerald-300 font-medium">Senin–Sabtu · Shift 1 s/d Shift 5 siap digunakan</span>
          ) : (
            <>
              atau <span className="underline text-white">klik untuk memilih file</span> (.xlsx / .csv)
            </>
          )}
        </p>
      </div>

      {/* Floating dragged Excel file */}
      {!loaded && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-30 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-[#1a2342] px-2.5 py-1.5 text-[10px] font-semibold text-white shadow-xl"
          style={{
            left: `${filePos.x}%`,
            top: `${filePos.y}%`,
            opacity: step === 3 ? 0 : 1,
            transform: dragging ? 'scale(1.04)' : 'scale(1)',
            transition: 'left 680ms cubic-bezier(0.22,1,0.36,1), top 680ms cubic-bezier(0.22,1,0.36,1), opacity 240ms ease',
          }}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
          jadwal-final.xlsx
        </div>
      )}

      <LiveCursor
        x={cursorPos.x}
        y={cursorPos.y}
        clicking={step === 1 || step === 2}
        visible={!loaded}
        moveMs={680}
      />
    </RealAppFrame>
  );
}

function AutoExcelCarousel({ initialSlide = 0 }: { initialSlide?: number }) {
  const [copied, setCopied] = useState(false);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_CONVERT_PROMPT);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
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
      title: 'Unduh Template Excel yang Disediakan',
      description: (
        <>
          Buka tab <strong>Impor Excel</strong> (pastikan jadwal sudah dikosongkan terlebih dahulu lewat{' '}
          <strong>Hapus Semua Jadwal</strong>), lalu klik tautan <strong>Disini</strong> untuk mengunduh
          template resmi.
        </>
      ),
      visual: <ExcelTemplateDownloadDemo />,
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
      visual: <ExcelDropzoneDemo />,
    },
  ];

  return (
    <SlideCarousel
      eyebrow="Assign · 2 / 4"
      heading="Cara Tambah Jadwal Otomatis (Import Excel)"
      slides={slides}
      initialSlide={initialSlide}
    />
  );
}

/* ──────────────────────────────────────────────────────────────────────────────
   3. CARA MINDAHIN SHIFT ASISTEN — Exact 3-column grid from image_16af6b97.png
────────────────────────────────────────────────────────────────────────────── */

function ShiftToolbarRow({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        {[
          `Senin (${count})`,
          'Selasa (0)',
          'Rabu (0)',
          'Kamis (0)',
          'Jumat (0)',
          'Sabtu (0)',
        ].map((label, idx) => (
          <span
            key={label}
            className={`px-2 py-1 rounded-lg border font-medium whitespace-nowrap ${
              idx === 0
                ? 'border-[#dfb4b4]/60 bg-[#dfb4b4]/12 text-[#dfb4b4] font-semibold'
                : 'border-[#2f365c] bg-[#141930] text-[#9ea7cb]'
            }`}
          >
            {label}
          </span>
        ))}
      </div>
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#722f3f] bg-[#1f162a] text-[#ef8a97] text-[10px] font-medium shrink-0">
        <Trash2 className="w-3 h-3" aria-hidden="true" />
        Hapus Semua Jadwal
      </span>
    </div>
  );
}

function ShiftCardShell({
  num,
  time,
  highlight = false,
  children,
}: {
  num: number;
  time: string;
  highlight?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-xl border p-2.5 space-y-2 transition-all duration-250 min-h-[104px] ${
        highlight
          ? 'border-dashed border-[#dfb4b4] bg-[#dfb4b4]/10 ring-1 ring-[#dfb4b4]/40'
          : 'border-[#2b3254] bg-[#141930]'
      }`}
    >
      <div className="flex items-center justify-between gap-1 text-[10px]">
        <span className="inline-flex items-center gap-1 font-bold text-white">
          <GripVertical className="w-3 h-3 text-[#7e88af]" aria-hidden="true" />
          Shift {num}
        </span>
        <span className="inline-flex items-center gap-1 text-[#8f99c2] font-mono text-[9px]">
          {time}
          <PencilLine className="w-2.5 h-2.5" aria-hidden="true" />
        </span>
      </div>
      {children}
    </div>
  );
}

function ShiftMemberRow({
  name,
  selected = false,
  checkboxMode = false,
  lifted = false,
}: {
  name: string;
  selected?: boolean;
  checkboxMode?: boolean;
  lifted?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-[11px] transition-all duration-200 ${
        lifted
          ? 'border border-[#dfb4b4] bg-[#202749] text-white shadow-lg scale-[1.03]'
          : selected
            ? 'border border-[#dfb4b4]/70 bg-[#dfb4b4]/12 text-white'
            : 'border border-transparent text-[#e2e6f5]'
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        {checkboxMode ? (
          <span
            className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
              selected
                ? 'bg-[#dfb4b4] border-[#dfb4b4] text-[#171929]'
                : 'border-[#4a5482] bg-transparent'
            }`}
          >
            {selected && <Check className="w-2.5 h-2.5" strokeWidth={3} aria-hidden="true" />}
          </span>
        ) : (
          <GripVertical className="w-3 h-3 text-[#6f789d]" aria-hidden="true" />
        )}
        <span className="font-medium">{name}</span>
      </span>
      <MoreVertical className="w-3 h-3 text-[#7e88af]" aria-hidden="true" />
    </div>
  );
}

const MOVE_SINGLE_DURATIONS = [650, 420, 820, 400, 1200];
function MoveSingleDemo() {
  const step = useLoopStep(MOVE_SINGLE_DURATIONS);
  const dragging = step === 2;
  const dropped = step >= 3;
  const cursorPos =
    step === 0
      ? { x: 22, y: 74 }
      : step === 1
        ? { x: 14, y: 55 }
        : { x: 48, y: 55 };

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="manual" />
      <ShiftToolbarRow />

      <div className="grid grid-cols-3 gap-2.5">
        <ShiftCardShell num={1} time="07:30–09:30">
          <div className="space-y-1">
            {!dropped && <ShiftMemberRow name="brenda" lifted={dragging} />}
            <ShiftMemberRow name="hafiz" />
            <ShiftMemberRow name="marcel" />
          </div>
        </ShiftCardShell>

        <ShiftCardShell num={2} time="09:30–11:30" highlight={dragging}>
          {dropped ? (
            <ShiftMemberRow name="brenda" selected />
          ) : (
            <p className="text-[10px] text-[#7c86ad] pt-1">
              {dragging ? 'Lepas untuk memindahkan...' : 'Belum ada jadwal'}
            </p>
          )}
        </ShiftCardShell>

        <ShiftCardShell num={3} time="11:30–13:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>

        <ShiftCardShell num={4} time="13:30–15:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>

        <ShiftCardShell num={5} time="15:30–17:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>
      </div>

      {/* Floating dragged name ghost */}
      {dragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-30 left-[38%] top-[50%] inline-flex items-center gap-1.5 rounded-lg border border-[#dfb4b4] bg-[#21284b] px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-2xl"
        >
          <GripVertical className="w-3 h-3 text-[#dfb4b4]" />
          brenda
        </div>
      )}

      <LiveCursor
        x={cursorPos.x}
        y={cursorPos.y}
        clicking={step === 1 || step === 2}
        moveMs={680}
      />
    </RealAppFrame>
  );
}

const MOVE_MULTI_DURATIONS = [550, 420, 380, 420, 380, 820, 420, 1200];
function MoveMultiDemo() {
  const step = useLoopStep(MOVE_MULTI_DURATIONS);
  const shiftPressed = step >= 1 && step <= 5;
  const selBrenda = step >= 2 && step <= 5;
  const selHafiz = step >= 4 && step <= 5;
  const dragging = step === 5;
  const dropped = step >= 6;

  const cursorPos =
    step === 0
      ? { x: 24, y: 78 }
      : step === 1 || step === 2
        ? { x: 14, y: 54 }
        : step === 3 || step === 4
          ? { x: 14, y: 63 }
          : { x: 48, y: 57 };

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="manual" />
      <ShiftToolbarRow />

      {/* Live Shift-key indicator badge */}
      <div className="mb-2 flex items-center justify-between gap-2 text-[10px]">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border transition-colors ${
            shiftPressed
              ? 'border-[#dfb4b4] bg-[#dfb4b4]/15 text-[#dfb4b4] font-semibold'
              : 'border-[#2f365c] text-[#8f99c2]'
          }`}
        >
          <kbd className="font-mono">Shift</kbd>
          {shiftPressed ? 'ditahan (mode checkbox aktif)' : 'tahan untuk pilih >1 nama'}
        </span>
        {selHafiz && !dropped && (
          <span className="text-[#dfb4b4] font-semibold">2 asisten dipilih</span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <ShiftCardShell num={1} time="07:30–09:30">
          <div className="space-y-1">
            {!dropped && (
              <>
                <ShiftMemberRow
                  name="brenda"
                  checkboxMode={shiftPressed}
                  selected={selBrenda}
                  lifted={dragging}
                />
                <ShiftMemberRow
                  name="hafiz"
                  checkboxMode={shiftPressed}
                  selected={selHafiz}
                  lifted={dragging}
                />
              </>
            )}
            <ShiftMemberRow name="marcel" checkboxMode={shiftPressed} />
          </div>
        </ShiftCardShell>

        <ShiftCardShell num={2} time="09:30–11:30" highlight={dragging}>
          {dropped ? (
            <div className="space-y-1">
              <ShiftMemberRow name="brenda" selected />
              <ShiftMemberRow name="hafiz" selected />
            </div>
          ) : (
            <p className="text-[10px] text-[#7c86ad] pt-1">
              {dragging ? 'Lepas 2 nama di sini...' : 'Belum ada jadwal'}
            </p>
          )}
        </ShiftCardShell>

        <ShiftCardShell num={3} time="11:30–13:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>
      </div>

      <LiveCursor
        x={cursorPos.x}
        y={cursorPos.y}
        clicking={step === 2 || step === 4 || step === 5}
        moveMs={620}
      />
    </RealAppFrame>
  );
}

const MOVE_SWAP_DURATIONS = [650, 420, 880, 420, 1250];
function MoveSwapCardDemo() {
  const step = useLoopStep(MOVE_SWAP_DURATIONS);
  const dragging = step === 2;
  const swapped = step >= 3;
  const cursorPos =
    step === 0
      ? { x: 20, y: 74 }
      : step === 1
        ? { x: 10, y: 45 }
        : { x: 76, y: 45 };

  return (
    <RealAppFrame>
      <RealCardHeader />
      <RealUnderlineTabs active="manual" />
      <ShiftToolbarRow />

      <div className="grid grid-cols-3 gap-2.5">
        <ShiftCardShell num={1} time="07:30–09:30" highlight={dragging}>
          {swapped ? (
            <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
          ) : (
            <div className={`space-y-1 ${dragging ? 'opacity-35' : ''}`}>
              <ShiftMemberRow name="brenda" />
              <ShiftMemberRow name="hafiz" />
              <ShiftMemberRow name="marcel" />
            </div>
          )}
        </ShiftCardShell>

        <ShiftCardShell num={2} time="09:30–11:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>

        <ShiftCardShell num={3} time="11:30–13:30" highlight={dragging}>
          {swapped ? (
            <div className="space-y-1">
              <ShiftMemberRow name="brenda" selected />
              <ShiftMemberRow name="hafiz" selected />
              <ShiftMemberRow name="marcel" selected />
            </div>
          ) : (
            <p className="text-[10px] text-[#7c86ad] pt-1">
              {dragging ? 'Tukar dengan Shift 1...' : 'Belum ada jadwal'}
            </p>
          )}
        </ShiftCardShell>

        <ShiftCardShell num={4} time="13:30–15:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>

        <ShiftCardShell num={5} time="15:30–17:30">
          <p className="text-[10px] text-[#7c86ad] pt-1">Belum ada jadwal</p>
        </ShiftCardShell>
      </div>

      {dragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-30 left-[54%] top-[41%] w-36 rounded-xl border border-[#dfb4b4] bg-[#202749] p-2.5 shadow-2xl text-[10px]"
        >
          <p className="font-bold text-[#dfb4b4]">Shift 1 → Shift 3</p>
          <p className="text-[#d6dcf5] mt-1">brenda, hafiz, marcel</p>
        </div>
      )}

      <LiveCursor
        x={cursorPos.x}
        y={cursorPos.y}
        clicking={step === 1 || step === 2}
        moveMs={720}
      />
    </RealAppFrame>
  );
}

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
      visual: <MoveSingleDemo />,
    },
    {
      badge: 'Langkah 2 / 3 · Multi-Select (Shift)',
      title: 'Pindahkan Banyak Nama Sekaligus',
      description: (
        <>
          Tahan tombol{' '}
          <kbd className="px-1.5 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] font-mono text-xs">
            Shift
          </kbd>{' '}
          lalu klik nama-nama asisten yang ingin dipindah untuk masuk ke{' '}
          <strong>mode checkbox</strong>. Setelah terpilih, seret sekaligus ke card shift tujuan.
        </>
      ),
      visual: <MoveMultiDemo />,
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
      visual: <MoveSwapCardDemo />,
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

/* ──────────────────────────────────────────────────────────────────────────────
   4. CARA ASSIGN ROLE ASISTEN — Live synchronized loops matching app theme
────────────────────────────────────────────────────────────────────────────── */

const ROLE_INFO_DURATIONS = [650, 650, 650, 1400];
function AssignRoleInfoDemo() {
  const step = useLoopStep(ROLE_INFO_DURATIONS);
  const rows = [
    { name: 'brenda', time: '07:28', status: 'Tepat Waktu', tone: 'bg-emerald-500/15 text-emerald-300' },
    { name: 'hafiz', time: '07:29', status: 'Tepat Waktu', tone: 'bg-emerald-500/15 text-emerald-300' },
    { name: 'marcel', time: '07:44', status: 'Terlambat', tone: 'bg-amber-500/15 text-amber-300' },
  ];

  return (
    <RealAppFrame>
      <div className="flex items-center justify-between pb-3 border-b border-[#2b3254]">
        <span className="text-sm font-bold text-white">Daftar Hadir Shift 1</span>
        <span className="text-[10px] font-mono text-[#8f99c2]">07:30–09:30</span>
      </div>
      <div className="divide-y divide-[#252c4e] text-xs mt-1">
        {rows.map((r, i) => (
          <div
            key={r.name}
            className="py-2.5 flex items-center justify-between gap-2 transition-all duration-300"
            style={{
              opacity: step >= i ? 1 : 0.15,
              transform: step >= i ? 'translateX(0)' : 'translateX(-12px)',
            }}
          >
            <span className="font-semibold text-white">{r.name}</span>
            <span className="font-mono text-[11px] text-[#9aa4ca]">{r.time}</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.tone}`}>
              {r.status}
            </span>
          </div>
        ))}
      </div>
    </RealAppFrame>
  );
}

const ROLE_PICK_DURATIONS = [650, 420, 420, 620, 420, 650, 380, 1200];
function AssignRolePickDemo() {
  const step = useLoopStep(ROLE_PICK_DURATIONS);
  const brendaRole = step >= 2 ? 'PJ' : 'Pilih Role';
  const hafizRole = step >= 4 ? 'PJL' : 'Pilih Role';
  const submitted = step >= 7;

  const cursorPos =
    step === 0
      ? { x: 45, y: 18, click: false }
      : step === 1 || step === 2
        ? { x: 80, y: 28, click: step === 2 }
        : step === 3 || step === 4
          ? { x: 80, y: 48, click: step === 4 }
          : { x: 84, y: 84, click: step === 6 };

  return (
    <RealAppFrame>
      <div className="space-y-2 text-xs">
        <div className="rounded-lg border border-[#2b3254] bg-[#141930] px-3 py-2 flex items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-white">brenda</p>
            <span className="text-[10px] text-emerald-400">Tepat Waktu</span>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
              brendaRole === 'PJ'
                ? 'border-[#dfb4b4] bg-[#dfb4b4]/15 text-[#dfb4b4]'
                : 'border-[#333b64] bg-[#181e3a] text-[#9aa4ca]'
            }`}
          >
            {brendaRole}
            <ChevronDown className="w-3 h-3" aria-hidden="true" />
          </span>
        </div>

        <div className="rounded-lg border border-[#2b3254] bg-[#141930] px-3 py-2 flex items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-white">hafiz</p>
            <span className="text-[10px] text-emerald-400">Tepat Waktu</span>
          </div>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
              hafizRole === 'PJL'
                ? 'border-[#dfb4b4] bg-[#dfb4b4]/15 text-[#dfb4b4]'
                : 'border-[#333b64] bg-[#181e3a] text-[#9aa4ca]'
            }`}
          >
            {hafizRole}
            <ChevronDown className="w-3 h-3" aria-hidden="true" />
          </span>
        </div>

        <div className="rounded-lg border border-[#2b3254] bg-[#141930] px-3 py-2 flex items-center justify-between gap-2 opacity-55">
          <div>
            <p className="font-semibold text-white">marcel</p>
            <span className="text-[10px] text-amber-400">Terlambat</span>
          </div>
          <span className="px-2 py-1 rounded-md bg-[#202646] text-[10px] text-[#8f99c2]">
            Dinonaktifkan
          </span>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-[11px] font-semibold text-emerald-400">
            {submitted ? '✓ Assignment tersubmit!' : ''}
          </span>
          <span
            className="px-3.5 py-1.5 rounded-lg bg-[#dfb4b4] text-[#171929] text-[11px] font-bold transition-transform duration-150"
            style={{ transform: step === 6 ? 'scale(0.93)' : 'scale(1)' }}
          >
            Submit Assign
          </span>
        </div>
      </div>

      <LiveCursor x={cursorPos.x} y={cursorPos.y} clicking={cursorPos.click} />
    </RealAppFrame>
  );
}

const ROLE_SHARE_DURATIONS = [650, 520, 360, 1450];
function AssignRoleShareDemo() {
  const step = useLoopStep(ROLE_SHARE_DURATIONS);
  const copied = step >= 3;
  const cursorPos = step === 0 ? { x: 40, y: 74 } : { x: 80, y: 40 };

  return (
    <RealAppFrame>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#2b3254] bg-[#141930] p-4">
        <div className="space-y-1 text-xs">
          <p className="font-bold text-white">Penugasan Shift 1 Tersimpan</p>
          <p className="text-[#9aa4ca]">PJ: brenda · PJL: hafiz</p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shrink-0 self-start sm:self-auto transition-all duration-150 ${
            copied
              ? 'bg-emerald-500/20 border border-emerald-500/45 text-emerald-300'
              : 'bg-[#dfb4b4] text-[#171929]'
          }`}
          style={{ transform: step === 2 ? 'scale(0.93)' : 'scale(1)' }}
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Tersalin ke Clipboard!
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Salin ke Grup WA
            </>
          )}
        </span>
      </div>

      {copied && (
        <div className="oa-smart-pop mt-3 rounded-xl border border-emerald-500/30 bg-[#13252c] px-3.5 py-2.5 text-[11px] font-mono text-emerald-200 leading-relaxed">
          *Assign Shift 1 (07:30–09:30)* — PJ: brenda · PJL: hafiz — Siap ditempel ke grup WhatsApp!
        </div>
      )}

      <LiveCursor x={cursorPos.x} y={cursorPos.y} clicking={step === 2} />
    </RealAppFrame>
  );
}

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
      visual: <AssignRoleInfoDemo />,
    },
    {
      badge: 'Langkah 2 / 3 · Pilih Peran & Kirim',
      title: 'Tentukan Peran Tiap Asisten lalu Kirim',
      description: (
        <>
          Klik menu pilihan pada setiap baris asisten untuk memilih peran (<strong>PJ</strong>,{' '}
          <strong>PJL</strong>, atau <strong>Penilai + Baris</strong>), lalu tekan tombol{' '}
          <strong>Kirim</strong>. Asisten berstatus <strong>Terlambat</strong> otomatis dinonaktifkan.
        </>
      ),
      visual: <AssignRolePickDemo />,
    },
    {
      badge: 'Langkah 3 / 3 · Bagikan Info',
      title: 'Bagikan Hasil Penugasan ke Grup WhatsApp',
      description: (
        <>
          Setelah penugasan tersubmit, salin ringkasan hasil assignment lalu bagikan langsung ke grup
          WhatsApp asisten jaga hari itu agar semua langsung mengetahui pembagian tugasnya.
        </>
      ),
      visual: <AssignRoleShareDemo />,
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

export function AssignTourCarousels({
  section,
  initialSlide = 0,
}: {
  section: AssignTourSectionId;
  initialSlide?: number;
}) {
  if (section === 'assign-manual') return <ManualScheduleCarousel />;
  if (section === 'assign-auto') return <AutoExcelCarousel initialSlide={initialSlide} />;
  if (section === 'assign-move') return <MoveShiftCarousel />;
  return <AssignRoleCarousel />;
}
