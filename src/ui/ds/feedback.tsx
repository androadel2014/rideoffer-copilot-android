import React, { useEffect, useRef } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Verdict } from '../../engine/types';
import { color, font, NUMERIC_FAMILY, radius, space, verdictTone } from './tokens';

// ---------------------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------------------

export type BannerTone = 'info' | 'warn' | 'bad' | 'good';

const BANNER: Record<BannerTone, { accent: string; bg: string }> = {
  info: { accent: color.info, bg: 'rgba(90,200,250,0.10)' },
  warn: { accent: color.warn, bg: 'rgba(255,159,10,0.10)' },
  bad: { accent: color.bad, bg: 'rgba(255,69,58,0.11)' },
  good: { accent: color.great, bg: 'rgba(50,215,75,0.10)' },
};

/** Inline message with a coloured edge. */
export function Banner({ tone = 'info', title, body, children }: { tone?: BannerTone; title: string; body?: string; children?: React.ReactNode }) {
  const t = BANNER[tone];
  return (
    <View style={[styles.banner, { backgroundColor: t.bg }]}>
      <View style={[styles.bannerEdge, { backgroundColor: t.accent }]} />
      <View style={{ flex: 1, gap: space.xxs }}>
        <Text style={[font.bodyStrong, { color: t.accent }]}>{title}</Text>
        {body ? <Text style={[font.body, { fontSize: 15, lineHeight: 21, color: color.text }]}>{body}</Text> : null}
        {children}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------------------

export function Empty({ title, body, glyph, action }: { title: string; body: string; glyph?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyMark}>{glyph ?? <Glyph.Target size={30} tint={color.text3} />}</View>
      <Text style={[font.heading, { textAlign: 'center' }]}>{title}</Text>
      <Text style={[font.body, { textAlign: 'center', marginTop: space.xs }]}>{body}</Text>
      {action ? <View style={{ marginTop: space.lg, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Progress and status
// ---------------------------------------------------------------------------------------

/** Segmented progress bar for multi-step flows. */
export function Progress({ count, index }: { count: number; index: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.xxs }} accessibilityLabel={`Step ${index + 1} of ${count}`}>
      {Array.from({ length: count }, (_, k) => (
        <View key={k} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: k <= index ? color.text : color.layer3 }} />
      ))}
    </View>
  );
}

/** Numbered instructions. */
export function Steps({ items }: { items: Array<{ title: string; body?: string }> }) {
  return (
    <View style={{ gap: space.lg }}>
      {items.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: space.md }}>
          <View style={styles.stepNum}>
            <Text style={{ color: color.onPrimary, fontFamily: NUMERIC_FAMILY, fontWeight: '800', fontSize: 16 }}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1, paddingTop: 3 }}>
            <Text style={font.bodyStrong}>{s.title}</Text>
            {s.body ? <Text style={[font.body, { fontSize: 15, lineHeight: 21, marginTop: 2 }]}>{s.body}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** LIVE / OFF status lamp. */
export function StatusLamp({ live }: { live: boolean }) {
  return (
    <View style={[styles.lamp, { backgroundColor: live ? 'rgba(50,215,75,0.14)' : color.layer2 }]}>
      {live ? <Pulse size={10} /> : <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.text3 }} />}
      <Text style={{ color: live ? color.great : color.text2, fontWeight: '800', fontSize: 13, letterSpacing: 1.2 }}>{live ? 'LIVE' : 'OFF'}</Text>
    </View>
  );
}

export function Pulse({ size = 12, tint = color.great }: { size?: number; tint?: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 900, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  const halo = size * 2.2;
  return (
    <View style={{ width: halo, height: halo, alignItems: 'center', justifyContent: 'center', margin: -(halo - size) / 2 }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: halo,
          height: halo,
          borderRadius: halo / 2,
          backgroundColor: tint,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.1, 0.4] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.1] }) }],
        }}
      />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tint }} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Bottom sheet
