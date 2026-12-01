import type { TextStyle } from 'react-native';
import type { Verdict, ZoneClass } from '../../engine/types';

/**
 * vc15 "Cockpit" design system: tokens.
 *
 * Built for one job: a driver reading the phone in a car mount, at arm's length, in one
 * glance, day or night.
 *
 *  - Canvas is OLED black; content sits on three graphite layers (no borders needed to
 *    read depth; a single hairline is used only inside grouped lists).
 *  - Primary actions are SOLID WHITE with black text: the highest-contrast control there
 *    is, and a colour no verdict uses. Secondary actions are graphite.
 *  - Verdict colours (green / amber / red / grey) are reserved for verdicts and nothing
 *    else, so a colour on screen always means the same thing.
 *  - Numbers use a condensed face so big figures fit more digits per line; labels use
 *    small, letter-spaced "instrument" overlines, like a car dashboard.
 *  - 4-pt grid, 56-dp default control height, 48-dp minimum touch target.
 */

export const color = {
  canvas: '#000000',
  layer1: '#0F1012',
  layer2: '#17181B',
  layer3: '#222327',
  layer4: '#2D2E33',
  hairline: 'rgba(255,255,255,0.08)',
  stroke: 'rgba(255,255,255,0.14)',

  text: '#FFFFFF',
  text2: '#B3B5BC',
  text3: '#7A7D86',
  text4: '#55585F',

  /** Primary action: white surface, black ink. */
  primary: '#FFFFFF',
  primaryPressed: '#D9DADD',
  onPrimary: '#000000',

  /** Information / selection (never a verdict). */
  info: '#5AC8FA',
  infoSoft: 'rgba(90,200,250,0.14)',

  great: '#32D74B',
  ok: '#FFD60A',
  bad: '#FF453A',
  check: '#98989F',

  warn: '#FF9F0A',
  star: '#FFCC4D',
  zoneHot: '#FF7A45',
  zoneNeutral: '#8EA2C8',
  zoneDead: '#7C7F8A',
};

export const space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  x3: 40,
  x4: 56,
  /** Horizontal page margin. */
  page: 20,
};

export const radius = { xs: 8, sm: 12, md: 18, lg: 24, xl: 32, pill: 999 };

export const size = {
  touch: 48,
  control: 56,
  controlLg: 64,
  controlXl: 88,
  tabBar: 76,
};

/** Condensed face for figures (Roboto Condensed on Android). */
export const NUMERIC_FAMILY = 'sans-serif-condensed';

const num = (fontSize: number, weight: TextStyle['fontWeight'] = '700'): TextStyle => ({
  fontFamily: NUMERIC_FAMILY,
  fontSize,
  fontWeight: weight,
  letterSpacing: -0.5,
  color: color.text,
  fontVariant: ['tabular-nums'],
  includeFontPadding: false,
});

/** The type scale. Every text in the app uses one of these. */
export const font = {
  /** Verdict-screen hero figure (NET per hour). */
  hero: num(76, '700'),
  /** Big figures on cards. */
  figure: num(48, '700'),
  figureSm: num(32, '700'),
  stat: num(26, '700'),
  statSm: num(20, '700'),
  /** Verdict word, e.g. GREAT. */
  verdict: { fontFamily: NUMERIC_FAMILY, fontSize: 30, fontWeight: '800', letterSpacing: 1.5, includeFontPadding: false } as TextStyle,

  title: { fontSize: 34, fontWeight: '800', letterSpacing: -0.8, color: color.text } as TextStyle,
  heading: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3, color: color.text } as TextStyle,
  subheading: { fontSize: 17, fontWeight: '700', color: color.text } as TextStyle,
  body: { fontSize: 16, fontWeight: '400', lineHeight: 23, color: color.text2 } as TextStyle,
  bodyStrong: { fontSize: 16, fontWeight: '600', color: color.text } as TextStyle,
  caption: { fontSize: 13.5, fontWeight: '500', lineHeight: 19, color: color.text3 } as TextStyle,
  /** Dashboard-style label: small, uppercase, letter-spaced. */
  overline: { fontSize: 12, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', color: color.text3 } as TextStyle,
  button: { fontSize: 17, fontWeight: '700', letterSpacing: 0.1 } as TextStyle,
  mono: { fontFamily: 'monospace', fontSize: 13, lineHeight: 19, color: color.text2 } as TextStyle,
};

export interface VerdictTone {
  /** The verdict colour. */
  solid: string;
  /** Ink to put on the solid colour. */
  onSolid: string;
  /** Tinted background for large areas. */
  soft: string;
  /** Word shown to the driver. */
  word: string;
}

export function verdictTone(v: Verdict | null | undefined): VerdictTone {
  switch (v) {
    case 'GREAT':
      return { solid: color.great, onSolid: '#00210A', soft: 'rgba(50,215,75,0.13)', word: 'GREAT' };
    case 'OK':
      return { solid: color.ok, onSolid: '#231C00', soft: 'rgba(255,214,10,0.12)', word: 'OK' };
    case 'BAD':
      return { solid: color.bad, onSolid: '#2A0300', soft: 'rgba(255,69,58,0.13)', word: 'BAD' };
    default:
      return { solid: color.check, onSolid: '#111114', soft: 'rgba(152,152,159,0.13)', word: 'CHECK' };
  }
}

export function zoneTone(z: ZoneClass): string {
  return z === 'hot' ? color.zoneHot : z === 'dead' ? color.zoneDead : color.zoneNeutral;
}
