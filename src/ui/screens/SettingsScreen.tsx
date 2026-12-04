import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { ScreenWatcher } from '../../../modules/screen-watcher';
import { DEFAULT_GRADING, DEFAULT_SETTINGS } from '../../config/defaults';
import { CURRENCIES, formatFor, fromUnit, getMarket, MARKETS, profileFor, toUnit, type MarketCode, type MarketProfile } from '../../engine/market';
import { SAMPLE_CARDS } from '../../config/samples';
import { isValidBaseUrl } from '../../config/validate';
import { clearHistory } from '../../db/database';
import type { GradingSettings } from '../../engine/types';
import { configureSync, isSyncActive, refreshPendingCount, syncNow } from '../../sync/syncService';
import { useStore } from '../../state/createStore';
import { appStore, bumpHistory } from '../../state/appStore';
import { costStore, eraseCostData, learnedBasis } from '../../state/costStore';
import { rateText } from '../../state/costCard';
import { resetProfile, settingsStore, updateMarket, updateProfile, updateSettings } from '../../state/settingsStore';
import { evaluateCard, refreshOverlayPermission, showVerdictOverlay } from '../../state/watchController';
import {
  Banner,
  Btn,
  color,
  font,
  Glyph,
  List,
  NavRow,
  NumberRow,
  NUMERIC_FAMILY,
  Page,
  Panel,
  radius,
  Section,
  Segment,
  Sheet,
  space,
  SwitchRow,
  TextAction,
  TextBox,
  verdictTone,
} from '../ds';
import { fmtTime } from '../format';
import { useNav } from '../navigation';

/**
 * vc15 Settings, in the order a driver tunes them: where you drive → car cost and the
 * Great/Bad targets (shown as a ladder) → dead zones → warnings → the verdict overlay →
 * about you → sync → your data.
 */
