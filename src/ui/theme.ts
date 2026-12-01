import type { TextStyle } from 'react-native';
import type { Verdict, ZoneClass } from '../engine/types';

/**
 * vc14 premium dark theme.
 *
 * - Neutral graphite, not blue-tinted: a near-black canvas, then three surface steps
 *   (surface → surfaceHi → raised). Depth comes from lightness and one hairline, never
 *   from shadows (they don't read on dark).
 * - One accent (a calm blue) for actions and selection only. Green / amber / red are
 *   reserved for GREAT / OK / BAD so they always mean the same thing.
 * - Calm type: sentence-case labels (no shouting caps), weights 400–700, tabular
 *   numbers. Numbers are the heroes; words support them.
 * - 4-pt spacing grid, generous radii, 48 dp minimum touch targets.
 */
export const colors = {
  bg: '#08090B',
  bgElevated: '#0D0F12',
  surface: '#131519',
  surfaceHi: '#191C21',
  raised: '#21252B',
  surfacePressed: '#272B32',
  border: 'rgba(255,255,255,0.06)',
  borderHi: 'rgba(255,255,255,0.10)',
  hairline: 'rgba(255,255,255,0.045)',
  /** A 1-px top highlight that makes cards read as lifted. */
  highlight: 'rgba(255,255,255,0.075)',
  text: '#F3F4F6',
  textSecondary: '#A3A8B2',
  textTertiary: '#6B717C',
  accent: '#7FA6FF',
  accentPressed: '#6A93F2',
  accentSoft: 'rgba(127,166,255,0.11)',
  accentLine: 'rgba(127,166,255,0.32)',
  accentText: '#07122B',
  great: '#3DD68C',
  greatSoft: 'rgba(61,214,140,0.10)',
  greatLine: 'rgba(61,214,140,0.32)',
  ok: '#F7C14B',
  okSoft: 'rgba(247,193,75,0.10)',
  okLine: 'rgba(247,193,75,0.32)',
  bad: '#FF6B76',
  badSoft: 'rgba(255,107,118,0.10)',
  badLine: 'rgba(255,107,118,0.32)',
  check: '#9AA3B2',
  checkSoft: 'rgba(154,163,178,0.10)',
  checkLine: 'rgba(154,163,178,0.28)',
  hot: '#FF9466',
  neutral: '#93A9D1',
  dead: '#8B8FA0',
  star: '#FFD27A',
  danger: '#FF6B76',
  white: '#FFFFFF',
  black: '#000000',
};

export const radius = { xs: 8, sm: 12, md: 16, lg: 20, xl: 28, pill: 999 };

export const space = (n: number) => n * 4;

export const type: Record<string, TextStyle> = {
  display: { fontSize: 40, fontWeight: '700', letterSpacing: -1.2, color: colors.text },
  h1: { fontSize: 30, fontWeight: '700', letterSpacing: -0.7, color: colors.text },
  h2: { fontSize: 20, fontWeight: '600', letterSpacing: -0.3, color: colors.text },
  h3: { fontSize: 17, fontWeight: '600', letterSpacing: -0.15, color: colors.text },
  body: { fontSize: 15.5, fontWeight: '400', lineHeight: 23, color: colors.textSecondary },
  bodyStrong: { fontSize: 15.5, fontWeight: '600', color: colors.text },
  small: { fontSize: 13.5, fontWeight: '400', lineHeight: 19, color: colors.textSecondary },
  tiny: { fontSize: 12, fontWeight: '500', color: colors.textTertiary },
  /** Sentence-case section/field label. */
  label: { fontSize: 13, fontWeight: '600', letterSpacing: 0.1, color: colors.textTertiary },
  number: { fontSize: 26, fontWeight: '700', letterSpacing: -0.6, color: colors.text, fontVariant: ['tabular-nums'] },
  mono: { fontFamily: 'monospace', fontSize: 13, lineHeight: 19, color: colors.textSecondary },
};

export interface VerdictPalette {
  fg: string;
  soft: string;
  line: string;
}

export function verdictColor(v: Verdict | null): VerdictPalette {
  switch (v) {
    case 'GREAT':
      return { fg: colors.great, soft: colors.greatSoft, line: colors.greatLine };
    case 'OK':
      return { fg: colors.ok, soft: colors.okSoft, line: colors.okLine };
    case 'BAD':
      return { fg: colors.bad, soft: colors.badSoft, line: colors.badLine };
    default:
      return { fg: colors.check, soft: colors.checkSoft, line: colors.checkLine };
  }
}

export function zoneColor(z: ZoneClass): string {
  return z === 'hot' ? colors.hot : z === 'dead' ? colors.dead : colors.neutral;
}
