import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { StoryIllustration } from './ui/StoryIllustration';

const STAGE_LABELS = [
  { min: 0, label: 'Memproses file data...' },
  { min: 28, label: 'Memuat data asisten...' },
  { min: 58, label: 'Menyusun jadwal shift...' },
  { min: 82, label: 'Menyimpan ke sistem...' },
];

function getStageLabel(progress: number): string {
  let current = STAGE_LABELS[0].label;
  for (const s of STAGE_LABELS) {
    if (progress >= s.min) current = s.label;
  }
  return current;
}

export interface ExcelUploadProcessingOverlayProps {
  open: boolean;
  progress: number;
  fileName?: string;
}

/**
 * Full-screen bottom-to-top processing overlay displayed while submitting an Excel
 * schedule import to the backend. Slides out top-to-bottom cleanly when closed.
 */
export function ExcelUploadProcessingOverlay({
  open,
  progress,
  fileName,
}: ExcelUploadProcessingOverlayProps) {
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const id = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 390);
    return () => window.clearTimeout(id);
  }, [open, rendered]);

  if (!rendered) return null;

  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const stageText = pct >= 100 ? 'Selesai menyusun jadwal!' : getStageLabel(pct);

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      aria-busy={open}
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[var(--color-bg)] text-[var(--color-text)] p-6 ${
        closing ? 'oa-tour-slide-down' : 'oa-tour-slide-up'
      }`}
    >
      <div className="w-full max-w-md flex flex-col items-center text-center space-y-6">
        <StoryIllustration variant="empty" className="w-48 sm:w-56" />

        <div className="space-y-1.5">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--color-text)]">
            {stageText}
          </h2>
          {fileName && (
            <p className="text-xs text-[var(--color-text-muted)] truncate max-w-xs mx-auto">
              {fileName}
            </p>
          )}
        </div>

        <div className="w-full space-y-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[var(--color-text-muted)]">Progres</span>
            <span className="font-bold text-[var(--color-text)] tabular-nums">{pct}%</span>
          </div>
          <div className="w-full h-3 rounded-full bg-[var(--color-surface-muted)] border border-[var(--color-border)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-150 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
