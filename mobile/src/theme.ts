// Cupertino-inspired design tokens (iOS HIG-aligned).
// Mantemos as cores SF system iOS para coerencia visual com o painel web.
export const colors = {
  blue: '#007AFF',
  blueDark: '#0A84FF',
  green: '#34C759',
  red: '#FF3B30',
  orange: '#FF9500',
  yellow: '#FFCC00',
  purple: '#AF52DE',
  pink: '#FF2D55',
  teal: '#30B0C7',
  indigo: '#5856D6',
  cyan: '#32ADE6',
  // Neutros
  bg: '#F2F2F7',
  surface: '#FFFFFF',
  surfaceSecondary: '#F2F2F7',
  text: '#1D1D1F',
  textSecondary: '#3C3C43',
  textTertiary: '#8E8E93',
  separator: 'rgba(60,60,67,0.18)',
  // Sombras / overlay
  overlayDim: 'rgba(0,0,0,0.4)',
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  pill: 9999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const font = {
  // SF Pro nas plataformas Apple, Roboto no Android, fallback do sistema
  family: undefined, // RN herda do sistema; deixar undefined evita warning
  weights: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },
};
