import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { deleteOffer, getOffer } from '../../db/database';
import { recordTimeEstimated } from '../../engine/evaluate';
import { formatPerDistance, getMarket, recordFormat } from '../../engine/market';
import type { OfferRecord } from '../../engine/records';
import { bumpHistory } from '../../state/appStore';
import { displayPerHour, extrasFromRecord } from '../../state/verdictCard';
import {
  Btn,
  color,
  DistanceBar,
  Empty,
  font,
  KV,
  List,
  NUMERIC_FAMILY,
  Page,
  Panel,
  radius,
  Section,
  space,
  Stars,
  Tag,
  VerdictPanel,
  zoneTone,
} from '../ds';
import { fmtDay, fmtMi, fmtMin, fmtMoney, fmtPerHour, fmtPerMile, fmtRating, fmtTime, platformLabel } from '../format';
import { useNav } from '../navigation';

const FIELD_LABELS: Record<string, string> = {
  fare: 'Fare',
  surge: 'Bonus',
  pickupMi: 'Pickup distance',
  pickupMin: 'Pickup time',
  tripMi: 'Trip distance',
  tripMin: 'Trip time',
  totalMi: 'Total distance',
  totalMin: 'Total time',
  pickupArea: 'Pickup area',
  dropoffArea: 'Dropoff area',
  riderRating: 'Rider rating',
  offerType: 'Ride type',
};

const legSum = (a: number | null | undefined, b: number | null | undefined) => (b == null ? null : (a ?? 0) + b);

/**
 * vc15 Offer detail: hero verdict → "pay − car cost = net" receipt → trip legs →
 * rider → ride → places → how well it was read.
 */
