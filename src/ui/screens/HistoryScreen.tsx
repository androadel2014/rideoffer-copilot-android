import React, { useEffect, useMemo, useState } from 'react';
import { displayPerHour } from '../../state/verdictCard';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { latestSession, listOffers, listWaits } from '../../db/database';
import { formatFor, recordFormat } from '../../engine/market';
import { computeTotals, type OfferRecord, type WaitRow } from '../../engine/records';
import { exportHistory, type ExportKind } from '../../export/exporter';
import { useStore } from '../../state/createStore';
import { appStore } from '../../state/appStore';
import { settingsStore } from '../../state/settingsStore';
import {
  Banner,
  color,
  Empty,
  font,
  Glyph,
  List,
  Metric,
  NavRow,
  NUMERIC_FAMILY,
  Page,
  Panel,
  radius,
  Section,
  Segment,
  space,
  Tally,
  verdictTone,
  zoneTone,
} from '../ds';
import { fmtDay, fmtDuration, fmtMi, fmtMoney, fmtPerHour, fmtPerMile, fmtRating, fmtTime, platformLabel, startOfToday } from '../format';
import { useNav } from '../navigation';

type Range = 'today' | 'session' | 'all';
type View_ = 'offers' | 'waits';

const MAX_ROWS = 300;

/**
 * vc15 History: a dashboard (average net per hour leads), the verdict mix, then the
 * offers as day-grouped "tickets" with the net figures first, then export.
 */
