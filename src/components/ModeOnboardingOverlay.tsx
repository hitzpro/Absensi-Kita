import { useEffect, useState } from 'react';
import { ArrowRight, Check, FlaskConical, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from './ui/Button';

export type AppUsageMode = 'aslab' | 'general';

export interface ModeOnboardingOverlayProps {
  title?: string;
  initialMode?: AppUsageMode;
  onPreviewMode?: (mode: AppUsageMode) => void;
  onConfirm: (mode: AppUsageMode) => void;
}

const MODE_OPTIONS: ReadonlyArray<{
  id: AppUsageMode;
  title: string;
  subtitle: string;
  description: string;
  points: ReadonlyArray<string>;
  defaultTag?: string;
  Icon: typeof FlaskConical;
}> = [
  {
    id: 'aslab',
    title: 'Mode Asisten',
    subtitle: 'Asisten Laboratorium',
    description:
      'Dirancang untuk manajemen jadwal shift, penugasan peran, absensi QR dinamis, dan arsip praktikum.',
    points: [
      'Jadwal shift & atur peran (PJ, PJL, Penilai)',
      'Masuk dengan nama pengguna & kata sandi',
      'Layar Kios QR dinamis & log lokasi admin',
    ],
    defaultTag: 'Default',
    Icon: FlaskConical,
  },
  {
    id: 'general',
    title: 'Absensi Umum',
    subtitle: 'Karyawan, Mahasiswa & Tim',
    description:
      'Cocok untuk instansi, kantor, atau kelas dengan kebutuhan absensi harian dan pengajuan izin yang fleksibel.',
    points: [
      'Absensi QR, kartu RFID, atau kode PIN 4 digit',
      'Pengajuan izin, sakit, cuti, dan koreksi jam',
      'Kustomisasi tema, menu, dan portal anggota',
    ],
    Icon: Users,
  },
];

export function ModeOnboardingOverlay({
  title = 'Open Attendance',
  initialMode = 'aslab',
  onPreviewMode,
  onConfirm,
}: ModeOnboardingOverlayProps) {
  const [selectedMode, setSelectedMode] = useState<AppUsageMode>(initialMode);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    setSelectedMode(initialMode);
  }, [initialMode]);

  const handleSelect = (mode: AppUsageMode) => {
    if (exiting) return;
    setSelectedMode(mode);
    onPreviewMode?.(mode);
  };

  const handleContinue = () => {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => {
      onConfirm(selectedMode);
    }, 240);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !exiting) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON') return;
        e.preventDefault();
        handleContinue();
      } else if (e.key === 'ArrowLeft' && !exiting) {
        handleSelect('aslab');
      } else if (e.key === 'ArrowRight' && !exiting) {
        handleSelect('general');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-mode-title"
      initial={{ opacity: 1 }}
      animate={{ opacity: exiting ? 0 : 1, scale: exiting ? 0.985 : 1 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-[90] overflow-y-auto login-textured-bg text-[var(--color-text)]"
    >
      <div className="min-h-full w-full flex flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-12">
        <div className="w-full max-w-[760px] space-y-8">
          {/* Header / Intro */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-center space-y-2.5"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--color-accent)]">
              {title}
            </p>
            <h1
              id="onboarding-mode-title"
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)] text-balance"
            >
              Mau digunakan untuk mode apa?
            </h1>
            <p className="text-sm text-[var(--color-text-muted)] max-w-lg mx-auto leading-relaxed">
              Pilih jenis penggunaan di bawah ini agar tampilan dan halaman masuk langsung disesuaikan dengan kebutuhanmu.
            </p>
          </motion.div>

          {/* 2 Mode Selection Cards */}
          <div
            role="radiogroup"
            aria-label="Pilih mode penggunaan aplikasi"
            className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5"
          >
            {MODE_OPTIONS.map((opt, idx) => {
              const Icon = opt.Icon;
              const isSelected = selectedMode === opt.id;
              return (
                <motion.button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.42,
                    delay: 0.08 + idx * 0.07,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => handleSelect(opt.id)}
                  onDoubleClick={handleContinue}
                  className={`oa-press group relative text-left flex flex-col justify-between p-5 sm:p-6 rounded-[20px] border transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg)] ${
                    isSelected
                      ? 'bg-[var(--color-surface-elevated)] border-[var(--color-accent)] shadow-[0_14px_38px_-20px_rgba(17,179,127,0.28)] ring-1 ring-[var(--color-accent)]/35'
                      : 'bg-[var(--color-surface-elevated)]/75 border-[var(--color-border)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-elevated)]'
                  }`}
                >
                  <div className="space-y-4">
                    {/* Top row: Icon + Radio Check */}
                    <div className="flex items-start justify-between gap-3">
                      <div
                        className={`w-11 h-11 rounded-[14px] flex items-center justify-center border transition-colors ${
                          isSelected
                            ? 'bg-[var(--color-accent)]/12 border-[var(--color-accent)]/30 text-[var(--color-accent)]'
                            : 'bg-[var(--color-surface-muted)] border-[var(--color-border)] text-[var(--color-text-muted)] group-hover:text-[var(--color-text)]'
                        }`}
                      >
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {opt.defaultTag && (
                          <span className="text-[11px] font-medium text-[var(--color-text-subtle)]">
                            {opt.defaultTag}
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          className={`w-5 h-5 rounded-full flex items-center justify-center border transition-all ${
                            isSelected
                              ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-[var(--color-accent-text)]'
                              : 'border-[var(--color-border-strong)] bg-transparent'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[2.75]" />}
                        </span>
                      </div>
                    </div>

                    {/* Title & Description */}
                    <div className="space-y-1">
                      <h2 className="text-lg font-bold tracking-tight text-[var(--color-text)]">
                        {opt.title}
                      </h2>
                      <p className="text-xs font-medium text-[var(--color-accent)]">
                        {opt.subtitle}
                      </p>
                      <p className="pt-1 text-xs sm:text-[13px] text-[var(--color-text-muted)] leading-relaxed">
                        {opt.description}
                      </p>
                    </div>

                    {/* Feature Highlights */}
                    <ul className="pt-3 border-t border-[var(--color-border)] space-y-2">
                      {opt.points.map((point) => (
                        <li
                          key={point}
                          className="flex items-start gap-2 text-xs text-[var(--color-text-muted)] leading-snug"
                        >
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isSelected
                                ? 'text-[var(--color-accent)]'
                                : 'text-[var(--color-text-subtle)]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* Primary Action */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.36, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex flex-col items-center gap-3 pt-1"
          >
            <Button
              type="button"
              size="lg"
              onClick={handleContinue}
              className="w-full sm:w-auto sm:min-w-[260px] justify-center"
            >
              <span>
                {selectedMode === 'aslab'
                  ? 'Lanjut ke Masuk Asisten'
                  : 'Lanjut ke Masuk Umum'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Button>
            <p className="text-[11px] text-[var(--color-text-subtle)]">
              Kamu dapat mengganti mode kapan saja sebelum masuk.
            </p>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}
