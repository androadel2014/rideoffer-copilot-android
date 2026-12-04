import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { color, font, NUMERIC_FAMILY, radius, size, space } from './tokens';

// ---------------------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------------------

export type BtnKind = 'primary' | 'secondary' | 'danger' | 'plain' | 'go' | 'stop';
export type BtnSize = 'sm' | 'md' | 'lg' | 'xl';

const KIND: Record<BtnKind, { bg: string; pressed: string; ink: string; sub: string }> = {
  primary: { bg: color.primary, pressed: color.primaryPressed, ink: color.onPrimary, sub: 'rgba(0,0,0,0.62)' },
  secondary: { bg: color.layer2, pressed: color.layer3, ink: color.text, sub: color.text3 },
  danger: { bg: 'rgba(255,69,58,0.14)', pressed: 'rgba(255,69,58,0.24)', ink: color.bad, sub: color.bad },
  plain: { bg: 'transparent', pressed: color.layer2, ink: color.info, sub: color.text3 },
  /** Start Watching: verdict-neutral, huge, white. */
  go: { bg: color.primary, pressed: color.primaryPressed, ink: color.onPrimary, sub: 'rgba(0,0,0,0.6)' },
  /** Stop Watching. */
  stop: { bg: color.layer3, pressed: color.layer4, ink: color.text, sub: color.text3 },
};

const HEIGHT: Record<BtnSize, number> = { sm: 44, md: size.control, lg: size.controlLg, xl: size.controlXl };

