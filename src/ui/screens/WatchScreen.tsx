import { ScreenWatcher } from '../../../modules/screen-watcher';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { recordTimeEstimated } from '../../engine/evaluate';
import { formatFor, getMarket, recordFormat } from '../../engine/market';
import { useStore } from '../../state/createStore';
import { appStore } from '../../state/appStore';
import { costStore, learnedBasis } from '../../state/costStore';
import { rateText } from '../../state/costCard';
import { displayPerHour, extrasFromRecord } from '../../state/verdictCard';
import { settingsStore } from '../../state/settingsStore';
import { refreshOverlayPermission, startWatching, stopWatching } from '../../state/watchController';
import {
  Banner,
  Btn,
  Chevron,
  color,
  font,
  Glyph,
  GlyphTile,
  List,
  NavRow,
  Page,
  Panel,
  Section,
  StatusLamp,
  Steps,
  Tally,
  TextAction,
  VerdictPanel,
  radius,
  space,
} from '../ds';
import { fmtClock, fmtMi, fmtMin, fmtMoney, fmtRating, fmtTime, platformLabel } from '../format';
import { useNav, type PermissionKind } from '../navigation';

/**
 * vc15 Watch: the driver's cockpit.
 *   1. Control module: one huge Start button with a readiness checklist, or, while
 *      watching, a live wait clock with Stop.
 *   2. Latest verdict, at hero size (the in-app twin of the overlay card).
 *   3. Session tally.
 *   4. How it works (only when not watching).
 */