// ---------------------------------------------------------------------------------------

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
        <View style={styles.grabber} />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.lg, gap: space.sm }}>
          <Text style={[font.heading, { flex: 1 }]}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" style={styles.sheetClose}>
            <Glyph.Close size={14} tint={color.text} />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 580 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------
// Glyphs (dependency-free, drawn with views)
// ---------------------------------------------------------------------------------------

type G = { size?: number; tint?: string };

export const Glyph = {
  Play: ({ size = 20, tint = color.onPrimary }: G) => (
    <View
      style={{
        width: 0,
        height: 0,
        borderTopWidth: size / 2,
        borderBottomWidth: size / 2,
        borderLeftWidth: size * 0.85,
        borderTopColor: 'transparent',
        borderBottomColor: 'transparent',
        borderLeftColor: tint,
        marginLeft: size * 0.12,
      }}
    />
  ),
  Stop: ({ size = 18, tint = color.text }: G) => <View style={{ width: size, height: size, borderRadius: size * 0.18, backgroundColor: tint }} />,
  Close: ({ size = 16, tint = color.text }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size * 1.25, height: 2.5, borderRadius: 2, backgroundColor: tint, transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', width: size * 1.25, height: 2.5, borderRadius: 2, backgroundColor: tint, transform: [{ rotate: '-45deg' }] }} />
    </View>
  ),
  Check: ({ size = 16, tint = color.great }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: size * 0.5,
          height: size * 0.85,
          borderRightWidth: 2.5,
          borderBottomWidth: 2.5,
          borderColor: tint,
          transform: [{ rotate: '45deg' }],
          marginTop: -size * 0.15,
        }}
      />
    </View>
  ),
  Alert: ({ size = 16, tint = color.warn }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 3, height: size * 0.55, borderRadius: 2, backgroundColor: tint }} />
      <View style={{ width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: tint, marginTop: 2.5 }} />
    </View>
  ),
  Plus: ({ size = 16, tint = color.text }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size, height: 2.5, borderRadius: 2, backgroundColor: tint }} />
      <View style={{ position: 'absolute', width: 2.5, height: size, borderRadius: 2, backgroundColor: tint }} />
    </View>
  ),
  /** Watch tab: a gauge. */
  Target: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2.2, borderColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.3, height: size * 0.3, borderRadius: size, backgroundColor: tint }} />
    </View>
  ),
  /** History tab: stacked bars. */
  Bars: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: size * 0.12 }}>
      {[0.45, 0.8, 0.6].map((h, i) => (
        <View key={i} style={{ width: size * 0.2, height: size * h, borderRadius: 2, backgroundColor: tint }} />
      ))}
    </View>
  ),
  /** My car tab. */
  Car: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'flex-end' }}>
      <View
        style={{ position: 'absolute', top: size * 0.16, width: size * 0.56, height: size * 0.3, borderTopLeftRadius: size * 0.2, borderTopRightRadius: size * 0.2, borderWidth: 2.2, borderBottomWidth: 0, borderColor: tint }}
      />
      <View style={{ width: size, height: size * 0.36, borderRadius: size * 0.12, backgroundColor: tint, marginBottom: size * 0.14 }} />
      <View style={{ position: 'absolute', bottom: 0, left: size * 0.14, width: size * 0.26, height: size * 0.26, borderRadius: size, backgroundColor: tint, borderWidth: 2, borderColor: color.layer1 }} />
      <View style={{ position: 'absolute', bottom: 0, right: size * 0.14, width: size * 0.26, height: size * 0.26, borderRadius: size, backgroundColor: tint, borderWidth: 2, borderColor: color.layer1 }} />
    </View>
  ),
  /** Settings tab: sliders. */
  Sliders: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size, justifyContent: 'center', gap: size * 0.22 }}>
      {[0.28, 0.66].map((x, i) => (
        <View key={i} style={{ width: size, height: 2.2, borderRadius: 2, backgroundColor: tint }}>
          <View style={{ position: 'absolute', left: size * x - size * 0.17, top: -size * 0.15, width: size * 0.34, height: size * 0.34, borderRadius: size, backgroundColor: tint }} />
        </View>
      ))}
    </View>
  ),
  Lock: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'flex-end' }}>
      <View style={{ position: 'absolute', top: 0, width: size * 0.56, height: size * 0.6, borderRadius: size, borderWidth: 2.2, borderColor: tint }} />
      <View style={{ width: size * 0.84, height: size * 0.56, borderRadius: size * 0.14, backgroundColor: tint }} />
    </View>
  ),
  Eye: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size, height: size * 0.6, borderRadius: size, borderWidth: 2.2, borderColor: tint, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size * 0.3, height: size * 0.3, borderRadius: size, backgroundColor: tint }} />
      </View>
    </View>
  ),
  Layers: ({ size = 22, tint = color.text }: G) => (
    <View style={{ width: size, height: size }}>
      <View style={{ position: 'absolute', left: 0, top: size * 0.3, width: size * 0.72, height: size * 0.62, borderRadius: size * 0.12, borderWidth: 2.2, borderColor: tint, opacity: 0.55 }} />
      <View style={{ position: 'absolute', right: 0, top: size * 0.06, width: size * 0.72, height: size * 0.62, borderRadius: size * 0.12, backgroundColor: tint }} />
    </View>
  ),
};