export function Btn({
  label,
  sub,
  onPress,
  kind = 'primary',
  size: sz = 'md',
  icon,
  disabled,
  loading,
  style,
  align = 'center',
}: {
  label: string;
  sub?: string;
  onPress: () => void;
  kind?: BtnKind;
  size?: BtnSize;
  /** Leading view, e.g. <Glyph.Play />. */
  icon?: React.ReactNode;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  align?: 'center' | 'left';
}) {
  const k = KIND[kind];
  const big = sz === 'xl';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${label}. ${sub}` : label}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={({ pressed }) => [
        styles.btn,
        {
          minHeight: HEIGHT[sz],
          backgroundColor: pressed ? k.pressed : k.bg,
          borderRadius: big ? radius.xl : sz === 'sm' ? radius.sm : radius.md,
          paddingHorizontal: sz === 'sm' ? space.md : space.xl,
          alignItems: align === 'left' ? 'flex-start' : 'center',
        },
        (disabled || loading) && { opacity: 0.4 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={k.ink} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: big ? space.md : space.xs }}>
          {icon}
          <View style={{ alignItems: align === 'left' ? 'flex-start' : 'center' }}>
            <Text style={[font.button, { color: k.ink, fontSize: big ? 24 : sz === 'sm' ? 15 : 17 }]}>{label}</Text>
            {sub ? <Text style={[styles.btnSub, { color: k.sub }]}>{sub}</Text> : null}
          </View>
        </View>
      )}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------
// Segmented control
// ---------------------------------------------------------------------------------------

export function Segment<T extends string>({
  options,
  value,
  onChange,
  style,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.segment, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[styles.segItem, active && styles.segActive]}
          >
            <Text style={[styles.segText, active && { color: color.onPrimary }]} numberOfLines={1} adjustsFontSizeToFit>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping single-choice pills (e.g. expense categories). */
export function ChoiceChips<T extends string>({ options, value, onChange }: { options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.chips}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.chip, active && { backgroundColor: color.primary }]}
          >
            <Text style={[styles.chipText, active && { color: color.onPrimary }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// List rows (live inside <List>)
// ---------------------------------------------------------------------------------------

/** Tappable row: title, optional sub, value and a chevron. */
export function NavRow({
  title,
  sub,
  value,
  onPress,
  leading,
  tone,
  chevron = true,
}: {
  title: string;
  sub?: string;
  value?: string;
  onPress?: () => void;
  leading?: React.ReactNode;
  tone?: string;
  chevron?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, sub, value].filter(Boolean).join('. ')}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.layer2 }]}
    >
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[font.bodyStrong, tone ? { color: tone } : null]}>{title}</Text>
        {sub ? <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      {value ? (
        <Text style={[font.bodyStrong, styles.rowValue]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {onPress && chevron ? <Chevron /> : null}
    </Pressable>
  );
}

export function Chevron({ tint = color.text3 }: { tint?: string }) {
  return <View style={[styles.rowChevron, { borderColor: tint }]} />;
}

export function SwitchRow({ title, sub, value, onChange }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={title}
      style={styles.row}
    >
      <View style={{ flex: 1 }}>
        <Text style={font.bodyStrong}>{title}</Text>
        {sub ? <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ false: color.layer4, true: color.great }} thumbColor={color.text} />
    </Pressable>
  );
}

/** Numeric setting row. Commits only valid numbers, on blur or submit. Accepts "12,50" and Arabic digits. */
export function NumberRow({
  title,
  sub,
  value,
  onCommit,
  prefix,
  suffix,
  decimals = 2,
}: {
  title: string;
  sub?: string;
  value: number;
  onCommit: (n: number) => void;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}) {
  const fmt = (n: number) => (decimals === 0 ? String(Math.round(n)) : String(+n.toFixed(decimals)));
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);
  const commit = () => {
    const n = parseFloat(text.replace(/[٫,]/g, '.').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)));
    if (Number.isFinite(n)) onCommit(n);
    else setText(fmt(value));
  };
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, paddingRight: space.xs }}>
        <Text style={font.bodyStrong}>{title}</Text>
        {sub ? <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      <View style={[styles.numBox, focused && styles.focused]}>
        {prefix ? <Text style={styles.affix}>{prefix}</Text> : null}
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            commit();
          }}
          onSubmitEditing={commit}
          keyboardType="decimal-pad"
          returnKeyType="done"
          selectTextOnFocus
          accessibilityLabel={title}
          style={styles.numInput}
          placeholderTextColor={color.text4}
        />
        {suffix ? <Text style={styles.affix}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

/** Labelled text input (stacked). */
export function TextBox({
  label,
  sub,
  value,
  onChangeText,
  onBlur,
  placeholder,
  secure,
  autoCapitalize = 'none',
}: {
  label: string;
  sub?: string;
  value: string;
  onChangeText: (s: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  secure?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.stackField}>
      <Text style={font.overline}>{label}</Text>
      {sub ? <Text style={[font.caption, { marginTop: 2 }]}>{sub}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        placeholder={placeholder}
        placeholderTextColor={color.text4}
        secureTextEntry={secure}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        accessibilityLabel={label}
        style={[styles.textInput, focused && styles.focused]}
      />
    </View>
  );
}

/**
 * Big numeric entry for fast logging (miles, money): an overline label over a tall box
 * with a large condensed figure.
 */
export function FigureInput({
  label,
  value,
  onChange,
  prefix,
  suffix,
  placeholder,
  compact,
  integer,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  compact?: boolean;
  integer?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={font.overline} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.figBox, compact && { minHeight: 52 }, focused && styles.focused]}>
        {prefix ? <Text style={[styles.affix, !compact && { fontSize: 20 }]}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType={integer ? 'number-pad' : 'decimal-pad'}
          placeholder={placeholder ?? (integer ? '0' : '0.0')}
          placeholderTextColor={color.text4}
          accessibilityLabel={label}
          returnKeyType="done"
          style={[styles.figInput, compact && { fontSize: 20 }]}
        />
        {suffix ? <Text style={styles.affix}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

/** ‹ value › stepper, e.g. picking the day to log. */
export function Stepper({
  label,
  onPrev,
  onNext,
  nextDisabled,
  prevLabel = 'Previous',
  nextLabel = 'Next',
}: {
  label: string;
  onPrev: () => void;
  onNext: () => void;
  nextDisabled?: boolean;
  prevLabel?: string;
  nextLabel?: string;
}) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={onPrev} accessibilityRole="button" accessibilityLabel={prevLabel} style={({ pressed }) => [styles.stepBtn, pressed && { backgroundColor: color.layer4 }]}>
        <View style={[styles.stepChevron, { transform: [{ rotate: '45deg' }], marginLeft: 4 }]} />
      </Pressable>
      <Text style={[font.subheading, { flex: 1, textAlign: 'center' }]}>{label}</Text>
      <Pressable
        onPress={onNext}
        disabled={nextDisabled}
        accessibilityRole="button"
        accessibilityLabel={nextLabel}
        style={({ pressed }) => [styles.stepBtn, pressed && { backgroundColor: color.layer4 }, nextDisabled && { opacity: 0.3 }]}
      >
        <View style={[styles.stepChevron, { transform: [{ rotate: '-135deg' }], marginRight: 4 }]} />
      </Pressable>
    </View>
  );
}

/** Small text-only action. */
export function TextAction({ label, onPress, tone = color.info }: { label: string; onPress: () => void; tone?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={10} style={{ minHeight: 32, justifyContent: 'center' }}>
      <Text style={{ color: tone, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { justifyContent: 'center', paddingVertical: space.sm },
  btnSub: { fontSize: 13, fontWeight: '500', marginTop: 3 },
  segment: { flexDirection: 'row', backgroundColor: color.layer1, borderRadius: radius.pill, padding: 4, gap: 4 },
  segItem: { flex: 1, minHeight: size.touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, paddingHorizontal: space.xs },
  segActive: { backgroundColor: color.primary },
  segText: { color: color.text2, fontSize: 15, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.layer2 },
  chipText: { color: color.text, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.controlLg, paddingVertical: space.sm, paddingHorizontal: space.lg },
  rowValue: { color: color.text2, fontWeight: '500', maxWidth: '50%', textAlign: 'right' },
  rowChevron: { width: 9, height: 9, borderRightWidth: 2, borderTopWidth: 2, transform: [{ rotate: '45deg' }], marginRight: 2 },
  numBox: { flexDirection: 'row', alignItems: 'center', minWidth: 120, minHeight: 48, borderRadius: radius.sm, backgroundColor: color.layer3, paddingHorizontal: space.sm },
  numInput: { flex: 1, color: color.text, fontFamily: NUMERIC_FAMILY, fontSize: 20, fontWeight: '700', textAlign: 'right', paddingVertical: 6, fontVariant: ['tabular-nums'] },
  affix: { color: color.text3, fontSize: 15, fontWeight: '600', marginHorizontal: 3 },
  focused: { backgroundColor: color.layer4, borderColor: color.info },
  stackField: { paddingVertical: space.sm, paddingHorizontal: space.lg },
  textInput: { marginTop: space.xs, minHeight: size.control, borderRadius: radius.sm, borderWidth: 1, borderColor: 'transparent', backgroundColor: color.layer3, color: color.text, fontSize: 17, fontWeight: '500', paddingHorizontal: space.md },
  figBox: { marginTop: space.xs, flexDirection: 'row', alignItems: 'center', minHeight: 72, borderRadius: radius.md, borderWidth: 1, borderColor: 'transparent', backgroundColor: color.layer2, paddingHorizontal: space.md },
  figInput: { flex: 1, minWidth: 0, color: color.text, fontFamily: NUMERIC_FAMILY, fontSize: 32, fontWeight: '700', paddingVertical: 6, fontVariant: ['tabular-nums'] },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  stepBtn: { width: size.touch, height: size.touch, borderRadius: radius.pill, backgroundColor: color.layer3, alignItems: 'center', justifyContent: 'center' },
  stepChevron: { width: 11, height: 11, borderLeftWidth: 2.5, borderBottomWidth: 2.5, borderColor: color.text },
});
