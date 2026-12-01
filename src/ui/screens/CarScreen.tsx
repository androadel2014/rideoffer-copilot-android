import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReceiptPicker } from '../../../modules/receipt-picker';
import {
  DAYS_PER,
  ENOUGH_HISTORY_DAYS,
  expensePerMile,
  logSpanDays,
  MAX_AMOUNT,
  MAX_DAY_MILES,
  periodRange,
  summarizePeriod,
  toDay,
  type CostBasis,
  type DailyLogEntry,
  type ExpenseCategory,
  type ExpenseEntry,
  type PeriodKind,
  type TimeUnit,
} from '../../engine/costEngine';
import { CURRENCIES, formatFor, fromUnit, getMarket, ratePerUnit, toUnit, type MoneyFormat } from '../../engine/market';
import { rateBadge } from '../../state/costCard';
import {
  addExpense,
  addLog,
  costStore,
  learnedBasis,
  removeExpense,
  removeLog,
  saveExpense,
  saveLog,
  setTypicalWeeklyMiles,
} from '../../state/costStore';
import { useStore } from '../../state/createStore';
import { settingsStore } from '../../state/settingsStore';
import { Button, Card, EmptyState, MetricTile, PageHeader, RateBadge, SectionLabel, Segmented } from '../components';
import { dayToTs, fmtDay, parseLocaleNumber, shiftDay } from '../format';
import { colors, radius, space, type } from '../theme';

/**
 * vc14 "My car": the Real Cost Engine's screen.
 *  1. Your cost per mile (what offers are graded with right now, and where it came from)
 *  2. Log a day (miles + gas money, ≤ 10 seconds)
 *  3. Week / month / year summary
 *  4. Daily log history
 *  5. Expenses book (oil every N miles, insurance every month…, optional receipt photo)
 * Stored only on this phone. Never synced, never exported.
 */

const LITRES_PER_GALLON = 3.785411784;
const MAX_LOG_ROWS = 60;

const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  oil: 'Oil change',
  tires: 'Tires',
  brakes: 'Brakes',
  insurance: 'Insurance',
  registration: 'Registration',
  other: 'Other',
};

/** Sensible starting repeat for each kind of expense (the driver can change it). */
const CATEGORY_DEFAULT: Record<ExpenseCategory, { kind: 'miles' | 'time'; n: number; unit: TimeUnit }> = {
  oil: { kind: 'miles', n: 5000, unit: 'month' },
  tires: { kind: 'miles', n: 40000, unit: 'month' },
  brakes: { kind: 'miles', n: 30000, unit: 'month' },
  insurance: { kind: 'time', n: 1, unit: 'month' },
  registration: { kind: 'time', n: 1, unit: 'year' },
  other: { kind: 'time', n: 1, unit: 'month' },
};

const UNIT_WORD: Record<TimeUnit, [string, string]> = {
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
  year: ['year', 'years'],
};

interface Units {
  fmt: MoneyFormat;
  unit: 'mi' | 'km';
  distWord: string;
  sym: string;
  symSuffix: boolean;
  volume: 'gal' | 'L';
}

function useUnits(): Units {
  const home = useStore(settingsStore, (s) => s.settings.market.home);
  return useMemo(() => {
    const m = getMarket(home);
    const cur = CURRENCIES[m.currency];
    return {
      fmt: formatFor(home),
      unit: m.unit,
      distWord: m.unit === 'km' ? 'km' : 'miles',
      sym: cur.symbol.trim(),
      symSuffix: !!cur.suffix,
      volume: m.unit === 'km' ? 'L' : 'gal',
    };
  }, [home]);
}

const money = (n: number, u: Units, decimals = 2) => {
  const v = n.toFixed(decimals);
  const t = u.fmt.decimalComma ? v.replace('.', ',') : v;
  return u.symSuffix ? `${t} ${u.sym}` : `${u.sym}${t}`;
};
const perUnit = (perMile: number, u: Units, decimals = 3) => `${money(ratePerUnit(perMile, u.unit), u, decimals)}/${u.unit}`;
const dist = (mi: number, u: Units) => `${Math.round(toUnit(mi, u.unit)).toLocaleString('en-US')} ${u.unit}`;