/** Glyph in a round tile. */
export function GlyphTile({ children, tint = color.layer2, size = 48 }: { children: React.ReactNode; tint?: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;
}

// ---------------------------------------------------------------------------------------
// Overlay preview: what the driver will see on top of the offer card
// ---------------------------------------------------------------------------------------

/** A phone showing a driver-app offer card with the verdict card (vc18 design) on top of it. */
export function OverlayPreview({ verdict = 'GREAT', scale = 1 }: { verdict?: Verdict; scale?: number }) {
  const t = verdictTone(verdict);
  const s = (n: number) => n * scale;
  return (
    <View style={[styles.phone, { width: s(260), height: s(340), borderRadius: s(38), padding: s(10) }]} accessibilityLabel="Example: the verdict card on top of a ride offer">
      <View style={[styles.map, { borderRadius: s(28) }]}>
        <View style={[styles.road, { top: '22%', transform: [{ rotate: '-14deg' }] }]} />
        <View style={[styles.road, { top: '48%', transform: [{ rotate: '9deg' }] }]} />
      </View>
      {/* The verdict card (vc18 design: same hierarchy as the real overlay) */}
      <View style={[styles.mockOverlay, { top: s(20), left: s(14), right: s(14), borderRadius: s(16), borderColor: t.solid }]}>
        <View style={{ backgroundColor: t.solid, flexDirection: 'row', alignItems: 'center', paddingHorizontal: s(10), paddingVertical: s(6) }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.onSolid, fontFamily: NUMERIC_FAMILY, fontWeight: '700', fontSize: s(22), letterSpacing: 0.8, lineHeight: s(24) }}>{t.word}</Text>
            <Text style={{ color: t.onSolid, opacity: 0.84, fontWeight: '700', fontSize: s(7) }} numberOfLines={1}>
              Clears your $25/hr and $1.00/mi net
            </Text>
          </View>
          <Text style={{ color: t.onSolid, fontFamily: NUMERIC_FAMILY, fontWeight: '700', fontSize: s(9), marginRight: s(6) }}>★ 4.93</Text>
          <View style={{ width: s(18), height: s(18), borderRadius: s(9), backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' }}>
            <Glyph.Close size={s(6)} tint="#fff" />
          </View>
        </View>
        <View style={{ paddingHorizontal: s(10), paddingTop: s(8), flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.mockLabel, { fontSize: s(5.5) }]}>GROSS / HOUR</Text>
            <Text style={[styles.mockNum, { fontSize: s(19) }]}>$46/hr</Text>
            <Text style={[styles.mockGross, { fontSize: s(7.5) }]}>$1.60/mi</Text>
          </View>
          <View style={{ width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.2)', marginHorizontal: s(8) }} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.mockLabel, { fontSize: s(5.5) }]}>NET / HOUR</Text>
            <Text style={[styles.mockNum, { fontSize: s(19) }]}>$37/hr</Text>
            <Text style={[styles.mockGross, { fontSize: s(7.5) }]}>$1.30/mi</Text>
          </View>
        </View>
        <View style={{ margin: s(10), marginTop: s(7), borderRadius: s(7), backgroundColor: '#17181B', paddingHorizontal: s(7), paddingVertical: s(2) }}>
          {[
            ['Fare', '$19.80'],
            ['Total distance', '12.4 mi'],
            ['Total time', '26 min'],
          ].map(([k, v], i) => (
            <View key={k} style={{ flexDirection: 'row', paddingVertical: s(2.5), borderTopWidth: i ? StyleSheet.hairlineWidth : 0, borderTopColor: 'rgba(255,255,255,0.14)' }}>
              <Text style={{ flex: 1, color: '#C7C9CF', fontSize: s(6.5), fontWeight: '500' }}>{k}</Text>
              <Text style={{ color: '#fff', fontFamily: NUMERIC_FAMILY, fontWeight: '700', fontSize: s(7) }}>{v}</Text>
            </View>
          ))}
        </View>
      </View>
      {/* The ride offer underneath */}
      <View style={[styles.offerCard, { borderRadius: s(20), padding: s(12), left: s(10), right: s(10), bottom: s(10) }]}>
        <View style={{ gap: s(6) }}>
          <View style={[styles.offerLine, { width: '40%', height: s(10) }]} />
          <View style={[styles.offerLine, { width: '78%', height: s(7) }]} />
          <View style={[styles.offerLine, { width: '60%', height: s(7) }]} />
        </View>
        <View style={[styles.offerAccept, { height: s(30), borderRadius: s(15), marginTop: s(12) }]}>
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: s(11) }}>Accept</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', borderRadius: radius.md, overflow: 'hidden', paddingVertical: space.md, paddingRight: space.md, gap: space.md },
  bannerEdge: { width: 4, borderTopRightRadius: 2, borderBottomRightRadius: 2 },
  empty: { alignItems: 'center', paddingVertical: space.x3, paddingHorizontal: space.md },
  emptyMark: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.layer2, alignItems: 'center', justifyContent: 'center', marginBottom: space.lg },
  stepNum: { width: 30, height: 30, borderRadius: 15, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' },
  lamp: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: space.xs, minHeight: 36, marginBottom: 6 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)' },
  sheet: { backgroundColor: color.layer1, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingHorizontal: space.page, paddingTop: space.sm },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: color.layer4, marginBottom: space.md },
  sheetClose: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.layer3, alignItems: 'center', justifyContent: 'center' },
  phone: { alignSelf: 'center', backgroundColor: '#0A0B0D', borderWidth: 2, borderColor: color.layer3, overflow: 'hidden' },
  map: { ...StyleSheet.absoluteFillObject, margin: 10, backgroundColor: '#15171B', overflow: 'hidden' },
  road: { position: 'absolute', left: -30, right: -30, height: 12, backgroundColor: '#20232A' },
  mockOverlay: { position: 'absolute', backgroundColor: 'rgba(11,12,14,0.96)', borderWidth: 1.5, overflow: 'hidden', zIndex: 2 },
  mockLabel: { color: '#8E9199', fontWeight: '700', letterSpacing: 0.8 },
  mockNum: { color: '#fff', fontFamily: NUMERIC_FAMILY, fontWeight: '700', letterSpacing: -0.5 },
  mockGross: { color: '#C7C9CF', fontFamily: NUMERIC_FAMILY, fontWeight: '700' },
  offerCard: { position: 'absolute', backgroundColor: '#F4F5F7' },
  offerLine: { borderRadius: 4, backgroundColor: '#D5D8DE' },
  offerAccept: { backgroundColor: '#111317', alignItems: 'center', justifyContent: 'center' },
});