export function SettingsScreen() {
  const nav = useNav();
  const settings = useStore(settingsStore, (s) => s.settings);
  const zones = useStore(settingsStore, (s) => s.zones);
  const overlayAllowed = useStore(appStore, (s) => s.overlayAllowed);
  const usageAccess = useStore(appStore, (s) => s.usageAccess);
  const g = settings.grading;
  const ms = settings.market;
  const home = getMarket(ms.home);
  const unit = home.unit;
  const unitWord = unit === 'km' ? 'km' : 'mi';
  const [editing, setEditing] = useState<MarketCode>(ms.home);
  const [picker, setPicker] = useState<null | 'home' | 'edit'>(null);
  useEffect(() => setEditing(ms.home), [ms.home]);

  const setG = (patch: Partial<GradingSettings>) => void updateSettings((s) => ({ ...s, grading: { ...s.grading, ...patch } }));

  const counts = {
    hot: zones.filter((z) => z.zoneClass === 'hot').length,
    neutral: zones.filter((z) => z.zoneClass === 'neutral').length,
    dead: zones.filter((z) => z.zoneClass === 'dead').length,
  };

  useEffect(() => {
    refreshOverlayPermission();
  }, []);

  return (
    <Page eyebrow="Changes apply to the next offer" title="Settings">
      <List>
        <NavRow
          title="Where you drive"
          sub={`${home.name} · ${home.currency} · ${unit === 'km' ? 'kilometres' : 'miles'}`}
          value="Change"
          onPress={() => setPicker('home')}
        />
        <SwitchRow
          title="Read the currency on each offer"
          sub={`Reads the currency on the card ($, €, £, E£, SAR…). A card in another currency is graded with that market's settings. A plain "$" means ${CURRENCIES[home.currency].dollar ? home.currency : 'USD'}.`}
          value={ms.autoDetect}
          onChange={(v) => void updateMarket({ autoDetect: v })}
        />
      </List>

      <MarketProfileEditor
        code={editing}
        isHome={editing === ms.home}
        profile={profileFor(ms, editing)}
        customized={ms.profiles[editing] != null}
        onPickMarket={() => setPicker('edit')}
      />

      <Section title="Dropoffs far from busy areas" caption="When a trip ends in a dead zone (few rides there), the drive back is counted as part of the ride.">
        <List>
          <NumberRow title="Extra minutes to get back" value={g.deadZoneExtraMinutes} suffix="min" decimals={0} onCommit={(n) => setG({ deadZoneExtraMinutes: n })} />
          <NumberRow
            title={`Extra ${unit === 'km' ? 'kilometres' : 'miles'} to get back`}
            value={toUnit(g.deadZoneExtraMiles, unit)}
            suffix={unitWord}
            decimals={1}
            onCommit={(n) => setG({ deadZoneExtraMiles: fromUnit(n, unit) })}
          />
          <NavRow title="Hot, neutral and dead zones" sub={`${counts.hot} hot · ${counts.neutral} neutral · ${counts.dead} dead`} value="Edit" onPress={() => nav.push({ name: 'zones' })} />
        </List>
      </Section>

      <Section
        title="Warnings on the verdict"
        action={{
          label: 'Reset',
          onPress: () =>
            setG({
              deadZoneExtraMinutes: DEFAULT_GRADING.deadZoneExtraMinutes,
              deadZoneExtraMiles: DEFAULT_GRADING.deadZoneExtraMiles,
              longTripMinutes: DEFAULT_GRADING.longTripMinutes,
              longTripMiles: DEFAULT_GRADING.longTripMiles,
              longPickupMinutes: DEFAULT_GRADING.longPickupMinutes,
              lowRatingBelow: DEFAULT_GRADING.lowRatingBelow,
              addSeparateBonus: DEFAULT_GRADING.addSeparateBonus,
              assumedAvgMph: DEFAULT_GRADING.assumedAvgMph,
            }),
        }}
        caption="Reset puts these and the dead-zone settings back to defaults."
      >
        <List>
          <NumberRow title="Long trip, minutes" sub="Warn when a trip is at least this long" value={g.longTripMinutes} suffix="min" decimals={0} onCommit={(n) => setG({ longTripMinutes: n })} />
          <NumberRow
            title={`Long trip, ${unit === 'km' ? 'kilometres' : 'miles'}`}
            value={toUnit(g.longTripMiles, unit)}
            suffix={unitWord}
            decimals={0}
            onCommit={(n) => setG({ longTripMiles: fromUnit(n, unit) })}
          />
          <NumberRow title="Long pickup, minutes" value={g.longPickupMinutes} suffix="min" decimals={0} onCommit={(n) => setG({ longPickupMinutes: n })} />
          <NumberRow title="Warn when rider rating is below" value={g.lowRatingBelow} suffix="★" decimals={2} onCommit={(n) => setG({ lowRatingBelow: n })} />
          <SwitchRow
            title="Count a separate bonus as pay"
            sub='When an offer shows "+$3.00" that is not already included in the fare.'
            value={g.addSeparateBonus}
            onChange={(v) => setG({ addSeparateBonus: v })}
          />
        </List>
      </Section>

      <MarketSheet
        visible={picker != null}
        title={picker === 'home' ? 'Where do you drive?' : 'Edit settings for…'}
        selected={picker === 'home' ? ms.home : editing}
        customized={ms.profiles}
        onClose={() => setPicker(null)}
        onPick={(code) => {
          if (picker === 'home') void updateMarket({ home: code });
          else setEditing(code);
          setPicker(null);
        }}
      />

      <Section title="Verdict on top of offers">
        <Panel pad="lg">
          <Text style={font.overline}>Where it appears</Text>
          <Segment
            style={{ marginTop: space.xs }}
            options={[
              { value: 'card', label: 'On the offer' },
              { value: 'top', label: 'Top' },
              { value: 'center', label: 'Middle' },
            ]}
            value={settings.overlay.position}
            onChange={(v) => void updateSettings((s) => ({ ...s, overlay: { ...s.overlay, position: v } }))}
          />
          <Text style={[font.caption, { marginTop: space.xs }]}>
            {settings.overlay.position === 'card'
              ? 'On top of the Uber or Lyft offer, with the Accept button left clear.'
              : settings.overlay.position === 'top'
                ? 'Always at the top of the screen.'
                : 'Always in the middle of the screen.'}
          </Text>
          <View style={styles.permRow}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: overlayAllowed ? color.great : color.warn }} />
            <Text style={[font.bodyStrong, { flex: 1 }]}>Display over other apps is {overlayAllowed ? 'on' : 'off'}</Text>
          </View>
          {/* vc20: offers are read only while the Uber or Lyft driver app is in front. */}
          <View style={styles.permRow}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: usageAccess ? color.great : color.warn }} />
            <Text style={[font.bodyStrong, { flex: 1 }]}>Usage access is {usageAccess ? 'on' : 'off'}</Text>
          </View>
          <Text style={[font.caption, { marginBottom: space.sm }]}>
            Lets RideOffer see which app is in front, so it reads offers only in Uber or Lyft and never draws a verdict over another app. It sees app names only, never what is on screen.
          </Text>
          {!usageAccess ? (
            <Btn label="Turn on Usage access" kind="primary" onPress={() => void ScreenWatcher.openUsageAccessSettings()} style={{ marginBottom: space.sm }} />
          ) : null}
          {!overlayAllowed ? (
            <Btn label="Turn on Display over other apps" kind="primary" onPress={() => void ScreenWatcher.openOverlaySettings()} />
          ) : (
            <Btn
              label="Show a sample verdict"
              kind="secondary"
              icon={<Glyph.Layers size={18} />}
              onPress={() => void showVerdictOverlay(evaluateCard(SAMPLE_CARDS[0].text), { top: 0.5, bottom: 0.95 })}
            />
          )}
        </Panel>
        <List style={{ marginTop: space.xs }}>
          <NumberRow
            title="Preview stays up for"
            sub="For previews only. A live verdict stays until you close it (✕ or swipe) or the next offer arrives."
            value={settings.overlay.seconds}
            suffix="sec"
            decimals={0}
            onCommit={(n) => void updateSettings((s) => ({ ...s, overlay: { ...s.overlay, seconds: n } }))}
          />
          <NavRow title="Try the grader" sub="Type in an offer and see its verdict" onPress={() => nav.push({ name: 'grader' })} />
        </List>
      </Section>

      <Section title="About you">
        <List>
          <DriverIdField />
        </List>
      </Section>

      <SyncSection />

      <Section title="Your data" caption="Everything stays on this phone. Rider names are never saved. No ads, no analytics. Screen images are read and thrown away at once; only the offer text is kept.">
        <List>
          <NavRow
            title="Delete all history"
            tone={color.bad}
            chevron={false}
            onPress={() =>
              Alert.alert('Delete all history?', 'All offers and wait records on this phone will be erased. Settings and zones are kept.', [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete everything',
                  style: 'destructive',
                  onPress: async () => {
                    await clearHistory();
                    bumpHistory();
                    void refreshPendingCount();
                  },
                },
              ])
            }
          />
          <NavRow
            title="Delete my car costs"
            tone={color.bad}
            chevron={false}
            onPress={() =>
              Alert.alert('Delete your car costs?', 'Your daily log, expenses and receipt photos are erased. Offers go back to your fixed car cost.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void eraseCostData() },
              ])
            }
          />
          <NavRow
            title="Reset all settings"
            chevron={false}
            onPress={() =>
              Alert.alert('Reset all settings?', 'Thresholds, overlay and sync settings go back to defaults. Sync will be turned off.', [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Reset',
                  style: 'destructive',
                  onPress: async () => {
                    await updateSettings(() => DEFAULT_SETTINGS);
                    configureSync();
                  },
                },
              ])
            }
          />
        </List>
      </Section>
      <Text style={[font.caption, { textAlign: 'center', marginTop: space.xxl }]}>RideOffer Copilot 1.9.1 (20) · Not affiliated with Uber or Lyft</Text>
    </Page>
  );
}

