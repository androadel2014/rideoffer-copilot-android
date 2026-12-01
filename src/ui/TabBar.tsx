import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../state/createStore';
import { appStore } from '../state/appStore';
import { color, Glyph, radius, size, space } from './ds';
import { useNav, type Tab } from './navigation';

const TABS: Array<{ id: Tab; label: string; icon: (tint: string) => React.ReactNode }> = [
  { id: 'watch', label: 'Watch', icon: (t) => <Glyph.Target tint={t} /> },
  { id: 'history', label: 'History', icon: (t) => <Glyph.Bars tint={t} /> },
  { id: 'car', label: 'My car', icon: (t) => <Glyph.Car tint={t} /> },
  { id: 'settings', label: 'Settings', icon: (t) => <Glyph.Sliders tint={t} /> },
];

export const TAB_BAR_HEIGHT = size.tabBar;

/**
 * vc15: a floating dock. The selected tab gets a white capsule behind a black icon; a
 * green lamp on Watch shows that watching is live from any tab.
 */
export function TabBar() {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const watching = useStore(appStore, (s) => s.watchStatus === 'watching');
  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, space.xs) + space.xxs }]}>
      <View style={styles.dock} accessibilityRole="tablist">
        {TABS.map((t) => {
          const active = nav.tab === t.id;
          return (
            <Pressable
              key={t.id}
              onPress={() => nav.setTab(t.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t.id === 'watch' && watching ? `${t.label}, live` : t.label}
              style={({ pressed }) => [styles.tab, pressed && { opacity: 0.7 }]}
            >
              <View style={[styles.capsule, active && { backgroundColor: color.primary }]}>
                {t.icon(active ? color.onPrimary : color.text3)}
                {t.id === 'watch' && watching ? <View style={styles.live} /> : null}
              </View>
              <Text style={[styles.label, { color: active ? color.text : color.text3 }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: color.canvas, paddingHorizontal: space.sm, paddingTop: space.xxs },
  dock: { flexDirection: 'row', backgroundColor: color.layer1, borderRadius: radius.xl, minHeight: size.tabBar, paddingVertical: space.xs },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: size.touch + 12 },
  capsule: { width: 60, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12.5, fontWeight: '700' },
  live: { position: 'absolute', top: 2, right: 10, width: 10, height: 10, borderRadius: 5, backgroundColor: color.great, borderWidth: 2, borderColor: color.layer1 },
});
