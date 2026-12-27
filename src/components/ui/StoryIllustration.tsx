import { useState } from 'react';
import holidayIllustration from '../../assets/images/storyset_holiday_transparent.png';
import emptyIllustration from '../../assets/images/storyset_empty_transparent.png';
import offHoursIllustration from '../../assets/images/storyset_off_hours_transparent.png';
import errorIllustration from '../../assets/images/storyset_error_transparent.png';

export type StoryIllustrationVariant = 'holiday' | 'empty' | 'off-hours' | 'error' | 'offline';

const ILLUSTRATION_MAP: Record<
  Exclude<StoryIllustrationVariant, 'offline'>,
  { src: string; alt: string }
> = {
  holiday: {
    src: holidayIllustration,
    alt: 'Ilustrasi karakter sedang bersantai menikmati hari libur dengan secangkir kopi',
  },
  empty: {
    src: emptyIllustration,
    alt: 'Ilustrasi karakter memeriksa papan catatan yang masih kosong',
  },
  'off-hours': {
    src: offHoursIllustration,
    alt: 'Ilustrasi karakter menutup laptop setelah jam shift selesai',
  },
  error: {
    src: errorIllustration,
    alt: 'Ilustrasi karakter memegang kabel terputus di samping monitor',
  },
};

function OfflineSignalGraphic() {
  return (
    <svg
      viewBox="0 0 240 165"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Ilustrasi tidak ada sinyal atau koneksi internet terputus"
      className="w-full h-auto"
    >
      {/* Soft organic backdrop */}
      <ellipse cx="120" cy="143" rx="88" ry="12" fill="var(--color-surface-muted)" />
      <circle cx="120" cy="76" r="58" fill="var(--color-surface-muted)" opacity="0.72" />
      <circle cx="56" cy="54" r="7" fill="var(--color-border)" opacity="0.7" />
      <circle cx="188" cy="48" r="5" fill="var(--color-border)" opacity="0.7" />
      <path d="M174 106 L186 106 M180 100 L180 112" stroke="var(--color-border-strong)" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" />

      {/* Wi-Fi arcs (faded / disconnected) */}
      <path
        d="M68 62 C97 36, 143 36, 172 62"
        stroke="var(--color-text-subtle)"
        strokeWidth="6.5"
        strokeLinecap="round"
        opacity="0.4"
      />
      <path
        d="M84 80 C104 62, 136 62, 156 80"
        stroke="var(--color-text-subtle)"
        strokeWidth="6.5"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M101 98 C111 88, 129 88, 139 98"
        stroke="var(--color-text-muted)"
        strokeWidth="6.5"
        strokeLinecap="round"
        opacity="0.75"
      />

      {/* Base router / signal tower silhouette */}
      <rect x="92" y="120" width="56" height="22" rx="7" fill="var(--color-bg)" stroke="var(--color-border-strong)" strokeWidth="2.5" />
      <circle cx="105" cy="131" r="3" fill="var(--color-danger)" />
      <circle cx="116" cy="131" r="2.5" fill="var(--color-border-strong)" />
      <circle cx="126" cy="131" r="2.5" fill="var(--color-border-strong)" />
      <rect x="134" y="128" width="8" height="6" rx="2" fill="var(--color-surface-muted)" />

      {/* Signal dot */}
      <circle cx="120" cy="112" r="6" fill="var(--color-text-muted)" />

      {/* Slash indicating offline / no internet */}
      <path
        d="M78 36 L162 120"
        stroke="var(--color-danger)"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path
        d="M78 36 L162 120"
        stroke="var(--color-bg)"
        strokeWidth="12"
        strokeLinecap="round"
        opacity="0.18"
      />
      {/* Disconnected floating signal bars */}
      <g transform="translate(158, 76)">
        <rect x="0" y="20" width="7" height="12" rx="3" fill="var(--color-text-subtle)" opacity="0.7" />
        <rect x="11" y="12" width="7" height="20" rx="3" fill="var(--color-border-strong)" opacity="0.6" />
        <rect x="22" y="4" width="7" height="28" rx="3" fill="var(--color-border)" opacity="0.8" />
      </g>

      {/* Small alert badge */}
      <circle cx="72" cy="112" r="14" fill="var(--color-danger-bg)" stroke="var(--color-danger-border)" strokeWidth="2" />
      <path d="M72 105 L72 113" stroke="var(--color-danger)" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="72" cy="119" r="1.8" fill="var(--color-danger)" />
    </svg>
  );
}

export interface StoryIllustrationProps {
  variant: StoryIllustrationVariant;
  className?: string;
}

export function StoryIllustration({ variant, className = 'w-44' }: StoryIllustrationProps) {
  const [failed, setFailed] = useState(false);

  if (variant === 'offline') {
    return (
      <div className={`${className} bg-transparent select-none shrink-0 flex items-center justify-center`}>
        <OfflineSignalGraphic />
      </div>
    );
  }

  const spec = ILLUSTRATION_MAP[variant];

  if (failed) {
    return null;
  }

  return (
    <div className={`${className} bg-transparent select-none shrink-0 flex items-center justify-center`}>
      <img
        src={spec.src}
        alt={spec.alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-auto object-contain bg-transparent"
      />
    </div>
  );
}