function money(code: MarketCode) {
  const c = CURRENCIES[getMarket(code).currency];
  return c.suffix ? { prefix: undefined, suffix: c.symbol.trim() } : { prefix: c.symbol.trim(), suffix: undefined };
}

/** Car cost and Great/Bad targets for one market, in its own currency and unit. */
function MarketProfileEditor({
  code,
  isHome,
  profile,
  customized,
  onPickMarket,
}: {
  code: MarketCode;
  isHome: boolean;
  profile: MarketProfile;
  customized: boolean;
  onPickMarket: () => void;
}) {
  const m = getMarket(code);
  const u = m.unit === 'km' ? 'km' : 'mi';
  const cur = money(code);
  const per = (s: string) => (cur.suffix ? `${cur.suffix}${s}` : s);
  const set = (patch: Partial<MarketProfile>) => void updateProfile(code, patch);
  const hourDecimals = m.currency === 'KWD' || m.currency === 'JOD' ? 1 : 0;
  const show = (n: number, d: number, tail: string) => `${cur.prefix ?? ''}${n.toFixed(d)}${cur.suffix ? ` ${cur.suffix}` : ''}${tail}`;
  return (
    <Section
      title={`Your targets · ${m.name}${isHome ? '' : ' (not home)'}`}
      action={{ label: 'Other market', onPress: onPickMarket }}
      caption="Net means after car cost, over the whole job: the drive to the pickup plus the trip."
    >
      <Ladder
        great={`${show(profile.greatMinNetPerHour, hourDecimals, '/hr')} and ${show(profile.greatMinNetPerUnit, 2, `/${u}`)} or more`}
        bad={`Under ${show(profile.badBelowNetPerHour, hourDecimals, '/hr')} or ${show(profile.badBelowNetPerUnit, 2, `/${u}`)}`}
      />
      <List style={{ marginTop: space.xs }}>
        <NumberRow
          title={`Fixed car cost per ${m.unit === 'km' ? 'km' : 'mile'}`}
          sub={`Gas, maintenance, tires and wear for each ${m.unit === 'km' ? 'kilometre' : 'mile'}.${isHome ? ' Used until you log your real costs in My car.' : ''}`}
          value={profile.costPerUnit}
          prefix={cur.prefix}
          suffix={per(`/${u}`)}
          decimals={3}
          onCommit={(n) => set({ costPerUnit: n })}
        />
      </List>
      {isHome ? <LearnedRateNote code={code} /> : null}
      <TierHead verdict="GREAT" text="Great needs both" />
      <List>
        <NumberRow title={`Net per ${u}, at least`} value={profile.greatMinNetPerUnit} prefix={cur.prefix} suffix={per(`/${u}`)} decimals={3} onCommit={(n) => set({ greatMinNetPerUnit: n })} />
        <NumberRow title="Net per hour, at least" value={profile.greatMinNetPerHour} prefix={cur.prefix} suffix={per('/hr')} decimals={hourDecimals} onCommit={(n) => set({ greatMinNetPerHour: n })} />
      </List>
      <TierHead verdict="BAD" text="Bad if either is below" />
      <List>
        <NumberRow title={`Net per ${u} below`} value={profile.badBelowNetPerUnit} prefix={cur.prefix} suffix={per(`/${u}`)} decimals={3} onCommit={(n) => set({ badBelowNetPerUnit: n })} />
        <NumberRow title="Net per hour below" value={profile.badBelowNetPerHour} prefix={cur.prefix} suffix={per('/hr')} decimals={hourDecimals} onCommit={(n) => set({ badBelowNetPerHour: n })} />
      </List>
      <Text style={[font.caption, { marginTop: space.sm, paddingHorizontal: space.xxs }]}>
        Everything in between is OK.
        {code !== 'US' && !customized ? ' These start from the US defaults converted to this currency and unit; set them to what works where you drive.' : ''}
      </Text>
      {customized ? (
        <View style={{ marginTop: space.xs }}>
          <TextAction label={`Reset ${m.name} to defaults`} onPress={() => void resetProfile(code)} />
        </View>
      ) : null}
    </Section>
  );
}

