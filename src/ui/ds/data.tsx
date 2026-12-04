import React, { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { formatPerHour, formatPerMile } from '../../engine/grading';
import { US_FORMAT, type MoneyFormat } from '../../engine/market';
import type { Verdict } from '../../engine/types';
import type { CardExtras } from '../../state/verdictCard';
import { card, color, font, NUMERIC_FAMILY, radius, space, verdictTone } from './tokens';

// ---------------------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------------------

/** Solid verdict tag: GREAT / OK / BAD / CHECK. */
export function VerdictTag({ verdict, size = 'md' }: { verdict: Verdict | null | undefined; size?: 'sm' | 'md' | 'lg' }) {
  const t = verdictTone(verdict);
  const fs = size === 'lg' ? 18 : size === 'sm' ? 11 : 13;
  return (
    <View style={[styles.tag, { backgroundColor: t.solid, paddingHorizontal: fs * 0.7, paddingVertical: fs * 0.28 }]}>
      <Text style={{ color: t.onSolid, fontFamily: NUMERIC_FAMILY, fontWeight: '800', fontSize: fs, letterSpacing: 1.1 }}>{t.word}</Text>
    </View>
  );
}

/**
 * The verdict block: the in-app twin of the on-screen overlay card. vc18 design pass: the
 * same rows, order, words, colours and type scale as the overlay (both come from
 * src/state/verdictCard.ts and the `card` tokens):
 *   1. Verdict band: the verdict word (the biggest element), the one-line reason under it,
 *      the rider rating at the right.
 *   2. GROSS / HOUR | NET / HOUR side by side, equally prominent (vc17 layout, approved),
 *      each with its per-mile figure beneath. "≈" marks both hourly figures when the
 *      offer's total time was not fully read.
 *   3. One separated details block: fare, total distance, total time, car cost.
 *   4. Footnote (which car-cost rate), then warnings only when one was triggered.
 */
export function VerdictPanel({
  verdict,
  netPerHour,
  netPerMile,
  grossPerHour,
  grossPerMile,
  hourEstimated,
  reason,
  meta,
  rating,
  extras,
  fmt = US_FORMAT,
  size = 'card',
  children,
  style,
}: {
  verdict: Verdict | null | undefined;
  netPerHour: number | null;
  netPerMile: number | null;
  grossPerHour?: number | null;
  grossPerMile?: number | null;
  /** vc17: the total time was not fully read (see timeIsEstimated / recordTimeEstimated). */
  hourEstimated?: boolean;
  reason?: string | null;
  /** Used only when no `extras` are given (one line of text in the details block). */
  meta?: string | null;
  rating?: string | null;
  /** vc18: details rows, warnings, notes and footnote (src/state/verdictCard.ts). */
  extras?: CardExtras | null;
  fmt?: MoneyFormat;
  size?: 'hero' | 'card' | 'compact';
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const t = verdictTone(verdict);
  // hero / card: exactly the overlay's sizes. compact: the same card, scaled down.
  const k = size === 'compact' ? 0.82 : 1;
  const maxSize = Math.round(card.heroMax * k);
  const unit = fmt.unit === 'km' ? 'km' : 'mile';
  const approx = (v: string) => (hourEstimated && v !== '—' ? `≈${v}` : v);
  const grossHour = approx(formatPerHour(grossPerHour ?? null, fmt));
  const netHour = approx(formatPerHour(netPerHour, fmt));
  // Equal prominence: ONE size for both hourly figures, the largest at which the longer of
  // the two fits its column (condensed figures are about 0.55 em per character).
  const [rowWidth, setRowWidth] = useState(0);
  const colWidth = rowWidth > 0 ? (rowWidth - space.md * 2 - 1) / 2 : 0;
  const longest = Math.max(grossHour.length, netHour.length, 1);
  const heroSize = colWidth > 0 ? Math.max(20, Math.min(maxSize, Math.floor(colWidth / (0.55 * longest)))) : maxSize;
  const details = extras?.details ?? [];
  const chips = [
    ...(extras?.warnings ?? []).slice(0, 3).map((w) => ({ text: `⚠  ${w}`, warn: true })),
    ...(extras?.notes ?? []).slice(0, 2).map((n) => ({ text: n, warn: false })),
  ];
  return (
    <View style={[styles.vp, { borderColor: t.solid }, style]}>
      <View style={[styles.vpBand, { backgroundColor: t.solid, paddingVertical: 14 * k }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[font.verdict, { color: t.onSolid, fontSize: card.verdictSize * k, lineHeight: card.verdictSize * k * 1.05 }]} numberOfLines={1}>
            {t.word}
          </Text>
          {reason ? (
            <Text style={[styles.vpReason, { color: t.onSolid, fontSize: card.reasonSize * k }]} numberOfLines={2}>
              {reason}
            </Text>
          ) : null}
        </View>
        {rating ? (
          <View style={styles.vpRating}>
            <Text style={{ color: t.onSolid, fontFamily: NUMERIC_FAMILY, fontWeight: '700', fontSize: card.ratingSize * k }}>{rating}</Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.vpBody, size === 'compact' && { paddingHorizontal: space.md }]}>
        <View style={{ flexDirection: 'row' }} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
          <Figure
            label="Gross / hour"
            value={grossHour}
            subLabel={`Gross / ${unit}`}
            sub={formatPerMile(grossPerMile ?? null, fmt)}
            size={heroSize}
          />
          <View style={styles.vpDivider} />
          <Figure label="Net / hour" value={netHour} subLabel={`Net / ${unit}`} sub={formatPerMile(netPerMile, fmt)} size={heroSize} />
        </View>
        {details.length > 0 || meta ? (
          <View style={styles.vpDetails}>
            {details.length > 0 ? (
              details.map((r, i) => (
                <View key={r.label} style={[styles.vpRow, i > 0 && styles.vpRowRule]}>
                  <View style={styles.vpRowLine}>
                    <Text style={styles.vpRowLabel} numberOfLines={1}>
                      {r.label}
                    </Text>
                    <Text style={styles.vpRowValue} numberOfLines={1}>
                      {r.value}
                    </Text>
                  </View>
                  {r.note ? (
                    <Text style={styles.vpNote} numberOfLines={2}>
                      {r.note}
                    </Text>
                  ) : null}
                </View>
              ))
            ) : (
              <Text style={[styles.vpRowLabel, { paddingVertical: 9 }]}>{meta}</Text>
            )}
          </View>
        ) : null}
        {extras?.footnote ? (
          <Text style={styles.vpFootnote} numberOfLines={2}>
            {extras.footnote}
          </Text>
        ) : null}
        {chips.map((c) => (
          <Text key={c.text} style={[styles.vpChip, c.warn ? styles.vpChipWarn : styles.vpChipNote]} numberOfLines={2}>
            {c.text}
          </Text>
        ))}
        {children}
      </View>
    </View>
  );
}

/** One hero column: overline label, the hourly figure, the per-mile figure beneath. */
function Figure({ label, value, subLabel, sub, size }: { label: string; value: string; subLabel: string; sub: string; size: number }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[font.overline, styles.vpHeroLabel]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={[styles.vpFigure, { fontSize: size, lineHeight: size * 1.12 }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        accessibilityLabel={`${label} ${value}`}
      >
        {value}
      </Text>
      {/* vc20: no "—" placeholder under a dashed figure (CHECK card), same as the overlay. */}
      {sub && sub !== '—' ? (
        <Text style={styles.vpSubValue} numberOfLines={1} accessibilityLabel={`${subLabel} ${sub}`}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Figures and stats
// ---------------------------------------------------------------------------------------

/** A label over a big figure, with an optional line under it. */
export function Metric({
  label,
  value,
  sub,
  tone,
  size = 'md',
  style,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
}) {
  const f = size === 'lg' ? font.figure : size === 'sm' ? font.statSm : font.stat;
  return (
    <View style={[{ flex: 1, minWidth: 0, gap: 2 }, style]}>
      <Text style={font.overline} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[f, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
        {value}
      </Text>
      {sub ? (
        <Text style={font.caption} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

/** Metric tiles in a row, each on its own layer-2 tile. */
export function MetricTiles({ items }: { items: Array<{ label: string; value: string; sub?: string; tone?: string }> }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.xs }}>
      {items.map((m) => (
        <View key={m.label} style={styles.tile}>
          <Metric label={m.label} value={m.value} sub={m.sub} tone={m.tone} size="sm" />
        </View>
      ))}
    </View>
  );
}

/**
 * Verdict counts as a four-column strip: offers / great / ok / bad. Each count sits over
 * a coloured bar proportional to its share, so the mix reads without numbers.
 */
export function Tally({ offers, great, ok, bad }: { offers: number; great: number; ok: number; bad: number }) {
  const sum = Math.max(1, great + ok + bad);
  const cols: Array<{ label: string; n: number; tone: string }> = [
    { label: 'Offers', n: offers, tone: color.text },
    { label: 'Great', n: great, tone: color.great },
    { label: 'OK', n: ok, tone: color.ok },
    { label: 'Bad', n: bad, tone: color.bad },
  ];
  return (
    <View>
      <View style={{ flexDirection: 'row' }}>
        {cols.map((c) => (
          <View key={c.label} style={{ flex: 1 }}>
            <Text style={[font.figureSm, { color: c.tone }]}>{c.n}</Text>
            <Text style={font.overline}>{c.label}</Text>
          </View>
        ))}
      </View>
      <View style={styles.mixBar}>
        {great + ok + bad === 0 ? (
          <View style={{ flex: 1, backgroundColor: color.layer3 }} />
        ) : (
          <>
            {great ? <View style={{ flex: great / sum, backgroundColor: color.great }} /> : null}
            {ok ? <View style={{ flex: ok / sum, backgroundColor: color.ok }} /> : null}
            {bad ? <View style={{ flex: bad / sum, backgroundColor: color.bad }} /> : null}
          </>
        )}
      </View>
    </View>
  );
}

/** Key / value row (lives inside <List>). */
export function KV({ k, v, sub, strong, tone }: { k: string; v: string; sub?: string; strong?: boolean; tone?: string }) {
  return (
    <View style={styles.kv}>
      <View style={{ flex: 1, minWidth: 90, paddingRight: space.xs }}>
        <Text style={[font.body, { color: strong ? color.text : color.text2 }, strong && { fontWeight: '700' }]}>{k}</Text>
        {sub ? <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      <Text
        style={[
          { color: tone ?? color.text, fontFamily: NUMERIC_FAMILY, fontSize: strong ? 22 : 18, fontWeight: '700', textAlign: 'right', flexShrink: 1, fontVariant: ['tabular-nums'] },
        ]}
        selectable
      >
        {v}
      </Text>
    </View>
  );
}

/** Neutral pill: flags, small facts. */
export function Tag({ label, tone, leading }: { label: string; tone?: string; leading?: string }) {
  return (
    <View style={styles.pill}>
      {leading ? <Text style={{ color: tone ?? color.text2, fontSize: 13, fontWeight: '700' }}>{leading}</Text> : null}
      <Text style={[styles.pillText, tone ? { color: tone } : null]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Which car-cost rate graded an offer: green = real, blue = partly real, grey = default. */
export function RateTag({ text, source }: { text: string; source: 'real' | 'partial' | 'default' }) {
  const dot = source === 'real' ? color.great : source === 'partial' ? color.info : color.text3;
  return (
    <View style={styles.rateTag}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
      <Text style={[font.caption, { color: color.text2, flexShrink: 1 }]} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

/** Pickup / trip / dead-zone return as one proportional bar with a legend. */
export function DistanceBar({ pickup, trip, extra }: { pickup: number | null; trip: number | null; extra?: number | null }) {
  const p = Math.max(0, pickup ?? 0);
  const t = Math.max(0, trip ?? 0);
  const e = Math.max(0, extra ?? 0);
  const sum = p + t + e;
  if (!(sum > 0)) return null;
  const seg = (n: number) => ({ flex: Math.max(n / sum, n > 0 ? 0.04 : 0) });
  return (
    <View>
      <View style={styles.distBar}>
        {p > 0 ? <View style={[seg(p), { backgroundColor: color.info }]} /> : null}
        {t > 0 ? <View style={[seg(t), { backgroundColor: color.text }]} /> : null}
        {e > 0 ? <View style={[seg(e), { backgroundColor: color.zoneDead }]} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.xs }}>
        <Legend tone={color.info} label="Pickup" />
        <Legend tone={color.text} label="Trip" />
        {e > 0 ? <Legend tone={color.zoneDead} label="Return from dead zone" /> : null}
      </View>
    </View>
  );
}

export function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: tone }} />
      <Text style={font.caption}>{label}</Text>
    </View>
  );
}

/** Five stars filled to the rating (nearest half), plus the number. */
export function Stars({ rating, label, size = 20 }: { rating: number | null; label?: string; size?: number }) {
  if (rating == null) return <Text style={font.bodyStrong}>Not shown</Text>;
  const halves = Math.round(Math.max(0, Math.min(5, rating)) * 2);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      <View style={{ flexDirection: 'row', gap: 2 }}>
        {[0, 1, 2, 3, 4].map((i) => {
          const fill = halves >= (i + 1) * 2 ? 1 : halves === i * 2 + 1 ? 0.5 : 0;
          return (
            <View key={i} style={{ width: size, height: size }}>
              <Text style={{ position: 'absolute', color: color.layer4, fontSize: size, lineHeight: size + 2 }}>★</Text>
              {fill > 0 ? (
                <View style={{ position: 'absolute', width: size * fill, height: size + 2, overflow: 'hidden' }}>
                  <Text style={{ color: color.star, fontSize: size, lineHeight: size + 2 }}>★</Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <Text style={font.statSm}>{label ?? rating.toFixed(2)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { borderRadius: radius.xs, alignSelf: 'flex-start' },
  vp: { borderRadius: card.radius, overflow: 'hidden', backgroundColor: card.surface, borderWidth: card.stroke },
  vpBand: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: card.padH, gap: space.sm },
  vpReason: { fontSize: card.reasonSize, fontWeight: '700', opacity: 0.84, marginTop: 4, lineHeight: 20 },
  vpRating: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(0,0,0,0.16)' },
  vpBody: { paddingHorizontal: card.padH, paddingTop: space.md, paddingBottom: 18 },
  vpDivider: { width: 1, backgroundColor: card.hair, marginHorizontal: space.md },
  vpHeroLabel: { fontSize: card.heroLabelSize, color: card.ink3 },
  vpFigure: { fontFamily: NUMERIC_FAMILY, fontWeight: '700', color: color.text, letterSpacing: -0.5, fontVariant: ['tabular-nums'], includeFontPadding: false, marginTop: 2 },
  vpSubValue: { fontFamily: NUMERIC_FAMILY, fontSize: card.perMileSize, fontWeight: '700', color: card.ink2, fontVariant: ['tabular-nums'], marginTop: 4 },
  vpDetails: { marginTop: space.md, backgroundColor: card.inset, borderRadius: card.insetRadius, paddingHorizontal: space.md, paddingVertical: 4 },
  vpRow: { paddingVertical: 9 },
  vpRowRule: { borderTopWidth: 1, borderTopColor: card.hair },
  vpRowLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  vpRowLabel: { flex: 1, fontSize: card.rowLabelSize, fontWeight: '500', color: card.ink2 },
  vpRowValue: { fontFamily: NUMERIC_FAMILY, fontSize: card.rowValueSize, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  vpNote: { fontSize: card.noteSize, fontWeight: '500', color: card.ink3, marginTop: 3, lineHeight: 17 },
  vpFootnote: { fontSize: card.noteSize, fontWeight: '500', color: card.ink3, marginTop: space.xs, paddingHorizontal: 4, lineHeight: 17 },
  vpChip: { marginTop: 10, borderRadius: card.chipRadius, paddingHorizontal: 14, paddingVertical: 9, fontWeight: '700', overflow: 'hidden' },
  vpChipWarn: { backgroundColor: card.warnSoft, color: card.warn, fontSize: card.chipSize },
  vpChipNote: { backgroundColor: card.noteSoft, color: card.ink2, fontSize: 14 },
  tile: { flex: 1, minWidth: 0, backgroundColor: color.layer1, borderRadius: radius.md, padding: space.md },
  mixBar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', marginTop: space.md, gap: 2 },
  kv: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 56, paddingVertical: space.sm, paddingHorizontal: space.lg },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, backgroundColor: color.layer3, paddingHorizontal: space.sm, paddingVertical: 6, alignSelf: 'flex-start' },
  pillText: { color: color.text, fontSize: 13.5, fontWeight: '600' },
  rateTag: { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start', borderRadius: radius.sm, backgroundColor: color.layer2, paddingHorizontal: space.sm, paddingVertical: space.xs },
  distBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 3 },
});
