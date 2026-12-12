import { useEffect } from 'react';
import { Check, Delete } from 'lucide-react';
import { useTheme } from '../../theme/ThemeContext';
import type { PinPadStylePreset } from '../../theme/themeConfig';

export interface PinPadProps {
  value: string;
  maxLength?: number;
  disabled?: boolean;
  stylePreset?: PinPadStylePreset;
  onChange: (nextPin: string) => void;
  onSubmit: (pin: string) => void;
}

const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const keyPresetClasses: Record<PinPadStylePreset, string> = {
  outline:
    'bg-[var(--color-bg)] border border-[var(--color-border-strong)] [border-width:var(--border-width)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]',
  filled:
    'bg-[var(--color-surface-muted)] border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-border)]',
  minimal:
    'bg-transparent border border-transparent text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]',
};

export function PinPad({
  value,
  maxLength = 4,
  disabled = false,
  stylePreset,
  onChange,
  onSubmit,
}: PinPadProps) {
  const { draftTheme } = useTheme();
  const activeStyle = stylePreset || draftTheme.pinPadStyle;

  const handleDigit = (digit: string) => {
    if (disabled || value.length >= maxLength) return;
    onChange(`${value}${digit}`);
  };

  const handleBackspace = () => {
    if (disabled || value.length === 0) return;
    onChange(value.slice(0, -1));
  };

  const handleConfirm = () => {
    if (disabled || value.length < maxLength) return;
    onSubmit(value);
  };

  useEffect(() => {
    if (disabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (/^\d$/.test(e.key)) {
        if (value.length < maxLength) {
          onChange(`${value}${e.key}`);
        }
      } else if (e.key === 'Backspace') {
        if (value.length > 0) {
          onChange(value.slice(0, -1));
        }
      } else if (e.key === 'Enter') {
        if (value.length === maxLength) {
          onSubmit(value);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, maxLength, onChange, onSubmit, value]);

  return (
    <div className="w-full max-w-xs mx-auto select-none">
      {/* 4-Digit PIN Mask Display */}
      <div
        className="grid grid-cols-4 gap-3 mb-6"
        aria-label={`PIN ${value.length} dari ${maxLength} digit terisi`}
      >
        {Array.from({ length: maxLength }).map((_, idx) => {
          const filled = idx < value.length;
          return (
            <div
              key={idx}
              className={`h-14 flex items-center justify-center rounded-[var(--radius-md)] border text-xl font-mono transition-colors ${
                filled
                  ? 'border-[var(--color-border-strong)] [border-width:var(--border-width)] bg-[var(--color-surface)] text-[var(--color-text)]'
                  : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-subtle)]'
              }`}
            >
              {filled ? '●' : ''}
            </div>
          );
        })}
      </div>

      {/* Numeric Keypad */}
      <div className="grid grid-cols-3 gap-3">
        {KEYPAD_KEYS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={disabled}
            onClick={() => handleDigit(digit)}
            className={`h-14 text-lg font-semibold font-mono tabular-nums rounded-[var(--radius-md)] transition-colors duration-100 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-50 ${keyPresetClasses[activeStyle]}`}
          >
            {digit}
          </button>
        ))}

        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={handleBackspace}
          aria-label="Hapus digit terakhir"
          className={`h-14 flex items-center justify-center rounded-[var(--radius-md)] transition-colors duration-100 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-40 ${keyPresetClasses[activeStyle]}`}
        >
          <Delete className="w-5 h-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => handleDigit('0')}
          className={`h-14 text-lg font-semibold font-mono tabular-nums rounded-[var(--radius-md)] transition-colors duration-100 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-50 ${keyPresetClasses[activeStyle]}`}
        >
          0
        </button>

        <button
          type="button"
          disabled={disabled || value.length < maxLength}
          onClick={handleConfirm}
          aria-label="Konfirmasi PIN"
          className="h-14 flex items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-accent)] text-[var(--color-accent-text)] border border-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] transition-colors duration-100 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-40"
        >
          <Check className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
