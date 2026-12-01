import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { ScreenWatcher } from '../../../modules/screen-watcher';
import { useStore } from '../../state/createStore';
import { appStore } from '../../state/appStore';
import { completeOnboarding } from '../../state/settingsStore';
import { refreshOverlayPermission } from '../../state/watchController';
import { Banner, Btn, color, font, Glyph, GlyphTile, OverlayPreview, Page, Progress, space } from '../ds';

interface Step {
  kicker: string;
  title: string;
  body: string[];
  art: 'overlay' | 'capture' | 'layers' | 'shield';
}

const STEPS: Step[] = [
  {
    kicker: 'Welcome',
    title: 'Know if a ride is worth it, at a glance',
    body: [
      'RideOffer Copilot reads Uber and Lyft ride offers on your screen and grades each one in about a second.',
      'A small card appears right on top of the offer: what the ride really pays per hour and per mile after car costs, Great, OK or Bad, and the rider\'s rating. You never leave Uber or Lyft.',
    ],
    art: 'overlay',
  },
  {
    kicker: 'Permission 1 of 2',
    title: 'Display over other apps',
    body: [
      'This lets the verdict appear on top of the Uber or Lyft offer.',
      'Your taps go straight through it, so it never blocks Accept. It stays until you close it or the next offer arrives. You turn this on once.',
    ],
    art: 'layers',
  },
  {
    kicker: 'Permission 2 of 2',
    title: 'Screen capture',
    body: [
      'Each time you tap Start Watching, Android asks if RideOffer Copilot may capture your screen. Choose "Entire screen", then "Start".',
      'Screens are read by text recognition on this phone and thrown away right away. No pictures are saved or sent anywhere.',
    ],
    art: 'capture',
  },
  {
    kicker: 'Private by design',
    title: 'Your data stays on your phone',
    body: [
      'Rider names are never stored, only the star rating. Your offer history lives only on this phone. No ads, no analytics, no tracking.',
      'Log your miles and gas money in My car and the app learns what your car really costs per mile. Until then it uses a standard cost you can change.',
      'Driving outside the US? Pick your country in Settings: currency, km or miles, and your own Great and Bad targets.',
      'Drive safely: the verdict is made for a quick glance. The decision is always yours.',
    ],
    art: 'shield',
  },
];

/** vc15 onboarding: progress on top, art, words, and Next / Back pinned to the bottom. */
export function OnboardingScreen() {
  const [i, setI] = useState(0);
  const overlayAllowed = useStore(appStore, (s) => s.overlayAllowed);
  const step = STEPS[i];
  const last = i === STEPS.length - 1;

  return (
    <Page
      footer={
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          {i > 0 ? <Btn label="Back" kind="secondary" size="lg" onPress={() => setI(i - 1)} style={{ flex: 1 }} /> : null}
          <Btn label={last ? 'Get started' : 'Next'} size="lg" onPress={() => (last ? void completeOnboarding() : setI(i + 1))} style={{ flex: 2 }} />
        </View>
      }
    >
      <Progress count={STEPS.length} index={i} />
      <View style={{ paddingTop: space.xl }}>
        <Art kind={step.art} />
        <Text style={[font.overline, { marginTop: space.xxl }]}>{step.kicker}</Text>
        <Text style={[font.title, { marginTop: space.xxs, lineHeight: 40 }]}>{step.title}</Text>
        {step.body.map((p, k) => (
          <Text key={k} style={[font.body, { marginTop: space.sm, fontSize: 17, lineHeight: 25 }]}>
            {p}
          </Text>
        ))}
        {step.art === 'layers' ? (
          <View style={{ marginTop: space.lg }}>
            {overlayAllowed ? (
              <Banner tone="good" title="Display over other apps is on. You're set." />
            ) : (
              <Btn
                label="Open Android settings"
                sub="Turn on RideOffer Copilot, then press Back"
                kind="secondary"
                size="lg"
                onPress={async () => {
                  await ScreenWatcher.openOverlaySettings();
                  setTimeout(refreshOverlayPermission, 800);
                }}
              />
            )}
          </View>
        ) : null}
      </View>
    </Page>
  );
}

function Art({ kind }: { kind: Step['art'] }) {
  if (kind === 'overlay' || kind === 'layers') return <OverlayPreview verdict="GREAT" scale={kind === 'overlay' ? 1 : 0.85} />;
  return (
    <GlyphTile size={112} tint={color.layer2}>
      {kind === 'capture' ? <Glyph.Eye size={46} /> : <Glyph.Lock size={42} />}
    </GlyphTile>
  );
}