export function WatchScreen() {
  const nav = useNav();
  const status = useStore(appStore, (s) => s.watchStatus);
  const stats = useStore(appStore, (s) => s.stats);
  const lastOffer = useStore(appStore, (s) => s.lastOffer);
  const waitStartedAt = useStore(appStore, (s) => s.waitStartedAt);
  const sessionStartedAt = useStore(appStore, (s) => s.sessionStartedAt);
  const overlayAllowed = useStore(appStore, (s) => s.overlayAllowed);
  const usageAccess = useStore(appStore, (s) => s.usageAccess);
  const stopNotice = useStore(appStore, (s) => s.stopNotice);
  const keyRejected = useStore(appStore, (s) => s.sync.keyRejected);
  const syncEnabled = useStore(settingsStore, (s) => s.settings.sync.enabled);
  const home = useStore(settingsStore, (s) => s.settings.market.home);
  const watching = status === 'watching';
  const now = useTicker(watching);
  const market = getMarket(home);
  // vc14: which car-cost rate offers are graded with right now.
  const settings = useStore(settingsStore, (s) => s.settings);
  const costs = useStore(costStore, (s) => s);
  const basis = useMemo(() => learnedBasis(settings), [settings, costs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Start Watching flow: step 1 is "Display over other apps" (if not yet allowed),
  // step 2 is Android's screen-capture prompt.
  const onStart = async () => {
    if (!refreshOverlayPermission()) {
      nav.push({ name: 'permission', kind: 'overlay_needed' });
      return;
    }
    await begin(nav.push);
  };

  const lf = lastOffer ? recordFormat(lastOffer) : null;

  return (
    <Page eyebrow="RideOffer Copilot" title={watching ? 'Watching' : 'Ready to drive'} trailing={<StatusLamp live={watching} />}>
      {stopNotice && !watching ? (
        <View style={{ marginBottom: space.md }}>
          <Banner tone="warn" title="Watching stopped" body={stopNotice}>
            <TextAction label="Dismiss" onPress={() => appStore.set({ stopNotice: null })} />
          </Banner>
        </View>
      ) : null}

      {watching ? (
        <Panel pad="lg" style={styles.live}>
          <Text style={font.overline}>{waitStartedAt ? 'Waiting for the next offer' : 'Offer open or on a trip'}</Text>
          <Text style={[font.hero, { marginTop: space.xxs }]} accessibilityLabel={waitStartedAt ? `Waiting ${fmtClock((now - waitStartedAt) / 1000)}` : 'No wait running'}>
            {waitStartedAt ? fmtClock((now - waitStartedAt) / 1000) : '—'}
          </Text>
          <View style={styles.liveMeta}>
            <View style={{ flex: 1 }}>
              <Text style={font.overline}>Time online</Text>
              <Text style={[font.stat, { marginTop: 2 }]}>{sessionStartedAt ? fmtClock((now - sessionStartedAt) / 1000) : '—'}</Text>
            </View>
            <View style={{ flex: 1.4 }}>
              <Text style={[font.caption, { color: color.text2 }]}>Switch to Uber Driver or Lyft Driver. Each verdict appears right on top of the offer.</Text>
            </View>
          </View>
          <Btn
            label="Stop Watching"
            sub="Stops reading your screen"
            kind="stop"
            size="lg"
            icon={<Glyph.Stop size={16} />}
            onPress={() => void stopWatching()}
            style={{ marginTop: space.lg }}
          />
        </Panel>
      ) : (
        <View>
          <Btn
            label="Start Watching"
            sub="Tap before you go online"
            kind="go"
            size="xl"
            icon={<Glyph.Play size={22} />}
            loading={status === 'requesting'}
            onPress={() => void onStart()}
          />
          <List style={{ marginTop: space.sm }}>
            <ReadyRow
              ok={overlayAllowed}
              title="Verdict on top of offers"
              sub={overlayAllowed ? 'Display over other apps is on' : 'Needs one permission · tap to set up'}
              onPress={overlayAllowed ? undefined : () => nav.push({ name: 'permission', kind: 'overlay_needed' })}
            />
            <ReadyRow
              ok={usageAccess}
              title="Reads only Uber and Lyft"
              sub={usageAccess ? 'Usage access is on' : 'Turn on Usage access · no verdicts until it is on'}
              onPress={usageAccess ? undefined : () => void ScreenWatcher.openUsageAccessSettings()}
            />
            <ReadyRow ok title="Screen capture" sub="Android asks each time you start" />
            <ReadyRow
              ok
              title={market.name}
              sub={`${market.currency} · ${market.unit === 'km' ? 'kilometres' : 'miles'} · change in Settings`}
              onPress={() => nav.setTab('settings')}
            />
            <ReadyRow
              ok
              title={basis.source === 'default' ? `Car cost: default ${rateText(basis, formatFor(home))}` : `Car cost: your rate ${rateText(basis, formatFor(home))}`}
              sub={basis.source === 'default' ? 'Log your days in My car to use your real cost' : `Learned from ${basis.loggedDays} logged day${basis.loggedDays === 1 ? '' : 's'} in My car`}
              onPress={() => nav.setTab('car')}
            />
          </List>
        </View>
      )}

      {syncEnabled && keyRejected ? (
        <View style={{ marginTop: space.md }}>
          <Banner tone="bad" title="Sync key rejected" body="The server refused your personal key. Records stay safely queued on this phone. Fix the key in Settings → Sync." />
        </View>
      ) : null}

      <Section title="Latest offer">
        {lastOffer && lf ? (
          <Pressable
            onPress={() => lastOffer.id && nav.push({ name: 'offer', id: lastOffer.id })}
            accessibilityRole="button"
            accessibilityLabel="Open latest offer details"
            style={({ pressed }) => [pressed && { opacity: 0.85 }]}
          >
            <VerdictPanel
              size="hero"
              verdict={lastOffer.verdict}
              netPerHour={displayPerHour(lastOffer.netPerHour, lastOffer.net, lastOffer.effMin)}
              netPerMile={lastOffer.netPerMile}
              grossPerHour={displayPerHour(lastOffer.grossPerHour, lastOffer.total, lastOffer.effMin)}
              grossPerMile={lastOffer.grossPerMile}
              hourEstimated={recordTimeEstimated(lastOffer)}
              reason={lastOffer.reason}
              rating={lastOffer.riderRating != null ? `★ ${fmtRating(lastOffer.riderRating, lf)}` : null}
              // vc18: the same rows the overlay showed for this offer.
              extras={extrasFromRecord(lastOffer, recordTimeEstimated(lastOffer), lf)}
              fmt={lf}
            >
              <View style={styles.offerFoot}>
                <Text style={[font.caption, { flex: 1 }]} numberOfLines={1}>
                  {platformLabel(lastOffer.platform)}
                  {lastOffer.offerType ? ` · ${lastOffer.offerType}` : ''} · {fmtTime(lastOffer.ts)}
                  {lastOffer.dropoffArea ? ` · to ${lastOffer.dropoffArea}` : ''}
                </Text>
                <Text style={styles.more}>Details</Text>
                <Chevron tint={color.info} />
              </View>
            </VerdictPanel>
          </Pressable>
        ) : (
          <Panel pad="lg">
            <Text style={font.subheading}>No offers yet</Text>
            <Text style={[font.body, { marginTop: space.xxs }]}>
              {watching
                ? 'Keep Uber Driver or Lyft Driver open. When an offer card appears, its verdict shows up on top of it and here.'
                : 'Tap Start Watching, allow the overlay and screen capture, then go online in Uber Driver or Lyft Driver.'}
            </Text>
          </Panel>
        )}
      </Section>

      <Section title={watching ? 'This session' : 'Last session'}>
        <Panel pad="lg">
          <Tally offers={stats.offers} great={stats.great} ok={stats.ok} bad={stats.bad} />
          {stats.unreadable > 0 ? (
            <Text style={[font.caption, { marginTop: space.sm }]}>
              {stats.unreadable === 1 ? "1 offer couldn't be read and was marked CHECK." : `${stats.unreadable} offers couldn't be read and were marked CHECK.`}
            </Text>
          ) : null}
        </Panel>
      </Section>

      {!watching ? (
        <Section title="How it works">
          <Panel pad="lg">
            <Steps
              items={[
                { title: 'Tap Start Watching', body: 'Allow "Display over other apps" once, then choose "Entire screen" when Android asks to share.' },
                { title: 'Go online in Uber or Lyft', body: 'Drive as usual. Offers are read on your phone; nothing is sent anywhere.' },
                {
                  title: 'Glance at the verdict',
                  body: 'What the ride pays per hour and per mile after car costs, with Great, OK or Bad. It stays on the offer until you close it or the next offer arrives.',
                },
              ]}
            />
          </Panel>
        </Section>
      ) : null}
    </Page>
  );
}

const PERMISSION_FOR: Record<string, PermissionKind> = {
  capture_denied: 'capture_denied',
  unsupported: 'unsupported',
  error: 'capture_error',
};

export async function begin(push: ReturnType<typeof useNav>['push']): Promise<boolean> {
  const r = await startWatching();
  if (r.ok) return true;
  if (r.reason === 'busy' || r.reason === 'superseded') return false;
  push({ name: 'permission', kind: PERMISSION_FOR[r.kind] ?? 'capture_error', reason: r.reason });
  return false;
}

function ReadyRow({ ok, title, sub, onPress }: { ok: boolean; title: string; sub: string; onPress?: () => void }) {
  return (
    <NavRow
      title={title}
      sub={sub}
      onPress={onPress}
      tone={ok ? undefined : color.warn}
      leading={
        <GlyphTile size={36} tint={ok ? 'rgba(50,215,75,0.14)' : 'rgba(255,159,10,0.16)'}>
          {ok ? <Glyph.Check size={14} /> : <Glyph.Alert size={14} />}
        </GlyphTile>
      }
    />
  );
}

function useTicker(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const styles = StyleSheet.create({
  live: { backgroundColor: color.layer1, borderWidth: 1.5, borderColor: 'rgba(50,215,75,0.45)', borderRadius: radius.xl },
  liveMeta: { flexDirection: 'row', gap: space.md, marginTop: space.md, alignItems: 'flex-end' },
  offerFoot: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.md, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
  more: { color: color.info, fontWeight: '600', fontSize: 15 },
});
