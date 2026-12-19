import { useState } from 'react';
import holidayIllustration from '../../assets/images/storyset_holiday_transparent.png';
import emptyIllustration from '../../assets/images/storyset_empty_transparent.png';
import offHoursIllustration from '../../assets/images/storyset_off_hours_transparent.png';
import errorIllustration from '../../assets/images/storyset_error_transparent.png';

export type StoryIllustrationVariant = 'holiday' | 'empty' | 'off-hours' | 'error';

const ILLUSTRATION_MAP: Record<
  StoryIllustrationVariant,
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

export interface StoryIllustrationProps {
  variant: StoryIllustrationVariant;
  className?: string;
}

export function StoryIllustration({ variant, className = 'w-44' }: StoryIllustrationProps) {
  const [failed, setFailed] = useState(false);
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
