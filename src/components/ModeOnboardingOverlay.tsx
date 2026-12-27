import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from './ui/Button';
import modeAsistenArt from '../assets/images/storyset_empty_transparent.png';
import modeUmumArt from '../assets/images/storyset_off_hours_transparent.png';

export type AppUsageMode = 'aslab' | 'general';

export interface ModeOnboardingOverlayProps {
  initialMode?: AppUsageMode;
  enterFromBottom?: boolean;
  onPreviewMode?: (mode: AppUsageMode) => void;
  onConfirm: (mode: AppUsageMode) => void;
}

const MODE_OPTIONS: ReadonlyArray<{
  id: AppUsageMode;
  title: string;
  image: string;
  alt: string;
}> = [
  {
    id: 'aslab',
    title: 'Mode Asisten',
    image: modeAsistenArt,
    alt: 'Ilustrasi Mode Asisten',
  },
  {
    id: 'general',
    title: 'Mode Absensi Umum',
    image: modeUmumArt,
    alt: 'Ilustrasi Mode Absensi Umum',
  },
];

export function ModeOnboardingOverlay({
  initialMode = 'aslab',
  enterFromBottom = false,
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
    }, 360);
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
      initial={enterFromBottom ? { y: '100%' } : { y: 0 }}
      animate={{ y: exiting ? '100%' : 0 }}
      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-[90] overflow-y-auto overflow-x-hidden login-textured-bg text-[var(--color-text)]"
    >
      <div className="min-h-full w-full flex flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-12">
        <div className="w-full max-w-[740px] space-y-8">
          <motion.h1
            id="onboarding-mode-title"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className="text-center text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)] text-balance"
          >
            Pilih Mode Penggunaan
          </motion.h1>

          <div
            role="radiogroup"
            aria-label="Pilih Mode Penggunaan"
            className="grid grid-cols-1 sm:grid-cols-2 gap-5"
          >
            {MODE_OPTIONS.map((opt, idx) => {
              const isSelected = selectedMode === opt.id;
              const startX = enterFromBottom ? 0 : idx === 0 ? -80 : 80;
              return (
                <motion.button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  initial={{ opacity: enterFromBottom ? 1 : 0, x: startX }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    duration: 0.48,
                    delay: enterFromBottom ? 0 : 0.08,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => handleSelect(opt.id)}
                  onDoubleClick={handleContinue}
                  className={`oa-press group relative flex flex-col items-center justify-between gap-4 p-6 sm:p-7 rounded-[22px] border-2 transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg)] ${
                    isSelected
                      ? 'bg-[var(--color-surface-elevated)] border-[var(--color-accent)] shadow-[0_18px_40px_-22px_rgba(0,0,0,0.45)]'
                      : 'bg-[var(--color-surface-elevated)]/70 border-[var(--color-border)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-elevated)]'
                  }`}
                >
                  <div className="w-full aspect-[4/3] max-w-[230px] flex items-center justify-center">
                    <img
                      src={opt.image}
                      alt={opt.alt}
                      draggable={false}
                      className="w-full h-full object-contain select-none transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </div>
                  <span
                    className={`text-base sm:text-lg font-bold tracking-tight transition-colors ${
                      isSelected ? 'text-[var(--color-accent)]' : 'text-[var(--color-text)]'
                    }`}
                  >
                    {opt.title}
                  </span>
                </motion.button>
              );
            })}
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.36, delay: enterFromBottom ? 0.05 : 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="flex justify-center pt-1"
          >
            <Button
              type="button"
              size="lg"
              onClick={handleContinue}
              className="w-full sm:w-auto sm:min-w-[220px] justify-center"
            >
              <span>Lanjut</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Button>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}