export function OfferDetailScreen({ id }: { id: number }) {
  const nav = useNav();
  const [o, setO] = useState<OfferRecord | null | undefined>(undefined);

  useEffect(() => {
    getOffer(id).then(setO, () => setO(null));
  }, [id]);

  if (o === undefined) return <Page title="Offer" onBack={nav.pop}>{null}</Page>;
  if (o === null) {
    return (
      <Page title="Offer" onBack={nav.pop}>
        <Empty title="Offer not found" body="It may have been deleted." />
      </Page>
    );
  }

  const f = recordFormat(o);
  const unitWord = f.unit === 'km' ? 'km' : 'mile';
  // Old records (before v11) have no stored total: pickup + trip.
  const totalMi = o.totalMi ?? legSum(o.pickupMi, o.tripMi);
  const totalMin = o.totalMin ?? legSum(o.pickupMin, o.tripMin);
  const returnMi = o.zoneClass === 'dead' && o.effMi != null && totalMi != null ? Math.max(0, o.effMi - totalMi) : null;
  const returnMin = o.zoneClass === 'dead' && o.effMin != null && totalMin != null ? Math.max(0, o.effMin - totalMin) : null;
  // The cost per mile that was actually used when this offer was graded.
  const costPerMile = o.cost != null && o.effMi ? o.cost / o.effMi : null;
  const hasBonus = o.surge != null && o.surge > 0;

  const confirmDelete = () =>
    Alert.alert('Delete this offer?', 'It will be removed from History and exports. This cannot be undone.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteOffer(o.id);
          bumpHistory();
          nav.pop();
        },
      },
    ]);

  return (
    <Page
      title="Offer"
      subtitle={`${fmtDay(o.ts)} · ${fmtTime(o.ts)} · ${platformLabel(o.platform)}${o.offerType ? ` · ${o.offerType}` : ''}`}
      onBack={nav.pop}
    >
      <VerdictPanel
        size="hero"
        verdict={o.verdict}
        netPerHour={displayPerHour(o.netPerHour, o.net, o.effMin)}
        netPerMile={o.netPerMile}
        grossPerHour={displayPerHour(o.grossPerHour, o.total, o.effMin)}
        grossPerMile={o.grossPerMile}
        hourEstimated={recordTimeEstimated(o)}
        reason={o.reason}
        rating={o.riderRating != null ? `★ ${fmtRating(o.riderRating, f)}` : null}
        // vc18: the same card the overlay showed (details, warnings in the card).
        extras={extrasFromRecord(o, recordTimeEstimated(o), f)}
        fmt={f}
      />

      {/* Pay − car cost = net, as a receipt */}
      <Section title="How the net was worked out">
        <Panel pad="lg">
          <ReceiptLine label="Fare shown" value={fmtMoney(o.fare, f)} />
          {hasBonus ? (
            <ReceiptLine
              label="Bonus / surge"
              sub={o.surgeIncluded ? 'Already included in the fare' : 'Shown separately on the card'}
              value={`${o.surgeIncluded ? '' : '+'}${fmtMoney(o.surge, f)}`}
              tone={color.great}
            />
          ) : null}
          <ReceiptLine label="Total pay used for grading" value={fmtMoney(o.total, f)} strong />
          <ReceiptLine
            label="Car cost"
            sub={costPerMile != null && o.effMi != null ? `${fmtMi(o.effMi, f)} × ${formatPerDistance(costPerMile, f)} (the rate in use when this offer came in)` : undefined}
            value={o.cost != null ? `−${fmtMoney(o.cost, f)}` : '—'}
          />
          <View style={styles.receiptRule} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            <Text style={[font.overline, { flex: 1, color: color.text }]}>Net (what you keep)</Text>
            <Text style={font.figure}>{fmtMoney(o.net, f)}</Text>
          </View>
        </Panel>
        <List style={{ marginTop: space.xs }}>
          <KV k="Net per hour" v={fmtPerHour(displayPerHour(o.netPerHour, o.net, o.effMin), f)} />
          <KV k={`Net per ${unitWord}`} v={fmtPerMile(o.netPerMile, f)} />
          <KV k="Gross per hour (before car cost)" v={fmtPerHour(displayPerHour(o.grossPerHour, o.total, o.effMin), f)} tone={color.text2} />
          <KV k={`Gross per ${unitWord} (before car cost)`} v={fmtPerMile(o.grossPerMile, f)} tone={color.text2} />
        </List>
      </Section>

      <Section title="Distance and time">
        <Panel pad="lg">
          <View style={{ flexDirection: 'row', gap: space.md, marginBottom: space.lg }}>
            <BigFact label="Total distance" value={fmtMi(totalMi, f)} />
            <BigFact label="Total time" value={fmtMin(totalMin)} />
          </View>
          <DistanceBar pickup={o.pickupMi} trip={o.tripMi} extra={returnMi} />
        </Panel>
        <List style={{ marginTop: space.xs }}>
          <Leg label="Pickup" sub="Driving to the rider (unpaid)" dist={fmtMi(o.pickupMi, f)} time={fmtMin(o.pickupMin)} tone={color.info} />
          <Leg label="Trip" sub="Rider on board" dist={fmtMi(o.tripMi, f)} time={fmtMin(o.tripMin)} tone={color.text} />
          <Leg label="Total" sub="All the numbers use this" dist={fmtMi(totalMi, f)} time={fmtMin(totalMin)} strong />
          {returnMi != null ? (
            <Leg label="Dead-zone return" sub="Drive back, added by your zone settings" dist={`+${fmtMi(returnMi, f)}`} time={`+${fmtMin(returnMin)}`} tone={color.zoneDead} />
          ) : null}
          {returnMi != null ? <Leg label="Graded on" sub="Total + return" dist={fmtMi(o.effMi, f)} time={fmtMin(o.effMin)} strong /> : null}
        </List>
      </Section>

      <Section title="Rider">
        <Panel pad="lg">
          <Stars rating={o.riderRating} label={o.riderRating != null ? fmtRating(o.riderRating, f) : undefined} size={24} />
          <Text style={[font.caption, { marginTop: space.sm }]}>Rider names are never read into History, exports or sync.</Text>
        </Panel>
      </Section>

      <Section title="Ride">
        <List>
          <KV k="App" v={platformLabel(o.platform)} />
          <KV k="Ride type" v={o.offerType ?? 'Not shown'} />
          <KV k="Multiple stops" v={o.multiStop ? 'Yes' : 'No'} />
          <KV k="Market" sub={`${f.currency} · ${f.unit === 'km' ? 'kilometres' : 'miles'}`} v={o.market ? getMarket(o.market).name : 'United States'} />
        </List>
      </Section>

      <Section title="Places (as shown on the offer)">
        <List>
          <KV k="Pickup area" v={o.pickupArea ?? 'Not read'} />
          <KV k="Dropoff area" v={o.dropoffArea ?? 'Not read'} />
          <View style={styles.zoneRow}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: zoneTone(o.zoneClass) }} />
            <Text style={font.bodyStrong}>
              {o.zoneClass === 'hot' ? 'Hot zone' : o.zoneClass === 'dead' ? 'Dead zone' : 'Neutral zone'}
              {o.zoneKeyword ? ` (matched "${o.zoneKeyword}")` : ''}
            </Text>
          </View>
        </List>
      </Section>

      <Section title="How well the offer was read">
        <List>
          <KV k="Confidence" v={`${Math.round(o.confidence * 100)}%`} />
          <KV k="How it was read" v={o.readPath === 'primary' ? 'Section by section' : 'Whole offer at once'} />
          {o.fallbackFields.length ? <KV k="Read from the whole offer" v={o.fallbackFields.map((x) => FIELD_LABELS[x] ?? x).join(', ')} /> : null}
        </List>
        <Text style={[font.overline, { marginTop: space.lg, marginBottom: space.xs, paddingHorizontal: space.xxs }]}>Text read from the offer</Text>
        <View style={styles.raw}>
          <Text selectable style={font.mono}>
            {o.rawText || '(empty)'}
          </Text>
        </View>
        <Text style={[font.caption, { marginTop: space.xs, paddingHorizontal: space.xxs }]}>Rider names are removed before saving and appear as [rider].</Text>
      </Section>

      <Btn label="Delete this offer" kind="danger" onPress={confirmDelete} style={{ marginTop: space.x3 }} />
    </Page>
  );
}

