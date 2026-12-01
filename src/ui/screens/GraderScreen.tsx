import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { SAMPLE_CARDS } from '../../config/samples';
import { gradeParsed, timeIsEstimated } from '../../engine/evaluate';
import { CURRENCIES, fromUnit, getMarket, toUnit } from '../../engine/market';
import type { ParsedOffer } from '../../engine/types';
import { useStore } from '../../state/createStore';
import { appStore } from '../../state/appStore';
import { costStore, learnedBasis } from '../../state/costStore';
import { settingsStore } from '../../state/settingsStore';
import { evaluateCard, showVerdictOverlay, type Evaluation } from '../../state/watchController';
import { costCardFields } from '../../state/costCard';
import { Banner, Btn, color, font, Glyph, KV, List, NavRow, NumberRow, Page, RateTag, Section, space, Tag, TextBox, VerdictPanel } from '../ds';
import { fmtMi, fmtMin, fmtMoney, fmtRating } from '../format';
import { useNav } from '../navigation';

const blankParsed = (): ParsedOffer => ({
  platform: 'unknown',
  fare: 18,
  surge: null,
  surgeIncluded: false,
  pickupMi: 2,
  pickupMin: 6,
  tripMi: 10,
  tripMin: 22,
  totalMi: null,
  totalMin: null,
  pickupArea: null,
  dropoffArea: 'Arlington',
  riderRating: null,
  offerType: null,
  currency: null,
  distanceUnit: null,
  multiStop: false,
  stopCount: null,
  readPath: 'primary',
  fallbackFields: [],
  confidence: 1,
  rawText: '',
});

/**
 * vc15 Try the grader: the live verdict leads (it updates as you edit), the offer is
 * typed in grouped lists below, and sample offers run through the real reader.
 */
export function GraderScreen() {
  const nav = useNav();
  const settings = useStore(settingsStore, (s) => s.settings);
  const zones = useStore(settingsStore, (s) => s.zones);
  const overlayAllowed = useStore(appStore, (s) => s.overlayAllowed);
  const [p, setP] = useState<ParsedOffer>(blankParsed);
  const [sample, setSample] = useState<Evaluation | null>(null);
  const [overlayMsg, setOverlayMsg] = useState<string | null>(null);

  const home = getMarket(settings.market.home);
  const unit = home.unit;
  const sym = CURRENCIES[home.currency].symbol.trim();
  const suffixCur = !!CURRENCIES[home.currency].suffix;
  // Typed-in offers are in the home market's currency.
  const costs = useStore(costStore, (s) => s);
  const typed = useMemo(
    () => gradeParsed({ ...p, currency: home.currency }, settings, zones, learnedBasis(settings)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p, settings, zones, home.currency, costs]
  );
  const set = (patch: Partial<ParsedOffer>) => setP((x) => ({ ...x, ...patch }));
  const dist = (mi: number | null) => (mi == null ? 0 : toUnit(mi, unit));
  const cur = { prefix: suffixCur ? undefined : sym, suffix: suffixCur ? sym : undefined };

  const preview = async (ev: Evaluation) => {
    const ok = await showVerdictOverlay(ev, { top: 0.5, bottom: 0.95 });
    setOverlayMsg(ok ? 'Overlay shown on the lower half of the screen, where an offer card would be.' : 'Overlay permission is off, so nothing can be shown on top.');
  };

  return (
    <Page title="Try the grader" subtitle={`${home.name} · ${home.currency} · ${unit}`} onBack={nav.pop}>
      <Text style={font.body}>Type in an offer to see what your settings make of it. Nothing here is saved to History.</Text>

      <Result ev={typed} />
      <Btn label="Show this verdict on top of the screen" kind="secondary" icon={<Glyph.Layers size={18} />} onPress={() => void preview(typed)} style={{ marginTop: space.sm }} />
      {overlayMsg ? <Text style={[font.caption, { marginTop: space.xs }]}>{overlayMsg}</Text> : null}

      <Section title="Pay">
        <List>
          <NumberRow title="Fare" value={p.fare ?? 0} {...cur} onCommit={(n) => set({ fare: n })} />
          <NumberRow title="Separate bonus" sub="0 if none" value={p.surge ?? 0} {...cur} onCommit={(n) => set({ surge: n > 0 ? n : null })} />
        </List>
      </Section>
      <Section title="Pickup">
        <List>
          <NumberRow title="Distance" value={dist(p.pickupMi)} suffix={unit} decimals={1} onCommit={(n) => set({ pickupMi: fromUnit(n, unit) })} />
          <NumberRow title="Minutes" value={p.pickupMin ?? 0} suffix="min" decimals={0} onCommit={(n) => set({ pickupMin: n })} />
        </List>
      </Section>
      <Section title="Trip">
        <List>
          <NumberRow title="Distance" value={dist(p.tripMi)} suffix={unit} decimals={1} onCommit={(n) => set({ tripMi: fromUnit(n, unit) })} />
          <NumberRow title="Minutes" value={p.tripMin ?? 0} suffix="min" decimals={0} onCommit={(n) => set({ tripMin: n })} />
        </List>
      </Section>
      <Section title="Rider and dropoff">
        <List>
          <NumberRow title="Rider rating" sub="0 if not shown" value={p.riderRating ?? 0} suffix="★" decimals={2} onCommit={(n) => set({ riderRating: n > 0 ? Math.min(5, n) : null })} />
          <TextBox label="Dropoff area" value={p.dropoffArea ?? ''} onChangeText={(t) => set({ dropoffArea: t })} autoCapitalize="words" placeholder="e.g. Warrenton" />
        </List>
      </Section>

      <Section title="Sample offers" caption="Runs sample offer text through exactly the same reader and grader as live offers.">
        <List>
          {SAMPLE_CARDS.map((c) => (
            <NavRow
              key={c.id}
              title={c.label}
              onPress={() => {
                const ev = evaluateCard(c.text);
                setSample(ev);
                void preview(ev);
              }}
            />
          ))}
        </List>
        {!overlayAllowed ? (
          <View style={{ marginTop: space.sm }}>
            <Banner tone="warn" title="Display over other apps is off" body="Results show here, but nothing can appear on top of other apps until you turn it on." />
          </View>
        ) : null}
        {sample ? (
          <>
            <Result ev={sample} />
            <Text style={[font.overline, { marginTop: space.lg, marginBottom: space.xs, paddingHorizontal: space.xxs }]}>What was read</Text>
            <List>
              <KV k="Currency / unit" v={`${sample.parsed.currency ?? '—'} · ${sample.parsed.distanceUnit ?? '—'} → ${getMarket(sample.market).name}`} />
              <KV k="Fare" v={fmtMoney(sample.parsed.fare, sample.fmt)} />
              {sample.parsed.surge != null ? <KV k="Bonus" v={fmtMoney(sample.parsed.surge, sample.fmt)} /> : null}
              <KV k="Pickup" v={`${fmtMin(sample.parsed.pickupMin)} · ${fmtMi(sample.parsed.pickupMi, sample.fmt)}`} />
              <KV k="Trip" v={`${fmtMin(sample.parsed.tripMin)} · ${fmtMi(sample.parsed.tripMi, sample.fmt)}`} />
              <KV k="Total" v={`${fmtMin(sample.grade.totalMin)} · ${fmtMi(sample.grade.totalMi, sample.fmt)}`} />
              <KV k="Rider rating" v={sample.parsed.riderRating != null ? `★ ${fmtRating(sample.parsed.riderRating, sample.fmt)}` : 'Not shown'} />
              <KV k="Dropoff" v={sample.parsed.dropoffArea ?? 'Not read'} />
              <KV k="How it was read" v={sample.parsed.readPath === 'primary' ? 'Section by section' : 'Whole offer at once'} />
              <KV k="Confidence" v={`${Math.round(sample.parsed.confidence * 100)}%`} />
            </List>
          </>
        ) : null}
      </Section>
    </Page>
  );
}

