export const COLORS = {
  // DESIGN.md 60-30-10 Palette
  surface: '#F4F0EB',       // Warm Linen (canvas)
  bg: '#FCFBF9',            // Alabaster Surface (cards/inputs)
  blush: '#D5B0B0',         // Dusty Rose (soft accent)
  secondary: '#3B3B5E',     // Muted Indigo (secondary text)
  accent: '#1A1D46',        // Deep Midnight Navy (primary CTA / text)
  accentText: '#F4F0EB',    // Text on primary CTA
  subtleText: '#666685',    // Metadata / labels
  border: '#E3DBD2',        // Hairline divider
  borderStrong: '#3B3B5E',  // Focused border

  // Semantic colors
  success: '#1E7E4D',
  successBg: '#ECF7F0',
  successBorder: '#B9E3CA',
  warning: '#A66318',
  warningBg: '#FDF5E8',
  warningBorder: '#EBD1A7',
  danger: '#B83B48',
  dangerBg: '#FBEFF0',
  dangerBorder: '#EBC2C6',
  infoBg: '#EFEFF6',
  infoBorder: '#CFCFE3',
} as const;

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 18,
  pill: 999,
} as const;