export function HistoryScreen() {
  const nav = useNav();
  const version = useStore(appStore, (s) => s.historyVersion);
  const liveSession = useStore(appStore, (s) => s.sessionId);
  const home = useStore(settingsStore, (s) => s.settings.market.home);
  const hf = formatFor(home);
  const [range, setRange] = useState<Range>('today');
  const [view, setView] = useState<View_>('offers');
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [waits, setWaits] = useState<WaitRow[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportMsg, setExportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState<ExportKind | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let q: { sinceTs?: number; sessionId?: number } = {};
        let sid: number | null = null;
        if (range === 'today') q = { sinceTs: startOfToday() };
        if (range === 'session') {
          sid = liveSession ?? (await latestSession())?.id ?? null;
          q = { sessionId: sid ?? -1 };
        }
        const [o, w] = await Promise.all([listOffers(q), listWaits(q)]);
        if (!alive) return;
        setOffers(o);
        setWaits(w);
        setSessionId(sid);
      } catch {
        if (alive) {
          setOffers([]);
          setWaits([]);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [range, version, liveSession]);

  // Money averages only make sense in one currency: total the home currency's offers.
  const homeOffers = useMemo(() => offers.filter((o) => recordFormat(o).currency === hf.currency), [offers, hf.currency]);
  const otherCurrency = offers.length - homeOffers.length;
  const totals = useMemo(() => {
    const t = computeTotals(homeOffers, waits);
    const all = computeTotals(offers, waits);
    return { ...t, offers: all.offers, great: all.great, ok: all.ok, bad: all.bad, unreadable: all.unreadable };
  }, [homeOffers, offers, waits]);
  const rangeQuery = range === 'today' ? { sinceTs: startOfToday() } : range === 'session' ? { sessionId: sessionId ?? -1 } : {};

  const doExport = async (kind: ExportKind) => {
    setExporting(kind);
    setExportMsg(null);
    const r = await exportHistory(kind, rangeQuery);
    setExporting(null);
    setExportMsg({ ok: r.ok, text: r.message });
  };

  const empty = !loading && offers.length === 0 && waits.length === 0;
  const rangeWord = range === 'today' ? 'today' : range === 'session' ? 'last session' : 'all time';

  return (
    <Page eyebrow="Every offer, graded" title="History">
      <Segment
        options={[
          { value: 'today', label: 'Today' },
          { value: 'session', label: 'Last session' },
          { value: 'all', label: 'All time' },
        ]}
        value={range}
        onChange={setRange}
      />

      {empty ? (
        <Empty
          glyph={<Glyph.Bars size={30} tint={color.text3} />}
          title={range === 'session' ? 'No session yet' : range === 'today' ? 'No offers today' : 'No history yet'}
          body="While you're watching, every offer is saved here with its verdict, what it paid and the text that was read. The wait between offers is saved too."
        />
      ) : (
        <>
          <Panel pad="lg" style={{ marginTop: space.md }}>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Metric label="Average net per hour" value={fmtPerHour(totals.avgNetPerHour, hf)} size="lg" style={{ flex: 1.3 }} />
              <Metric label={`Net per ${hf.unit === 'km' ? 'km' : 'mile'}`} value={fmtPerMile(totals.avgNetPerMile, hf)} size="md" style={{ justifyContent: 'flex-end' }} />
            </View>
            <View style={styles.rule} />
            <Tally offers={totals.offers} great={totals.great} ok={totals.ok} bad={totals.bad} />
            <View style={styles.rule} />
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <Metric
                label="Total offered"
                value={fmtMoney(totals.sumFares, hf)}
                sub={otherCurrency ? `${hf.currency} only · ${otherCurrency} in other currencies` : 'All offers added up'}
                size="sm"
              />
              <Metric
                label="Time waiting"
                value={fmtDuration(totals.waitSec)}
                sub={totals.avgWaitSec != null ? `About ${fmtDuration(totals.avgWaitSec)} per offer` : undefined}
                size="sm"
              />
            </View>
          </Panel>

          <Segment
            style={{ marginTop: space.xl }}
            options={[
              { value: 'offers', label: `Offers (${offers.length})` },
              { value: 'waits', label: `Waiting (${waits.length})` },
            ]}
            value={view}
            onChange={setView}
          />

          {view === 'offers' ? (
            offers.length === 0 ? (
              <Text style={[font.body, { marginTop: space.md }]}>No offers in this range.</Text>
            ) : (
              <View style={{ marginTop: space.xs }}>
                {offers.slice(0, MAX_ROWS).map((o, i) => (
                  <React.Fragment key={o.id}>
                    {i === 0 || fmtDay(offers[i - 1].ts) !== fmtDay(o.ts) ? <Text style={[font.overline, styles.dayHead]}>{fmtDay(o.ts)}</Text> : null}
                    <OfferTicket o={o} onPress={() => nav.push({ name: 'offer', id: o.id })} />
                  </React.Fragment>
                ))}
                {offers.length > MAX_ROWS ? <Text style={[font.caption, { marginTop: space.sm }]}>Showing the latest {MAX_ROWS}. Export to get them all.</Text> : null}
              </View>
            )
          ) : waits.length === 0 ? (
            <Text style={[font.body, { marginTop: space.md }]}>No waiting time saved for this range.</Text>
          ) : (
            <List style={{ marginTop: space.md }}>
              {waits.slice(0, MAX_ROWS).map((w) => (
                <View key={w.id} style={styles.waitRow}>
                  <Text style={[font.statSm, { minWidth: 76 }]}>{fmtDuration(w.durationSec)}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={font.bodyStrong} numberOfLines={1}>
                      {w.zoneText ?? 'Location not known (went online)'}
                    </Text>
                    <Text style={font.caption}>
                      {fmtDay(w.startTs)} {fmtTime(w.startTs)} · {endedByLabel(w.endedBy)}
                    </Text>
                  </View>
                </View>
              ))}
            </List>
          )}
        </>
      )}

      <Section title="Export" caption={`Saves ${rangeWord} to a file. You choose where it goes. Rider names are never included.`}>
        <List>
          <NavRow title="Offers" sub="Spreadsheet (CSV)" value={exporting === 'offers_csv' ? 'Saving…' : undefined} onPress={exporting === 'offers_csv' ? undefined : () => void doExport('offers_csv')} />
          <NavRow title="Waiting times" sub="Spreadsheet (CSV)" value={exporting === 'waits_csv' ? 'Saving…' : undefined} onPress={exporting === 'waits_csv' ? undefined : () => void doExport('waits_csv')} />
          <NavRow title="Everything" sub="JSON" value={exporting === 'all_json' ? 'Saving…' : undefined} onPress={exporting === 'all_json' ? undefined : () => void doExport('all_json')} />
        </List>
        {exportMsg ? (
          <View style={{ marginTop: space.sm }}>
            <Banner tone={exportMsg.ok ? 'good' : 'warn'} title={exportMsg.text} />
          </View>
        ) : null}
      </Section>
    </Page>
  );
}

function endedByLabel(e: WaitRow['endedBy']) {
  return e === 'offer' ? 'An offer came in' : e === 'trip_started' ? 'Trip started' : 'Stopped watching';
}

/** One offer: verdict strip, net figures first, then pay, distance, rating and dropoff. */
function OfferTicket({ o, onPress }: { o: OfferRecord; onPress: () => void }) {
  const f = recordFormat(o);
  const t = verdictTone(o.verdict);
  const totalMi = o.totalMi ?? (o.tripMi != null ? (o.pickupMi ?? 0) + o.tripMi : null);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${o.verdict ?? 'Check'} offer, ${fmtMoney(o.total ?? o.fare, f)}, net ${fmtPerHour(displayPerHour(o.netPerHour, o.net, o.effMin), f)}. Open details`}
      style={({ pressed }) => [styles.ticket, pressed && { backgroundColor: color.layer2 }]}
    >
      <View style={[styles.strip, { backgroundColor: t.solid }]} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
          <Text style={[styles.net, { color: color.text }]}>{fmtPerHour(displayPerHour(o.netPerHour, o.net, o.effMin), f)}</Text>
          <Text style={[styles.netSm]}>{fmtPerMile(o.netPerMile, f)}</Text>
        </View>
        <Text style={font.caption} numberOfLines={1}>
          <Text style={{ color: t.solid, fontWeight: '800', letterSpacing: 0.8 }}>{t.word}</Text>
          {`  ${fmtTime(o.ts)} · ${platformLabel(o.platform)}${o.offerType ? ` · ${o.offerType}` : ''}`}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: zoneTone(o.zoneClass) }} />
          <Text style={[font.caption, { flex: 1, color: color.text2 }]} numberOfLines={1}>
            {o.dropoffArea ?? 'Dropoff not read'}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={styles.fare}>{fmtMoney(o.total ?? o.fare, f)}</Text>
        <Text style={font.caption}>
          {totalMi != null ? fmtMi(totalMi, f) : ''}
          {o.riderRating != null ? `  ★ ${fmtRating(o.riderRating, f)}` : ''}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginVertical: space.lg },
  dayHead: { marginTop: space.lg, marginBottom: space.xs, paddingHorizontal: space.xxs },
  ticket: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.layer1,
    borderRadius: radius.md,
    paddingVertical: space.md,
    paddingRight: space.md,
    paddingLeft: space.lg,
    marginBottom: space.xs,
    gap: space.sm,
    minHeight: 92,
    overflow: 'hidden',
  },
  strip: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 6 },
  net: { fontFamily: NUMERIC_FAMILY, fontSize: 30, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  netSm: { fontFamily: NUMERIC_FAMILY, fontSize: 19, fontWeight: '700', color: color.text2, fontVariant: ['tabular-nums'] },
  fare: { fontFamily: NUMERIC_FAMILY, fontSize: 20, fontWeight: '700', color: color.text, fontVariant: ['tabular-nums'] },
  waitRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingVertical: space.sm, paddingHorizontal: space.lg },
});