/** The verdict for one evaluation, with how NET was reached and which car-cost rate was used. */
function Result({ ev }: { ev: Evaluation }) {
  const { grade, fmt } = ev;
  // vc14: this offer's cost split and which car-cost rate graded it.
  const cc = costCardFields(grade, ev.cost, fmt);
  return (
    <VerdictPanel
      style={{ marginTop: space.lg }}
      verdict={grade.verdict}
      netPerHour={grade.netPerHour}
      netPerMile={grade.netPerMile}
      grossPerHour={grade.gradable ? grade.grossPerHour : null}
      grossPerMile={grade.gradable ? grade.grossPerMile : null}
      hourEstimated={timeIsEstimated(ev.parsed, grade)}
      reason={grade.reason}
      fmt={fmt}
    >
      {grade.flags.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm }}>
          {grade.flags.map((f) => (
            <Tag key={f} label={f} tone={color.warn} />
          ))}
        </View>
      ) : null}
      {grade.gradable ? (
        <Text style={[font.caption, { marginTop: space.sm, color: color.text2 }]}>
          {fmtMoney(grade.total, fmt)} − {fmtMoney(grade.cost, fmt)} car cost = {fmtMoney(grade.net, fmt)} net over {fmtMi(grade.effMi, fmt)} and {fmtMin(grade.effMin)}
          {grade.penaltyApplied ? ' (with the drive back from a dead zone)' : ' (pickup + trip)'}
        </Text>
      ) : null}
      {cc.costLine ? <Text style={[font.caption, { marginTop: space.xxs, color: color.text2 }]}>This ride's cost: {cc.costLine}</Text> : null}
      <View style={{ marginTop: space.sm }}>
        <RateTag text={cc.rateBadge} source={cc.rateSource} />
      </View>
    </VerdictPanel>
  );
}
