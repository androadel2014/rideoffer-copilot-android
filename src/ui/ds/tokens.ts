import type { TextStyle } from 'react-native';
import type { Verdict, ZoneClass } from '../../engine/types';
import { CARD_TONES } from '../../state/verdictCard';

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
  layer1: '#0F1013',
  layer2: '#17181B',
  layer3: '#212226',
  layer4: '#2C2D32',
  hairline: 'rgba(255,255,255,0.09)',
  stroke: 'rgba(255,255,255,0.14)',

  // vc18: secondary inks lifted for daylight (contrast on layer1 ≥ 6:1 / ≥ 4.5:1).
  text: '#FFFFFF',
  text2: '#C7C9CF',
  text3: '#8E9199',
  text4: '#5F626A',

  /** Primary action: white surface, black ink. */
  primary: '#FFFFFF',
  primaryPressed: '#D9DADD',
  onPrimary: '#000000',

  /** Information / selection (never a verdict). */
  info: '#5AC8FA',
  infoSoft: 'rgba(90,200,250,0.14)',

  great: CARD_TONES.GREAT.solid,
  ok: CARD_TONES.OK.solid,
  bad: CARD_TONES.BAD.solid,
  check: CARD_TONES.CHECK.solid,

  warn: '#FFB340',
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

/** vc18: one corner set everywhere: 8 (tags) · 12 (chips, inputs) · 16 (insets, tiles, buttons) · 24 (cards). */
export const radius = { xs: 8, sm: 12, md: 16, lg: 24, xl: 24, pill: 999 };

/**
 * vc18 design pass: the verdict card's numbers, shared with the on-screen overlay
 * (OverlayController.kt: VERDICT_SP, HERO_MAX_SP, CARD_RADIUS, INSET_RADIUS, CHIP_RADIUS
 * and the colours at the top of its show()). Change one, change both.
 */
export const card = {
  surface: '#0B0C0E',
  inset: '#17181B',
  hair: 'rgba(255,255,255,0.12)',
  ink2: '#C7C9CF',
  ink3: '#8E9199',
  warn: '#FFB340',
  warnSoft: 'rgba(255,159,10,0.16)',
  noteSoft: 'rgba(255,255,255,0.08)',
  stroke: 2,
  radius: 24,
  insetRadius: 16,
  chipRadius: 12,
  padH: 20,
  /** The verdict word: always the biggest thing on the card. */
  verdictSize: 44,
  reasonSize: 15,
  ratingSize: 17,
  heroLabelSize: 11.5,
  /** Ceiling for the two hourly heroes (fit to width below this). */
  heroMax: 40,
  perMileSize: 17,
  rowLabelSize: 15,
  rowValueSize: 17,
  noteSize: 12.5,
  chipSize: 15,
};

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
  verdict: { fontFamily: NUMERIC_FAMILY, fontSize: 44, fontWeight: '700', letterSpacing: 1.8, includeFontPadding: false } as TextStyle,

  title: { fontSize: 34, fontWeight: '800', letterSpacing: -0.8, color: color.text } as TextStyle,
  heading: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3, color: color.text } as TextStyle,
  subheading: { fontSize: 17, fontWeight: '700', color: color.text } as TextStyle,
  body: { fontSize: 16, fontWeight: '400', lineHeight: 23, color: color.text2 } as TextStyle,
  bodyStrong: { fontSize: 16, fontWeight: '600', color: color.text } as TextStyle,
  caption: { fontSize: 13.5, fontWeight: '500', lineHeight: 19, color: color.text3 } as TextStyle,
  /** Dashboard-style label: small, uppercase, letter-spaced. */
  overline: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', color: color.text3 } as TextStyle,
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
  // vc18: the same fills and inks as the on-screen overlay (CARD_TONES).
  const soft = (hex: string, a: number) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const key: Verdict | 'CHECK' = v === 'GREAT' || v === 'OK' || v === 'BAD' ? v : 'CHECK';
  const t = CARD_TONES[key];
  return { solid: t.solid, onSolid: t.onSolid, soft: soft(t.solid, 0.13), word: key };
}

export function zoneTone(z: ZoneClass): string {
  return z === 'hot' ? color.zoneHot : z === 'dead' ? color.zoneDead : color.zoneNeutral;
}
