import React, { useEffect } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { ScreenWatcher } from '../../../modules/screen-watcher';
import { useStore } from '../../state/createStore';
import { appStore } from '../../state/appStore';
import { refreshOverlayPermission } from '../../state/watchController';
import { Banner, Btn, color, font, Glyph, GlyphTile, OverlayPreview, Page, Panel, Progress, space, Steps } from '../ds';
import { useNav, type PermissionKind } from '../navigation';
import { begin } from './WatchScreen';

const REASONS: Record<string, string> = {
  no_activity: 'The app was in the background when the request was made.',
  launch_failed: "Android couldn't show the screen-capture dialog.",
  timeout: 'Screen capture took too long to start.',
  service_start_failed: "Android didn't allow the capture service to start.",
  foreground_not_allowed: "Android didn't allow the capture service to start.",
  projection_unavailable: 'Android refused the screen-capture session.',
  display_failed: "The capture surface couldn't be created.",
  no_consent: 'The permission result was missing.',
  native_error: 'An unexpected error occurred.',
  stopped: 'Capture was stopped while starting.',
  android_version: 'This feature needs Android 10 or newer.',
  native_unavailable: 'This build does not include the screen-watching module (for example, Expo Go).',
};

/**
 * vc15 Start Watching flow. Content scrolls; the actions are pinned to the bottom so the
 * next step is always under the driver's thumb. Logic is unchanged from vc14.
 */
