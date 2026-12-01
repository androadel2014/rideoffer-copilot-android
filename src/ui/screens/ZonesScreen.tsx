import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { DEFAULT_ZONES } from '../../config/defaults';
import { matchZone } from '../../engine/zones';
import type { Zone, ZoneClass } from '../../engine/types';
import { useStore } from '../../state/createStore';
import { saveZones, settingsStore } from '../../state/settingsStore';
import { Banner, Btn, color, font, List, Page, Panel, radius, Section, Segment, space, TextBox, zoneTone } from '../ds';
import { useNav } from '../navigation';

const CLASS_LABEL: Record<ZoneClass, string> = { hot: 'Hot', neutral: 'Neutral', dead: 'Dead' };
const NEXT: Record<ZoneClass, ZoneClass> = { hot: 'neutral', neutral: 'dead', dead: 'hot' };

/** vc15 Zones: add → test a dropoff → your zones by class. */
export function ZonesScreen() {
  const nav = useNav();
  const zones = useStore(settingsStore, (s) => s.zones);
  const [keyword, setKeyword] = useState('');
  const [cls, setCls] = useState<ZoneClass>('dead');
  const [filter, setFilter] = useState<ZoneClass>('hot');
  const [testText, setTestText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const k = keyword.trim();
    if (k.length < 2) return setError('Type at least 2 letters.');
    if (zones.some((z) => z.keyword.toLowerCase() === k.toLowerCase())) return setError(`"${k}" is already in the list.`);
    setError(null);
    const z: Zone = { id: `${cls}:${k.toLowerCase()}:${Date.now()}`, keyword: k, zoneClass: cls };
    void saveZones([...zones, z]);
    setKeyword('');
    setFilter(cls);
  };

  const shown = zones.filter((z) => z.zoneClass === filter);
  const test = testText.trim() ? matchZone(testText, zones) : null;

  return (
    <Page title="Zones" subtitle="Where trips end" onBack={nav.pop}>
      <Text style={font.body}>
        The dropoff on each offer is checked against these place names (whole words, any capitalisation; the longest match wins). Ending in a dead
        zone counts the drive back as part of the ride.
      </Text>

      <Section title="Add a zone">
        <List>
          <TextBox label="Word or place name" value={keyword} onChangeText={setKeyword} placeholder="e.g. Gainesville" autoCapitalize="words" />
        </List>
        <View style={styles.classPick}>
          {(['hot', 'neutral', 'dead'] as ZoneClass[]).map((c) => {
            const active = c === cls;
            return (
              <Pressable
                key={c}
                onPress={() => setCls(c)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.classBtn, active && { backgroundColor: color.layer3, borderColor: zoneTone(c) }]}
              >
                <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: zoneTone(c) }} />
                <Text style={[font.bodyStrong, { color: active ? color.text : color.text2 }]}>{CLASS_LABEL[c]}</Text>
              </Pressable>
            );
          })}
        </View>
        {error ? <Text style={[font.caption, { color: color.warn, marginTop: space.xs }]}>{error}</Text> : null}
        <Btn label="Add zone" onPress={add} style={{ marginTop: space.sm }} />
      </Section>

      <Section title="Test a dropoff">
        <List>
          <TextBox label="Dropoff text" value={testText} onChangeText={setTestText} placeholder="e.g. Main St, Warrenton, VA" autoCapitalize="words" />
        </List>
        {test ? (
          <Panel pad="md" style={[styles.result, { borderColor: zoneTone(test.zoneClass) }]}>
            <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: zoneTone(test.zoneClass) }} />
            <Text style={[font.subheading, { flex: 1 }]}>
              {CLASS_LABEL[test.zoneClass]} zone
              <Text style={[font.caption, { color: color.text2 }]}>{test.keyword ? `  matched "${test.keyword}"` : '  no match: neutral'}</Text>
            </Text>
          </Panel>
        ) : null}
      </Section>

      <Section title="Your zones">
        <Segment
          options={(['hot', 'neutral', 'dead'] as ZoneClass[]).map((c) => ({
            value: c,
            label: `${CLASS_LABEL[c]} (${zones.filter((z) => z.zoneClass === c).length})`,
          }))}
          value={filter}
          onChange={setFilter}
        />
        <View style={{ marginTop: space.sm }}>
          {shown.length === 0 ? (
            <Banner title={`No ${CLASS_LABEL[filter].toLowerCase()} zones`} body="Add one above. Dropoffs that match nothing are treated as neutral." />
          ) : (
            <List>
              {shown.map((z) => (
                <View key={z.id} style={styles.zoneRow}>
                  <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: zoneTone(z.zoneClass) }} />
                  <Text style={[font.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                    {z.keyword}
                  </Text>
                  <Pressable
                    onPress={() => void saveZones(zones.map((x) => (x.id === z.id ? { ...x, zoneClass: NEXT[x.zoneClass] } : x)))}
                    accessibilityRole="button"
                    accessibilityLabel={`Change ${z.keyword} to ${CLASS_LABEL[NEXT[z.zoneClass]]}`}
                    style={({ pressed }) => [styles.rowAct, pressed && { opacity: 0.6 }]}
                  >
                    <Text style={styles.actText}>Make {CLASS_LABEL[NEXT[z.zoneClass]]}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void saveZones(zones.filter((x) => x.id !== z.id))}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${z.keyword}`}
                    style={({ pressed }) => [styles.rowAct, styles.removeAct, pressed && { opacity: 0.6 }]}
                  >
                    <Text style={[styles.actText, { color: color.bad }]}>Remove</Text>
                  </Pressable>
                </View>
              ))}
            </List>
          )}
        </View>
      </Section>

      <Btn
        label="Reset to DC-area defaults"
        kind="plain"
        style={{ marginTop: space.xl }}
        onPress={() =>
          Alert.alert('Reset zones?', 'Your zone list will be replaced with the built-in DC-metro list.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Reset', style: 'destructive', onPress: () => void saveZones(DEFAULT_ZONES) },
          ])
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  classPick: { flexDirection: 'row', gap: space.xs, marginTop: space.sm },
  classBtn: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, borderRadius: radius.md, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: color.layer1 },
  result: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs, borderWidth: 1.5 },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 64, paddingLeft: space.lg, paddingRight: space.xs },
  rowAct: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.sm, borderRadius: radius.sm, backgroundColor: color.layer2 },
  removeAct: { backgroundColor: 'rgba(255,69,58,0.12)' },
  actText: { color: color.info, fontWeight: '600', fontSize: 14.5 },
});