/** The three tiers as a ladder, so the thresholds read at a glance. */
function Ladder({ great, bad }: { great: string; bad: string }) {
  const rows: Array<{ v: 'GREAT' | 'OK' | 'BAD'; text: string }> = [
    { v: 'GREAT', text: great },
    { v: 'OK', text: 'Everything in between' },
    { v: 'BAD', text: bad },
  ];
  return (
    <Panel pad="none" style={{ overflow: 'hidden' }}>
      {rows.map((r, i) => {
        const t = verdictTone(r.v);
        return (
          <View key={r.v} style={[styles.rung, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline }]}>
            <View style={[styles.rungTag, { backgroundColor: t.solid }]}>
              <Text style={{ color: t.onSolid, fontFamily: NUMERIC_FAMILY, fontWeight: '800', fontSize: 15, letterSpacing: 1 }}>{t.word}</Text>
            </View>
            <Text style={[font.bodyStrong, { flex: 1 }]}>{r.text}</Text>
          </View>
        );
      })}
    </Panel>
  );
}

function TierHead({ verdict, text }: { verdict: 'GREAT' | 'BAD'; text: string }) {
  const t = verdictTone(verdict);
  return (
    <View style={styles.tierHead}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.solid }} />
      <Text style={[font.overline, { color: t.solid }]}>{text}</Text>
    </View>
  );
}