function ReceiptLine({ label, sub, value, strong, tone }: { label: string; sub?: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <View style={styles.receiptLine}>
      <View style={{ flex: 1, paddingRight: space.sm }}>
        <Text style={[font.body, strong ? { color: color.text, fontWeight: '700' } : null]}>{label}</Text>
        {sub ? <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      <Text style={[styles.receiptValue, strong && { fontSize: 24 }, tone ? { color: tone } : null]}>{value}</Text>
    </View>
  );
}

function BigFact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={font.overline}>{label}</Text>
      <Text style={[font.figureSm, { marginTop: 2 }]}>{value}</Text>
    </View>
  );
}

function Leg({ label, sub, dist, time, tone, strong }: { label: string; sub: string; dist: string; time: string; tone?: string; strong?: boolean }) {
  return (
    <View style={styles.leg}>
      <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: tone ?? 'transparent' }} />
      <View style={{ flex: 1 }}>
        <Text style={[font.bodyStrong, strong && { fontSize: 17 }]}>{label}</Text>
        <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[strong ? font.stat : font.statSm]}>{dist}</Text>
        <Text style={[font.caption, { fontVariant: ['tabular-nums'] }]}>{time}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.md },
  receiptLine: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingVertical: space.xs },
  receiptValue: { fontFamily: NUMERIC_FAMILY, fontSize: 19, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  receiptRule: { height: 2, backgroundColor: color.stroke, marginVertical: space.sm, borderRadius: 1 },
  leg: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 64, paddingVertical: space.sm, paddingHorizontal: space.lg },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 56, paddingHorizontal: space.lg },
  raw: { backgroundColor: color.layer1, borderRadius: radius.md, padding: space.md },
});