export function CarScreen() {
  const settings = useStore(settingsStore, (s) => s.settings);
  const logs = useStore(costStore, (s) => s.logs);
  const expenses = useStore(costStore, (s) => s.expenses);
  const profile = useStore(costStore, (s) => s.profile);
  const u = useUnits();
  // Recomputed whenever the log, expenses, weekly miles or fixed cost change.
  const basis = useMemo(() => learnedBasis(settings), [settings, logs, expenses, profile]); // eslint-disable-line react-hooks/exhaustive-deps

  const [editingLog, setEditingLog] = useState<DailyLogEntry | null>(null);
  const [expenseSheet, setExpenseSheet] = useState<ExpenseEntry | 'new' | null>(null);
  const [period, setPeriod] = useState<PeriodKind>('week');

  const today = toDay(Date.now());
  const range = periodRange(period, today);
  const summary = summarizePeriod(logs, basis, range.from, range.to);

  return (
    <View>
      <PageHeader kicker="Your real cost per mile" title="My car" />

      <RateCard basis={basis} u={u} expensesCount={expenses.length} />

      <SectionLabel>Log a day</SectionLabel>
      <LogForm u={u} onSave={(e) => addLog(e)} />

      <SectionLabel>Summary</SectionLabel>
      <Segmented
        options={[
          { value: 'week', label: 'This week' },
          { value: 'month', label: 'This month' },
          { value: 'year', label: 'This year' },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <View style={styles.tiles}>
        <MetricTile label="Driven" value={dist(summary.miles, u)} sub={`${summary.days} day${summary.days === 1 ? '' : 's'} logged`} />
        <MetricTile label="Gas" value={money(summary.gas, u)} sub={summary.trips ? `${summary.trips} trips` : 'Trips not logged'} />
      </View>
      <View style={styles.tiles}>
        <MetricTile label="Expenses" value={summary.expenses != null ? money(summary.expenses, u) : '—'} sub={summary.expenses != null ? 'Spread over these miles' : 'Add them below'} />
        <MetricTile
          label={`Real cost per ${u.unit}`}
          value={summary.realPerMile != null ? perUnit(summary.realPerMile, u, 2) : '—'}
          sub={summary.realPerMile != null ? 'Gas + expenses' : 'Log gas to see it'}
          tone={summary.realPerMile != null ? colors.text : undefined}
        />
      </View>

      <SectionLabel>Expenses</SectionLabel>
      <Card style={{ paddingVertical: space(2) }}>
        {expenses.length === 0 ? (
          <Text style={[type.small, { paddingVertical: space(3) }]}>
            Add what your car costs besides gas: an oil change every few thousand {u.distWord}, insurance every month, tires, brakes, registration.
          </Text>
        ) : (
          expenses.map((e, i) => (
            <ExpenseRow key={e.id} e={e} u={u} basis={basis} last={i === expenses.length - 1} onPress={() => setExpenseSheet(e)} />
          ))
        )}
      </Card>
      <Button label="Add an expense" variant="secondary" icon="+" onPress={() => setExpenseSheet('new')} style={{ marginTop: space(3) }} />
      <WeeklyMilesRow
        u={u}
        value={profile.typicalWeeklyMiles}
        needed={basis.skipped.some((x) => x.why === 'needs_mileage')}
        onSave={setTypicalWeeklyMiles}
      />

      <SectionLabel>Daily log</SectionLabel>
      {logs.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing logged yet"
            body={`Until you log your days, offers use your fixed car cost of ${perUnit(basis.defaultPerMile, u, 2)} from Settings.`}
          />
        </Card>
      ) : (
        <Card style={{ paddingVertical: space(1) }}>
          {logs.slice(0, MAX_LOG_ROWS).map((l, i) => (
            <Pressable
              key={l.id}
              onPress={() => setEditingLog(l)}
              accessibilityRole="button"
              accessibilityLabel={`${fmtDay(dayToTs(l.day))}, ${dist(l.miles, u)}, gas ${money(l.gas, u)}. Edit`}
              style={({ pressed }) => [styles.logRow, i > 0 && styles.rowBorder, pressed && { opacity: 0.7 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={type.bodyStrong}>{fmtDay(dayToTs(l.day))}</Text>
                <Text style={type.small}>
                  {dist(l.miles, u)}
                  {l.trips ? ` · ${l.trips} trips` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[type.bodyStrong, { fontVariant: ['tabular-nums'] }]}>{money(l.gas, u)}</Text>
                <Text style={[type.tiny, { fontVariant: ['tabular-nums'] }]}>{l.gas > 0 ? `${perUnit(l.gas / l.miles, u, 3)} gas` : 'No fill-up'}</Text>
              </View>
            </Pressable>
          ))}
          {logs.length > MAX_LOG_ROWS ? <Text style={[type.tiny, { paddingVertical: space(3) }]}>Showing the latest {MAX_LOG_ROWS} days.</Text> : null}
        </Card>
      )}

      <Text style={[type.tiny, { textAlign: 'center', marginTop: space(6), lineHeight: 17 }]}>
        Your log, expenses and receipt photos are stored only on this phone.{'\n'}They are never synced or exported.
      </Text>

      <LogSheet
        entry={editingLog}
        u={u}
        onClose={() => setEditingLog(null)}
        onSave={async (e) => {
          await saveLog(e);
          setEditingLog(null);
        }}
        onDelete={async (id) => {
          await removeLog(id);
          setEditingLog(null);
        }}
      />
      <ExpenseSheet
        value={expenseSheet}
        u={u}
        askWeekly={profile.typicalWeeklyMiles == null && logSpanDays(logs) < ENOUGH_HISTORY_DAYS}
        onClose={() => setExpenseSheet(null)}
        onSaved={() => setExpenseSheet(null)}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Rate card
// ---------------------------------------------------------------------------------------

function RateCard({ basis, u, expensesCount }: { basis: CostBasis; u: Units; expensesCount: number }) {
  const real = basis.source !== 'default';
  return (
    <Card style={{ gap: space(4) }}>
      <View>
        <Text style={type.label}>{real ? `Offers are graded with your cost per ${u.unit}` : `Offers are graded with the default cost per ${u.unit}`}</Text>
        <Text style={[styles.rateNum, { color: real ? colors.text : colors.textSecondary }]} adjustsFontSizeToFit numberOfLines={1}>
          {perUnit(basis.perMile, u, 2)}
        </Text>
      </View>
      <RateBadge text={rateBadge(basis, u.fmt)} source={basis.source} />
      <View style={styles.split}>
        <SplitRow
          label="Gas"
          value={perUnit(basis.fuelPerMile, u)}
          sub={
            basis.fuelFrom === 'log'
              ? `${basis.loggedDays} day${basis.loggedDays === 1 ? '' : 's'} · ${dist(basis.loggedMiles, u)} · ${money(basis.loggedGas, u)}`
              : 'Default share · log your gas below'
          }
          real={basis.fuelFrom === 'log'}
        />
        <SplitRow
          label="Wear and expenses"
          value={perUnit(basis.wearPerMile, u)}
          sub={
            basis.wearFrom === 'expenses'
              ? `${basis.parts.length} expense${basis.parts.length === 1 ? '' : 's'}${basis.skipped.length ? ` · ${basis.skipped.length} not counted yet` : ''}`
              : expensesCount > 0
                ? 'Default share · set your typical weekly miles below'
                : 'Default share · add your expenses below'
          }
          real={basis.wearFrom === 'expenses'}
          last
        />
      </View>
      <Text style={type.small}>
        Net pay = fare − distance × this rate. Your Great and Bad thresholds don't change.
      </Text>
    </Card>
  );
}

function SplitRow({ label, value, sub, real, last }: { label: string; value: string; sub: string; real: boolean; last?: boolean }) {
  return (
    <View style={[styles.splitRow, !last && styles.rowBorder]}>
      <View style={[styles.splitDot, { backgroundColor: real ? colors.great : colors.raised }]} />
      <View style={{ flex: 1 }}>
        <Text style={type.bodyStrong}>{label}</Text>
        <Text style={[type.tiny, { marginTop: 2 }]} numberOfLines={2}>
          {sub}
        </Text>
      </View>
      <Text style={[type.bodyStrong, { fontVariant: ['tabular-nums'] }]}>{value}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Daily log: quick entry and edit sheet
// ---------------------------------------------------------------------------------------

interface LogDraft {
  day: string;
  dist: string;
  gas: string;
  vol: string;
  price: string;
  trips: string;
}

const blankDraft = (): LogDraft => ({ day: toDay(Date.now()), dist: '', gas: '', vol: '', price: '', trips: '' });

const draftFrom = (e: DailyLogEntry, u: Units): LogDraft => {
  const vol = e.gallons != null ? (u.volume === 'L' ? e.gallons * LITRES_PER_GALLON : e.gallons) : null;
  const price = e.pricePerGallon != null ? (u.volume === 'L' ? e.pricePerGallon / LITRES_PER_GALLON : e.pricePerGallon) : null;
  return {
    day: e.day,
    dist: String(+toUnit(e.miles, u.unit).toFixed(1)),
    gas: String(+e.gas.toFixed(2)),
    vol: vol != null ? String(+vol.toFixed(2)) : '',
    price: price != null ? String(+price.toFixed(3)) : '',
    trips: e.trips != null ? String(e.trips) : '',
  };
};

/** Validates a draft. Gas may be typed, or worked out from volume × price. */
function readDraft(d: LogDraft, u: Units): { ok: true; entry: Omit<DailyLogEntry, 'id'> } | { ok: false; error: string } {
  const distance = parseLocaleNumber(d.dist);
  if (!(distance > 0)) return { ok: false, error: `Enter the ${u.distWord} you drove.` };
  const miles = fromUnit(distance, u.unit);
  if (miles > MAX_DAY_MILES) return { ok: false, error: `That's more than ${dist(MAX_DAY_MILES, u)} in a day. Check the number.` };
  const vol = parseLocaleNumber(d.vol);
  const price = parseLocaleNumber(d.price);
  let gas = parseLocaleNumber(d.gas);
  if (!Number.isFinite(gas) && vol > 0 && price > 0) gas = Math.round(vol * price * 100) / 100;
  if (!Number.isFinite(gas)) gas = 0; // a day without a fill-up
  if (gas < 0 || gas > MAX_AMOUNT) return { ok: false, error: 'Check the gas amount.' };
  const trips = parseLocaleNumber(d.trips);
  return {
    ok: true,
    entry: {
      day: d.day,
      miles,
      gas,
      gallons: vol > 0 ? (u.volume === 'L' ? vol / LITRES_PER_GALLON : vol) : null,
      pricePerGallon: price > 0 ? (u.volume === 'L' ? price * LITRES_PER_GALLON : price) : null,
      trips: trips > 0 ? Math.round(trips) : null,
    },
  };
}

function LogForm({ u, onSave, initial, saveLabel = 'Save day' }: { u: Units; onSave: (e: Omit<DailyLogEntry, 'id'>) => Promise<void>; initial?: LogDraft; saveLabel?: string }) {
  const [d, setD] = useState<LogDraft>(initial ?? blankDraft());
  const [more, setMore] = useState(!!(initial && (initial.vol || initial.price || initial.trips)));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<LogDraft>) => {
    setMsg(null);
    setD((x) => ({ ...x, ...patch }));
  };
  const today = toDay(Date.now());

  const save = async () => {
    const r = readDraft(d, u);
    if (!r.ok) {
      setMsg({ ok: false, text: r.error });
      return;
    }
    setBusy(true);
    try {
      await onSave(r.entry);
      if (!initial) {
        setD({ ...blankDraft(), day: d.day });
        setMsg({ ok: true, text: `Saved ${fmtDay(dayToTs(r.entry.day))}: ${dist(r.entry.miles, u)}, ${money(r.entry.gas, u)} gas.` });
      }
    } catch {
      setMsg({ ok: false, text: "Couldn't save. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: space(4) }}>
      <View style={styles.dayRow}>
        <Pressable onPress={() => set({ day: shiftDay(d.day, -1) })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Previous day" style={styles.dayBtn}>
          <Text style={styles.dayChevron}>‹</Text>
        </Pressable>
        <Text style={[type.bodyStrong, { flex: 1, textAlign: 'center' }]}>{fmtDay(dayToTs(d.day))}</Text>
        <Pressable
          onPress={() => d.day < today && set({ day: shiftDay(d.day, 1) })}
          disabled={d.day >= today}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Next day"
          style={[styles.dayBtn, d.day >= today && { opacity: 0.3 }]}
        >
          <Text style={styles.dayChevron}>›</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <BigInput label={u.unit === 'km' ? 'Kilometres driven' : 'Miles driven'} value={d.dist} onChange={(t) => set({ dist: t })} suffix={u.unit} />
        <BigInput label="Gas money spent" value={d.gas} onChange={(t) => set({ gas: t })} prefix={u.symSuffix ? undefined : u.sym} suffix={u.symSuffix ? u.sym : undefined} placeholder="0" />
      </View>
      {more ? (
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          <BigInput small label={u.volume === 'L' ? 'Litres' : 'Gallons'} value={d.vol} onChange={(t) => set({ vol: t })} />
          <BigInput small label={u.volume === 'L' ? 'Price per litre' : 'Price per gallon'} value={d.price} onChange={(t) => set({ price: t })} />
          <BigInput small label="Trips" value={d.trips} onChange={(t) => set({ trips: t })} integer />
        </View>
      ) : (
        <Pressable onPress={() => setMore(true)} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.link}>+ Gallons, price per gallon, trips (optional)</Text>
        </Pressable>
      )}
      {more && !d.gas && parseLocaleNumber(d.vol) > 0 && parseLocaleNumber(d.price) > 0 ? (
        <Text style={type.tiny}>Gas money will be {money(Math.round(parseLocaleNumber(d.vol) * parseLocaleNumber(d.price) * 100) / 100, u)}.</Text>
      ) : null}
      <Button label={saveLabel} onPress={() => void save()} loading={busy} />
      {msg ? <Text style={[type.small, { color: msg.ok ? colors.great : colors.ok }]}>{msg.text}</Text> : null}
    </Card>
  );
}

function BigInput({
  label,
  value,
  onChange,
  prefix,
  suffix,
  placeholder,
  small,
  integer,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  small?: boolean;
  integer?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={type.label} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.bigBox, small && { minHeight: 48 }, focused && { borderColor: colors.accent, backgroundColor: colors.surfaceHi }]}>
        {prefix ? <Text style={styles.affix}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          keyboardType={integer ? 'number-pad' : 'decimal-pad'}
          placeholder={placeholder ?? (integer ? '0' : '0.0')}
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel={label}
          returnKeyType="done"
          style={[styles.bigInput, small && { fontSize: 17 }]}
        />
        {suffix ? <Text style={styles.affix}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

function LogSheet({
  entry,
  u,
  onClose,
  onSave,
  onDelete,
}: {
  entry: DailyLogEntry | null;
  u: Units;
  onClose: () => void;
  onSave: (e: DailyLogEntry) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}) {
  return (
    <Sheet visible={entry != null} title="Edit day" onClose={onClose}>
      {entry ? (
        <>
          <LogForm key={entry.id} u={u} initial={draftFrom(entry, u)} saveLabel="Save changes" onSave={(e) => onSave({ ...e, id: entry.id })} />
          <Button
            label="Delete this day"
            variant="danger"
            style={{ marginTop: space(3) }}
            onPress={() =>
              Alert.alert('Delete this day?', 'It is removed from your log and your cost per mile is worked out again.', [
                { text: 'Keep it', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void onDelete(entry.id) },
              ])
            }
          />
        </>
      ) : null}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------
// Expenses book
// ---------------------------------------------------------------------------------------

function repeatText(e: ExpenseEntry, u: Units): string {
  const r = e.recurrence;
  if (r.kind === 'miles') return `every ${dist(r.everyMiles, u)}`;
  const [one, many] = UNIT_WORD[r.unit];
  return r.every === 1 ? `every ${one}` : `every ${r.every} ${many}`;
}

function ExpenseRow({ e, u, basis, last, onPress }: { e: ExpenseEntry; u: Units; basis: CostBasis; last: boolean; onPress: () => void }) {
  const pm = expensePerMile(e, basis);
  const skipped = basis.skipped.find((s) => s.id === e.id);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${e.name}, ${money(e.amount, u)} ${repeatText(e, u)}. Edit`}
      style={({ pressed }) => [styles.logRow, !last && styles.rowBorder, pressed && { opacity: 0.7 }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={type.bodyStrong}>
          {e.name}
          {e.receiptUri ? <Text style={[type.tiny, { color: colors.textSecondary }]}>  · receipt</Text> : null}
        </Text>
        <Text style={type.small}>
          {money(e.amount, u)} {repeatText(e, u)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {pm != null ? (
          <Text style={[type.bodyStrong, { fontVariant: ['tabular-nums'] }]}>{perUnit(pm, u)}</Text>
        ) : (
          <Text style={[type.tiny, { color: colors.ok, textAlign: 'right' }]}>{skipped?.why === 'needs_mileage' ? 'Needs weekly\nmiles' : 'Not counted'}</Text>
        )}
      </View>
    </Pressable>
  );
}

function ExpenseSheet({
  value,
  u,
  askWeekly,
  onClose,
  onSaved,
}: {
  value: ExpenseEntry | 'new' | null;
  u: Units;
  askWeekly: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Sheet visible={value != null} title={value === 'new' ? 'Add an expense' : 'Edit expense'} onClose={onClose}>
      {value != null ? <ExpenseForm key={value === 'new' ? 'new' : value.id} initial={value === 'new' ? null : value} u={u} askWeekly={askWeekly} onSaved={onSaved} /> : null}
    </Sheet>
  );
}

function ExpenseForm({ initial, u, askWeekly, onSaved }: { initial: ExpenseEntry | null; u: Units; askWeekly: boolean; onSaved: () => void }) {
  const start = initial?.category ?? 'oil';
  const r0 = initial?.recurrence;
  const [category, setCategory] = useState<ExpenseCategory>(start);
  const [name, setName] = useState(initial?.name ?? CATEGORY_LABEL[start]);
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [kind, setKind] = useState<'miles' | 'time'>(r0?.kind ?? CATEGORY_DEFAULT[start].kind);
  const [everyDist, setEveryDist] = useState(
    r0?.kind === 'miles' ? String(Math.round(toUnit(r0.everyMiles, u.unit))) : CATEGORY_DEFAULT[start].kind === 'miles' ? String(Math.round(toUnit(CATEGORY_DEFAULT[start].n, u.unit))) : ''
  );
  const [everyN, setEveryN] = useState(r0?.kind === 'time' ? String(r0.every) : '1');
  const [timeUnit, setTimeUnit] = useState<TimeUnit>(r0?.kind === 'time' ? r0.unit : CATEGORY_DEFAULT[start].unit);
  const [weekly, setWeekly] = useState('');
  const [receipt, setReceipt] = useState<string | null>(initial?.receiptUri ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A photo picked in this sheet but never saved is deleted when the sheet closes.
  const picked = useRef<string | null>(null);
  const saved = useRef(false);
  useEffect(
    () => () => {
      if (!saved.current && picked.current) void ReceiptPicker.remove(picked.current);
    },
    []
  );

  const pickCategory = (c: ExpenseCategory) => {
    setCategory(c);
    if (!initial && (name === '' || Object.values(CATEGORY_LABEL).includes(name))) setName(c === 'other' ? '' : CATEGORY_LABEL[c]);
    if (!initial) {
      const d = CATEGORY_DEFAULT[c];
      setKind(d.kind);
      setTimeUnit(d.unit);
      setEveryN(String(d.kind === 'time' ? d.n : 1));
      if (d.kind === 'miles') setEveryDist(String(Math.round(toUnit(d.n, u.unit))));
    }
  };

  const save = async () => {
    const amt = parseLocaleNumber(amount);
    if (!(amt > 0) || amt > MAX_AMOUNT) return setError('Enter the amount you pay each time.');
    const label = name.trim() || CATEGORY_LABEL[category];
    let recurrence: ExpenseEntry['recurrence'];
    if (kind === 'miles') {
      const n = parseLocaleNumber(everyDist);
      if (!(n >= 1)) return setError(`Enter how many ${u.distWord} between payments.`);
      recurrence = { kind: 'miles', everyMiles: fromUnit(n, u.unit) };
    } else {
      const n = parseLocaleNumber(everyN);
      if (!(n >= 1) || !(timeUnit in DAYS_PER)) return setError('Enter how often you pay it.');
      recurrence = { kind: 'time', every: n, unit: timeUnit };
    }
    setBusy(true);
    try {
      // Asked once: a time-based cost needs to know how far you drive in that time.
      const w = parseLocaleNumber(weekly);
      if (kind === 'time' && askWeekly && w > 0) await setTypicalWeeklyMiles(fromUnit(w, u.unit));
      const entry = { name: label.slice(0, 60), category, amount: amt, recurrence, paidOn: initial?.paidOn ?? toDay(Date.now()), receiptUri: receipt };
      if (initial) await saveExpense({ ...entry, id: initial.id });
      else await addExpense(entry);
      saved.current = true;
      onSaved();
    } catch {
      setError("Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space(4) }}>
      <View style={styles.catWrap}>
        {(Object.keys(CATEGORY_LABEL) as ExpenseCategory[]).map((c) => {
          const active = c === category;
          return (
            <Pressable
              key={c}
              onPress={() => pickCategory(c)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.catChip, active && { backgroundColor: colors.accentSoft, borderColor: colors.accentLine }]}
            >
              <Text style={[type.small, { color: active ? colors.accent : colors.text, fontWeight: '600' }]}>{CATEGORY_LABEL[c]}</Text>
            </Pressable>
          );
        })}
      </View>
      <View>
        <Text style={type.label}>Name</Text>
        <TextInput value={name} onChangeText={setName} placeholder="e.g. Car wash" placeholderTextColor={colors.textTertiary} style={styles.textInput} accessibilityLabel="Name" />
      </View>
      <View style={{ flexDirection: 'row', gap: space(3) }}>
        <BigInput label="Amount each time" value={amount} onChange={(t) => {
            setError(null);
            setAmount(t);
          }} prefix={u.symSuffix ? undefined : u.sym} suffix={u.symSuffix ? u.sym : undefined} />
      </View>
      <View style={{ gap: space(2) }}>
        <Text style={type.label}>Repeats every</Text>
        <Segmented
          options={[
            { value: 'miles', label: u.unit === 'km' ? 'Kilometres' : 'Miles' },
            { value: 'time', label: 'Time' },
          ]}
          value={kind}
          onChange={setKind}
        />
      </View>
      {kind === 'miles' ? (
        <View style={{ flexDirection: 'row' }}>
          <BigInput label={`Every how many ${u.distWord}`} value={everyDist} onChange={(t) => {
              setError(null);
              setEveryDist(t);
            }} suffix={u.unit} integer />
        </View>
      ) : (
        <View style={{ gap: space(3) }}>
          <View style={{ flexDirection: 'row' }}>
            <BigInput label="Every" value={everyN} onChange={(t) => {
                setError(null);
                setEveryN(t);
              }} integer />
          </View>
          <Segmented
            options={(['day', 'week', 'month', 'year'] as TimeUnit[]).map((x) => ({ value: x, label: UNIT_WORD[x][parseLocaleNumber(everyN) === 1 ? 0 : 1] }))}
            value={timeUnit}
            onChange={setTimeUnit}
          />
          {askWeekly ? (
            <View style={styles.askBox}>
              <Text style={type.bodyStrong}>One question, asked once</Text>
              <Text style={[type.small, { marginTop: 2, marginBottom: space(3) }]}>
                To spread a monthly or yearly cost over your {u.distWord}, about how far do you drive in a typical week? After two weeks of daily logs, the app uses your log instead.
              </Text>
              <View style={{ flexDirection: 'row' }}>
                <BigInput small label="Typical week" value={weekly} onChange={setWeekly} suffix={u.unit} integer />
              </View>
            </View>
          ) : null}
        </View>
      )}
      {ReceiptPicker.available ? (
        <View style={{ gap: space(2) }}>
          <Text style={type.label}>Receipt photo (optional)</Text>
          {receipt ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
              <Image source={{ uri: receipt }} style={styles.receipt} resizeMode="cover" accessibilityLabel="Receipt photo" />
              <Button
                label="Remove photo"
                variant="ghost"
                size="sm"
                onPress={() => {
                  if (receipt === picked.current) {
                    void ReceiptPicker.remove(receipt);
                    picked.current = null;
                  }
                  setReceipt(null);
                }}
              />
            </View>
          ) : (
            <Button
              label="Add receipt photo"
              variant="secondary"
              size="sm"
              onPress={async () => {
                const uri = await ReceiptPicker.pick();
                if (!uri) return;
                if (picked.current) void ReceiptPicker.remove(picked.current);
                picked.current = uri;
                setReceipt(uri);
              }}
            />
          )}
        </View>
      ) : null}
      {error ? <Text style={[type.small, { color: colors.ok }]}>{error}</Text> : null}
      <Button label={initial ? 'Save changes' : 'Add expense'} onPress={() => void save()} loading={busy} />
      {initial ? (
        <Button
          label="Delete this expense"
          variant="danger"
          onPress={() =>
            Alert.alert('Delete this expense?', 'Its receipt photo is deleted too.', [
              { text: 'Keep it', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  await removeExpense(initial.id);
                  onSaved();
                },
              },
            ])
          }
        />
      ) : null}
    </View>
  );
}

function WeeklyMilesRow({ u, value, needed, onSave }: { u: Units; value: number | null; needed: boolean; onSave: (mi: number | null) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  if (value == null && !editing && !needed) return null;
  return (
    <View style={styles.weeklyRow}>
      {editing ? (
        <>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <BigInput small label="Typical week" value={text} onChange={setText} suffix={u.unit} integer />
          </View>
          <Button
            label="Save"
            size="sm"
            onPress={async () => {
              const n = parseLocaleNumber(text);
              await onSave(n > 0 ? fromUnit(n, u.unit) : null);
              setEditing(false);
            }}
            style={{ alignSelf: 'flex-end' }}
          />
        </>
      ) : (
        <Pressable
          onPress={() => {
            setText(value != null ? String(Math.round(toUnit(value, u.unit))) : '');
            setEditing(true);
          }}
          accessibilityRole="button"
          style={{ flex: 1 }}
        >
          <Text style={type.small}>
            {value != null ? `Typical week: ${dist(value, u)} ` : `Some costs need your typical weekly ${u.distWord}. `}
            <Text style={styles.link}>{value != null ? 'Change' : 'Set it'}</Text>
          </Text>
          <Text style={type.tiny}>Used for monthly and yearly costs until you have two weeks of daily logs.</Text>
        </Pressable>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------------------
// Bottom sheet
// ---------------------------------------------------------------------------------------

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space(4) }]}>
        <View style={styles.grabber} />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space(4) }}>
          <Text style={[type.h2, { flex: 1 }]}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={styles.link}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 560 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  rateNum: { fontSize: 48, fontWeight: '700', letterSpacing: -1.6, fontVariant: ['tabular-nums'], marginTop: space(1) },
  split: { borderRadius: radius.md, backgroundColor: colors.bgElevated, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space(4) },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3), minHeight: 56 },
  splitDot: { width: 8, height: 8, borderRadius: 4 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  tiles: { flexDirection: 'row', gap: space(2), marginTop: space(3) },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3), minHeight: 60 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  dayBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceHi },
  dayChevron: { color: colors.text, fontSize: 24, fontWeight: '300', marginTop: -3 },
  bigBox: {
    marginTop: space(2),
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderHi,
    backgroundColor: colors.bgElevated,
    paddingHorizontal: space(3),
  },
  bigInput: { flex: 1, minWidth: 0, color: colors.text, fontSize: 24, fontWeight: '700', paddingVertical: 8, fontVariant: ['tabular-nums'] },
  affix: { color: colors.textTertiary, fontSize: 15, fontWeight: '600', marginHorizontal: 3 },
  link: { color: colors.accent, fontWeight: '600', fontSize: 14 },
  catWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  catChip: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderHi, backgroundColor: colors.surfaceHi, paddingHorizontal: 14, paddingVertical: 9, minHeight: 40, justifyContent: 'center' },
  textInput: {
    marginTop: space(2),
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderHi,
    backgroundColor: colors.bgElevated,
    color: colors.text,
    fontSize: 16,
    fontWeight: '500',
    paddingHorizontal: space(4),
  },
  askBox: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.accentLine, backgroundColor: colors.accentSoft, padding: space(4) },
  receipt: { width: 72, height: 96, borderRadius: radius.sm, backgroundColor: colors.raised },
  weeklyRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(3), paddingHorizontal: space(1) },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)' },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderHi,
    paddingHorizontal: space(5),
    paddingTop: space(3),
  },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.raised, marginBottom: space(4) },
});