export function PermissionScreen({ kind, reason }: { kind: PermissionKind; reason?: string }) {
  const nav = useNav();
  const overlayAllowed = useStore(appStore, (s) => s.overlayAllowed);
  const status = useStore(appStore, (s) => s.watchStatus);

  // Re-check when the driver comes back from Android settings.
  useEffect(() => {
    refreshOverlayPermission();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refreshOverlayPermission();
    });
    return () => sub.remove();
  }, []);

  const tryStart = async () => {
    const ok = await begin((r) => {
      nav.pop();
      nav.push(r);
    });
    if (ok) nav.reset();
  };

  if (kind === 'overlay_needed') {
    return (
      <Page
        title="Start Watching"
        subtitle={overlayAllowed ? 'Step 1 of 2 · done' : 'Step 1 of 2'}
        onBack={nav.pop}
        footer={
          overlayAllowed ? (
            <View style={styles.actions}>
              <Btn label="Continue" sub="Step 2 of 2 · screen capture" size="lg" loading={status === 'requesting'} onPress={() => void tryStart()} />
              <Btn label="Not now" kind="plain" size="sm" onPress={nav.pop} />
            </View>
          ) : (
            <View style={styles.actions}>
              <Btn label="Open Android settings" sub="Display over other apps" size="lg" onPress={() => void ScreenWatcher.openOverlaySettings()} />
              <View style={{ flexDirection: 'row', gap: space.xs }}>
                <Btn
                  label="Watch without it"
                  kind="secondary"
                  size="sm"
                  loading={status === 'requesting'}
                  onPress={() => void tryStart()}
                  style={{ flex: 1 }}
                />
                <Btn label="Not now" kind="plain" size="sm" onPress={nav.pop} style={{ flex: 1 }} />
              </View>
            </View>
          )
        }
      >
        <Progress count={2} index={overlayAllowed ? 1 : 0} />
        <Text style={[font.overline, { marginTop: space.xl }]}>One permission: Display over other apps</Text>
        <Text style={[font.title, { marginTop: space.xxs, fontSize: 30 }]}>Show the verdict on top of Uber and Lyft</Text>
        <Text style={[font.body, { marginTop: space.sm, fontSize: 17, lineHeight: 25 }]}>
          When a ride offer comes in, RideOffer Copilot puts a small card right on top of it: what the ride really pays per hour and per mile after car
          costs, and Great, OK or Bad. Android only allows that with "Display over other apps".
        </Text>

        <View style={{ marginTop: space.xl }}>
          <OverlayPreview verdict="GREAT" scale={0.95} />
        </View>

        {overlayAllowed ? (
          <View style={{ marginTop: space.xl }}>
            <Banner tone="good" title="Display over other apps is on" body="Next, Android will ask to share your screen. Pick “Entire screen”, then Start." />
          </View>
        ) : (
          <Panel pad="lg" style={{ marginTop: space.xl }}>
            <Text style={[font.overline, { marginBottom: space.md }]}>In the screen that opens</Text>
            <Steps
              items={[
                { title: 'Find RideOffer Copilot in the list (it may open directly).' },
                { title: 'Switch on "Allow display over other apps".' },
                { title: 'Press Back to return here. This screen updates by itself.' },
              ]}
            />
          </Panel>
        )}

        <Panel pad="lg" style={{ marginTop: space.xs, gap: space.lg }}>
          <Point icon={<Glyph.Layers size={18} />} title="It never blocks your taps" body="Touches pass straight through to the driver app, so Accept always works." />
          <Point icon={<Glyph.Close size={12} />} title="You decide when it goes" body="It stays on the offer until you tap ✕ or swipe it away. The next offer replaces it." />
          <Point icon={<Glyph.Check size={14} tint={color.text} />} title="You turn it on once" body="Android remembers it. You can switch it off any time in Android settings." />
        </Panel>
      </Page>
    );
  }

  if (kind === 'unsupported') {
    return (
      <Page title="Not available" onBack={nav.pop} footer={<Btn label="Back" size="lg" onPress={nav.pop} />}>
        <Hero tone="warn" title="Screen watching isn't available here" />
        <Text style={[font.body, { marginTop: space.md, fontSize: 17, lineHeight: 25 }]}>
          {REASONS[reason ?? ''] ?? 'This device or build cannot capture the screen.'} You can still use History, Settings and "Try the grader".
        </Text>
      </Page>
    );
  }

  const denied = kind === 'capture_denied';
  return (
    <Page
      title="Start Watching"
      subtitle="Step 2 of 2 · screen capture"
      onBack={nav.pop}
      footer={
        <View style={styles.actions}>
          <Btn label="Try again" size="lg" loading={status === 'requesting'} onPress={() => void tryStart()} />
          <View style={{ flexDirection: 'row', gap: space.xs }}>
            {!denied ? <Btn label="Open app settings" kind="secondary" size="sm" onPress={() => void ScreenWatcher.openAppSettings()} style={{ flex: 1 }} /> : null}
            <Btn label="Not now" kind="plain" size="sm" onPress={nav.pop} style={{ flex: 1 }} />
          </View>
        </View>
      }
    >
      <Progress count={2} index={1} />
      <View style={{ marginTop: space.xl }}>
        <Hero tone={denied ? 'warn' : 'bad'} title={denied ? "Screen capture wasn't allowed" : "Screen capture couldn't start"} />
      </View>
      <Text style={[font.body, { marginTop: space.md, fontSize: 17, lineHeight: 25 }]}>
        {denied
          ? 'RideOffer Copilot has to see the offer card to grade it. Nothing is recorded: each screen is read on this phone and discarded immediately.'
          : REASONS[reason ?? ''] ?? 'Something went wrong while starting screen capture.'}
      </Text>
      <Panel pad="lg" style={{ marginTop: space.xl }}>
        <Text style={[font.overline, { marginBottom: space.md }]}>When Android asks</Text>
        <Steps
          items={[
            { title: 'Choose "Entire screen" (not "A single app").' },
            { title: 'Tap "Start" or "Start now".' },
            { title: 'Then switch to Uber Driver or Lyft Driver.' },
          ]}
        />
      </Panel>
    </Page>
  );
}

function Hero({ title, tone }: { title: string; tone: 'warn' | 'bad' }) {
  const c = tone === 'bad' ? color.bad : color.warn;
  return (
    <View>
      <GlyphTile size={72} tint={tone === 'bad' ? 'rgba(255,69,58,0.14)' : 'rgba(255,159,10,0.14)'}>
        <Glyph.Alert size={28} tint={c} />
      </GlyphTile>
      <Text style={[font.title, { marginTop: space.lg, fontSize: 30 }]}>{title}</Text>
    </View>
  );
}

function Point({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
      <GlyphTile size={40} tint={color.layer3}>
        {icon}
      </GlyphTile>
      <View style={{ flex: 1 }}>
        <Text style={font.bodyStrong}>{title}</Text>
        <Text style={[font.body, { fontSize: 15, lineHeight: 21, marginTop: 2 }]}>{body}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { gap: space.xs },
});
