import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, radius, size, space } from './tokens';

/**
 * Page: the one scroll container every screen uses.
 *  - Tab screens pass a large `title` (with optional `eyebrow` and `trailing`).
 *  - Pushed screens pass `onBack`, which turns the header into a compact nav bar.
 */
export function Page({
  title,
  eyebrow,
  trailing,
  onBack,
  subtitle,
  children,
  scroll = true,
  footer,
  contentStyle,
}: {
  title?: string;
  eyebrow?: string;
  trailing?: React.ReactNode;
  onBack?: () => void;
  subtitle?: string;
  children: React.ReactNode;
  scroll?: boolean;
  /** Pinned under the scroll area (e.g. a primary action). */
  footer?: React.ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  const header = onBack ? (
    <NavBar title={title ?? ''} subtitle={subtitle} onBack={onBack} trailing={trailing} />
  ) : title ? (
    <LargeHeader title={title} eyebrow={eyebrow} trailing={trailing} />
  ) : null;
  const pad = { paddingTop: insets.top + space.sm, paddingBottom: (footer ? space.lg : space.x4) };
  const body = (
    <>
      {header}
      {children}
    </>
  );
  return (
    <View style={styles.page}>
      {scroll ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.content, pad, contentStyle]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {body}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, styles.content, pad, contentStyle]}>{body}</View>
      )}
      {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>{footer}</View> : null}
    </View>
  );
}

export function LargeHeader({ title, eyebrow, trailing }: { title: string; eyebrow?: string; trailing?: React.ReactNode }) {
  return (
    <View style={styles.largeHeader}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={font.overline}>{eyebrow}</Text> : null}
        <Text style={[font.title, { marginTop: eyebrow ? space.xxs : 0 }]} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {trailing}
    </View>
  );
}

export function NavBar({ title, subtitle, onBack, trailing }: { title: string; subtitle?: string; onBack: () => void; trailing?: React.ReactNode }) {
  return (
    <View style={styles.navBar}>
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={8}
        style={({ pressed }) => [styles.backBtn, pressed && { backgroundColor: color.layer3 }]}
      >
        <View style={styles.chevron} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={font.heading} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text style={[font.caption, { marginTop: 2 }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

/**
 * Section: an overline title (with an optional caption and a text action on the right)
 * above its content. Sections are separated by generous space, not lines.
 */
export function Section({
  title,
  caption,
  action,
  children,
  style,
}: {
  title?: string;
  caption?: string;
  action?: { label: string; onPress: () => void };
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.section, style]}>
      {title || action ? (
        <View style={styles.sectionHead}>
          <View style={{ flex: 1 }}>
            {title ? <Text style={font.overline}>{title}</Text> : null}
            {caption ? <Text style={[font.caption, { marginTop: space.xxs }]}>{caption}</Text> : null}
          </View>
          {action ? (
            <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={12} style={styles.sectionAction}>
              <Text style={styles.sectionActionText}>{action.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** A graphite surface. `level` picks the layer; `tint` washes it with a colour. */
export function Panel({
  children,
  level = 1,
  tint,
  pad = 'md',
  style,
}: {
  children: React.ReactNode;
  level?: 1 | 2 | 3;
  tint?: string;
  pad?: 'none' | 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
}) {
  const bg = level === 3 ? color.layer3 : level === 2 ? color.layer2 : color.layer1;
  const p = pad === 'none' ? 0 : pad === 'sm' ? space.sm : pad === 'lg' ? space.xl : space.lg;
  return <View style={[styles.panel, { backgroundColor: tint ?? bg, padding: p }, style]}>{children}</View>;
}

/**
 * Grouped list: a panel whose children are rows separated by inset hairlines. Pass rows
 * as children; null children are skipped.
 */
export function List({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.list, style]}>
      {items.map((child, i) => (
        <View key={i}>
          {i > 0 ? <View style={styles.listRule} /> : null}
          {child}
        </View>
      ))}
    </View>
  );
}

export function Row({ children, gap = space.sm, style }: { children: React.ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', gap }, style]}>{children}</View>;
}

export function Stack({ children, gap = space.sm, style }: { children: React.ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ gap }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: space.page },
  footer: { paddingHorizontal: space.page, paddingTop: space.sm, backgroundColor: color.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
  largeHeader: { flexDirection: 'row', alignItems: 'flex-end', marginTop: space.md, marginBottom: space.xl, gap: space.sm },
  navBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.control, marginBottom: space.lg },
  backBtn: { width: size.touch, height: size.touch, borderRadius: radius.pill, backgroundColor: color.layer2, alignItems: 'center', justifyContent: 'center' },
  chevron: {
    width: 12,
    height: 12,
    borderLeftWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: color.text,
    transform: [{ rotate: '45deg' }],
    marginLeft: 4,
  },
  section: { marginTop: space.xxl },
  sectionHead: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: space.sm, paddingHorizontal: space.xxs, gap: space.sm },
  sectionAction: { minHeight: 32, justifyContent: 'flex-end' },
  sectionActionText: { color: color.info, fontSize: 15, fontWeight: '600' },
  panel: { borderRadius: radius.lg },
  list: { backgroundColor: color.layer1, borderRadius: radius.lg, overflow: 'hidden' },
  listRule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginLeft: space.lg },
});