/** vc14: tells the driver when his real rate from My car is replacing the fixed cost above. */
function LearnedRateNote({ code }: { code: MarketCode }) {
  const nav = useNav();
  const settings = useStore(settingsStore, (s) => s.settings);
  const costs = useStore(costStore, (s) => s);
  const basis = useMemo(() => learnedBasis(settings), [settings, costs]); // eslint-disable-line react-hooks/exhaustive-deps
  if (basis.source === 'default') return null;
  return (
    <View style={{ marginTop: space.xs }}>
      <Banner
        tone="good"
        title={`Offers now use your real cost: ${rateText(basis, formatFor(code))}`}
        body="Learned from your log and expenses in My car. The fixed cost above fills in anything you haven't logged."
      >
        <TextAction label="Open My car" onPress={() => nav.setTab('car')} />
      </Banner>
    </View>
  );
}

function MarketSheet({
  visible,
  title,
  selected,
  customized,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  selected: MarketCode;
  customized: Partial<Record<MarketCode, MarketProfile>>;
  onPick: (code: MarketCode) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <View style={{ gap: space.xxs }}>
        {MARKETS.map((m) => {
          const active = m.code === selected;
          return (
            <Pressable
              key={m.code}
              onPress={() => onPick(m.code)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [styles.market, active && { backgroundColor: color.layer3 }, pressed && { opacity: 0.7 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={font.bodyStrong}>{m.name}</Text>
                <Text style={font.caption}>
                  {m.currency} · {m.unit === 'km' ? 'kilometres' : 'miles'}
                  {customized[m.code] ? ' · your settings' : ''}
                </Text>
              </View>
              {active ? <Glyph.Check size={18} tint={color.text} /> : null}
            </Pressable>
          );
        })}
      </View>
      <Btn label="Close" kind="secondary" onPress={onClose} style={{ marginTop: space.md }} />
    </Sheet>
  );
}

function DriverIdField() {
  const driverId = useStore(settingsStore, (s) => s.settings.driverId);
  const [v, setV] = useState(driverId);
  useEffect(() => setV(driverId), [driverId]);
  return (
    <TextBox
      label="Driver ID"
      sub="Optional label included in exports and sync, e.g. your initials. Not shared unless you export or sync."
      value={v}
      onChangeText={setV}
      onBlur={() => void updateSettings((s) => ({ ...s, driverId: v }))}
      placeholder="e.g. AA-01"
      autoCapitalize="characters"
    />
  );
}

function SyncSection() {
  const sync = useStore(settingsStore, (s) => s.settings.sync);
  const status = useStore(appStore, (s) => s.sync);
  const [url, setUrl] = useState(sync.baseUrl);
  const [key, setKey] = useState(sync.driverKey);
  useEffect(() => setUrl(sync.baseUrl), [sync.baseUrl]);
  useEffect(() => setKey(sync.driverKey), [sync.driverKey]);

  const save = async (patch: Partial<typeof sync>) => {
    await updateSettings((s) => ({ ...s, sync: { ...s.sync, ...patch } }));
    configureSync();
  };

  const outcome = status.lastOutcome;
  const outcomeText =
    !outcome
      ? 'Not synced yet'
      : outcome.kind === 'synced'
        ? `Sent ${outcome.count} record(s)`
        : outcome.kind === 'key_rejected'
          ? 'Key rejected'
          : outcome.kind === 'failed'
            ? `Failed: ${outcome.message}. Records stay queued.`
            : outcome.kind === 'nothing'
              ? 'Everything is already synced'
              : 'Sync is off';

  return (
    <Section title="Sync (optional)">
      <List>
        <SwitchRow
          title="Send my offer history to my server"
          sub="Off unless you turn it on. While off, the app makes no network connections at all. Car costs are never sent."
          value={sync.enabled}
          onChange={(v) => void save({ enabled: v })}
        />
        {sync.enabled ? (
          <TextBox
            label="Server address"
            sub="Must start with https://. Records are sent to {address}/api/rideoffer/v1/ingest."
            value={url}
            onChangeText={setUrl}
            onBlur={() => void save({ baseUrl: url })}
            placeholder="https://example.com"
          />
        ) : null}
        {sync.enabled ? (
          <TextBox label="Personal key" sub="Sent as the X-Driver-Key header." value={key} onChangeText={setKey} onBlur={() => void save({ driverKey: key })} secure placeholder="Paste your key" />
        ) : null}
      </List>
      {sync.enabled ? (
        <>
          {url.length > 0 && !isValidBaseUrl(url) ? <Text style={[font.caption, { color: color.warn, marginTop: space.xs, paddingHorizontal: space.xxs }]}>Enter a full https:// address.</Text> : null}
          {status.keyRejected ? (
            <View style={{ marginTop: space.xs }}>
              <Banner tone="bad" title="Key rejected" body="The server answered 401. Check your personal key; records stay queued on this phone." />
            </View>
          ) : null}
          <Panel pad="lg" style={{ marginTop: space.xs }}>
            <Text style={font.subheading}>{outcomeText}</Text>
            <Text style={[font.caption, { marginTop: 2 }]}>
              {status.pending} record(s) waiting
              {status.lastAttemptAt ? ` · last try ${fmtTime(status.lastAttemptAt)}` : ''}
            </Text>
            <Btn
              label="Sync now"
              kind="secondary"
              loading={status.busy}
              disabled={!isSyncActive()}
              onPress={() => void syncNow({ manual: true })}
              style={{ marginTop: space.md }}
            />
            {!isSyncActive() ? <Text style={[font.caption, { marginTop: space.xs }]}>Add a valid https address and a key to start syncing.</Text> : null}
          </Panel>
        </>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  permRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.lg, marginBottom: space.sm },
  rung: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rungTag: { width: 74, alignItems: 'center', borderRadius: radius.xs, paddingVertical: 5 },
  tierHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginTop: space.lg, marginBottom: space.xs, paddingHorizontal: space.xxs },
  market: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingHorizontal: space.md, borderRadius: radius.sm },
});
