import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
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
import {
  Btn,
  ChoiceChips,
  color,
  Empty,
  FigureInput,
  font,
  Glyph,
  List,
  MetricTiles,
  Page,
  Panel,
  radius,
  RateTag,
  Section,
  Segment,
  Sheet,
  space,
  Stepper,
  TextAction,
  TextBox,
} from '../ds';
import { dayToTs, fmtDay, parseLocaleNumber, shiftDay } from '../format';

/**
 * vc14 "My car": the Real Cost Engine's screen. vc15: redesigned layout (rate gauge with a
 * gas / wear split bar, fast log card with big figure inputs, 2×2 summary grid, lists).
 * All logic below (draft parsing, validation, receipt clean-up, the weekly-miles question)
 * is unchanged from vc14.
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
    <Page eyebrow="Your real cost per mile" title="My car">
      <RateCard basis={basis} u={u} expensesCount={expenses.length} />

      <Section title="Log a day">
        <LogForm u={u} onSave={(e) => addLog(e)} />
      </Section>

      <Section title="Summary">
        <Segment
          options={[
            { value: 'week', label: 'This week' },
            { value: 'month', label: 'This month' },
            { value: 'year', label: 'This year' },
          ]}
          value={period}
          onChange={setPeriod}
        />
        <View style={{ gap: space.xs, marginTop: space.sm }}>
          <MetricTiles
            items={[
              { label: 'Driven', value: dist(summary.miles, u), sub: `${summary.days} day${summary.days === 1 ? '' : 's'} logged` },
              { label: 'Gas', value: money(summary.gas, u), sub: summary.trips ? `${summary.trips} trips` : 'Trips not logged' },
            ]}
          />
          <MetricTiles
            items={[
              { label: 'Expenses', value: summary.expenses != null ? money(summary.expenses, u) : '—', sub: summary.expenses != null ? 'Spread over these miles' : 'Add them below' },
              {
                label: `Real cost per ${u.unit}`,
                value: summary.realPerMile != null ? perUnit(summary.realPerMile, u, 2) : '—',
                sub: summary.realPerMile != null ? 'Gas + expenses' : 'Log gas to see it',
              },
            ]}
          />
        </View>
      </Section>

      <Section title="Expenses" action={{ label: 'Add', onPress: () => setExpenseSheet('new') }}>
        {expenses.length === 0 ? (
          <Panel pad="lg">
            <Text style={font.body}>
              Add what your car costs besides gas: an oil change every few thousand {u.distWord}, insurance every month, tires, brakes, registration.
            </Text>
            <Btn label="Add an expense" kind="secondary" icon={<Glyph.Plus size={14} />} onPress={() => setExpenseSheet('new')} style={{ marginTop: space.md }} />
          </Panel>
        ) : (
          <>
            <List>
              {expenses.map((e) => (
                <ExpenseRow key={e.id} e={e} u={u} basis={basis} onPress={() => setExpenseSheet(e)} />
              ))}
            </List>
            <Btn label="Add an expense" kind="secondary" icon={<Glyph.Plus size={14} />} onPress={() => setExpenseSheet('new')} style={{ marginTop: space.xs }} />
          </>
        )}
        <WeeklyMilesRow
          u={u}
          value={profile.typicalWeeklyMiles}
          needed={basis.skipped.some((x) => x.why === 'needs_mileage')}
          onSave={setTypicalWeeklyMiles}
        />
      </Section>

      <Section title="Daily log">
        {logs.length === 0 ? (
          <Panel pad="none">
            <Empty
              glyph={<Glyph.Car size={30} tint={color.text3} />}
              title="Nothing logged yet"
              body={`Until you log your days, offers use your fixed car cost of ${perUnit(basis.defaultPerMile, u, 2)} from Settings.`}
            />
          </Panel>
        ) : (
          <>
            <List>
              {logs.slice(0, MAX_LOG_ROWS).map((l) => (
                <Pressable
                  key={l.id}
                  onPress={() => setEditingLog(l)}
                  accessibilityRole="button"
                  accessibilityLabel={`${fmtDay(dayToTs(l.day))}, ${dist(l.miles, u)}, gas ${money(l.gas, u)}. Edit`}
                  style={({ pressed }) => [styles.logRow, pressed && { backgroundColor: color.layer2 }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={font.bodyStrong}>{fmtDay(dayToTs(l.day))}</Text>
                    <Text style={font.caption}>
                      {dist(l.miles, u)}
                      {l.trips ? ` · ${l.trips} trips` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={font.statSm}>{money(l.gas, u)}</Text>
                    <Text style={font.caption}>{l.gas > 0 ? `${perUnit(l.gas / l.miles, u, 3)} gas` : 'No fill-up'}</Text>
                  </View>
                </Pressable>
              ))}
            </List>
            {logs.length > MAX_LOG_ROWS ? <Text style={[font.caption, { marginTop: space.xs }]}>Showing the latest {MAX_LOG_ROWS} days.</Text> : null}
          </>
        )}
      </Section>

      <View style={styles.privacy}>
        <Glyph.Lock size={16} tint={color.text3} />
        <Text style={[font.caption, { flex: 1 }]}>Your log, expenses and receipt photos are stored only on this phone. They are never synced or exported.</Text>
      </View>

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
    </Page>
  );
}

// ---------------------------------------------------------------------------------------
// Rate card
// ---------------------------------------------------------------------------------------

function RateCard({ basis, u, expensesCount }: { basis: CostBasis; u: Units; expensesCount: number }) {
  const real = basis.source !== 'default';
  const fuelShare = basis.perMile > 0 ? Math.max(0.04, Math.min(0.96, basis.fuelPerMile / basis.perMile)) : 0.5;
  return (
    <Panel pad="lg" style={{ borderRadius: radius.xl }}>
      <Text style={font.overline}>{real ? `Offers are graded with your cost per ${u.unit}` : `Offers are graded with the default cost per ${u.unit}`}</Text>
      <Text style={[font.hero, { color: real ? color.text : color.text2, marginTop: space.xxs }]} adjustsFontSizeToFit numberOfLines={1}>
        {perUnit(basis.perMile, u, 2)}
      </Text>
      <View style={{ marginTop: space.sm }}>
        <RateTag text={rateBadge(basis, u.fmt)} source={basis.source} />
      </View>

      {/* Gas vs wear & expenses, as one proportional bar */}
      <View style={styles.splitBar}>
        <View style={{ flex: fuelShare, backgroundColor: basis.fuelFrom === 'log' ? color.text : color.layer4 }} />
        <View style={{ flex: 1 - fuelShare, backgroundColor: basis.wearFrom === 'expenses' ? color.info : color.layer3 }} />
      </View>
      <SplitRow
        label="Gas"
        swatch={basis.fuelFrom === 'log' ? color.text : color.layer4}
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
        swatch={basis.wearFrom === 'expenses' ? color.info : color.layer3}
        value={perUnit(basis.wearPerMile, u)}
        sub={
          basis.wearFrom === 'expenses'
            ? `${basis.parts.length} expense${basis.parts.length === 1 ? '' : 's'}${basis.skipped.length ? ` · ${basis.skipped.length} not counted yet` : ''}`
            : expensesCount > 0
              ? 'Default share · set your typical weekly miles below'
              : 'Default share · add your expenses below'
        }
        real={basis.wearFrom === 'expenses'}
      />
      <Text style={[font.caption, { marginTop: space.sm }]}>Net pay = fare − distance × this rate. Your Great and Bad thresholds don't change.</Text>
    </Panel>
  );
}

function SplitRow({ label, value, sub, real, swatch }: { label: string; value: string; sub: string; real: boolean; swatch: string }) {
  return (
    <View style={styles.splitRow}>
      <View style={[styles.swatch, { backgroundColor: swatch }]} />
      <View style={{ flex: 1 }}>
        <Text style={font.bodyStrong}>
          {label}
          <Text style={[font.caption, { color: real ? color.great : color.text3 }]}>{real ? '  yours' : '  default'}</Text>
        </Text>
        <Text style={[font.caption, { marginTop: 2 }]} numberOfLines={2}>
          {sub}
        </Text>
      </View>
      <Text style={font.statSm}>{value}</Text>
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
    <Panel pad="lg" style={{ gap: space.lg }}>
      <Stepper
        label={fmtDay(dayToTs(d.day))}
        onPrev={() => set({ day: shiftDay(d.day, -1) })}
        onNext={() => d.day < today && set({ day: shiftDay(d.day, 1) })}
        nextDisabled={d.day >= today}
        prevLabel="Previous day"
        nextLabel="Next day"
      />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <FigureInput label={u.unit === 'km' ? 'Kilometres driven' : 'Miles driven'} value={d.dist} onChange={(t) => set({ dist: t })} suffix={u.unit} />
        <FigureInput label="Gas money spent" value={d.gas} onChange={(t) => set({ gas: t })} prefix={u.symSuffix ? undefined : u.sym} suffix={u.symSuffix ? u.sym : undefined} placeholder="0" />
      </View>
      {more ? (
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <FigureInput compact label={u.volume === 'L' ? 'Litres' : 'Gallons'} value={d.vol} onChange={(t) => set({ vol: t })} />
          <FigureInput compact label={u.volume === 'L' ? 'Price / litre' : 'Price / gal'} value={d.price} onChange={(t) => set({ price: t })} />
          <FigureInput compact label="Trips" value={d.trips} onChange={(t) => set({ trips: t })} integer />
        </View>
      ) : (
        <TextAction label="+ Gallons, price per gallon, trips (optional)" onPress={() => setMore(true)} />
      )}
      {more && !d.gas && parseLocaleNumber(d.vol) > 0 && parseLocaleNumber(d.price) > 0 ? (
        <Text style={font.caption}>Gas money will be {money(Math.round(parseLocaleNumber(d.vol) * parseLocaleNumber(d.price) * 100) / 100, u)}.</Text>
      ) : null}
      <Btn label={saveLabel} size="lg" onPress={() => void save()} loading={busy} />
      {msg ? <Text style={[font.bodyStrong, { color: msg.ok ? color.great : color.warn, fontSize: 15 }]}>{msg.text}</Text> : null}
    </Panel>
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
          <Btn
            label="Delete this day"
            kind="danger"
            style={{ marginTop: space.sm }}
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

function ExpenseRow({ e, u, basis, onPress }: { e: ExpenseEntry; u: Units; basis: CostBasis; onPress: () => void }) {
  const pm = expensePerMile(e, basis);
  const skipped = basis.skipped.find((s) => s.id === e.id);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${e.name}, ${money(e.amount, u)} ${repeatText(e, u)}. Edit`}
      style={({ pressed }) => [styles.logRow, pressed && { backgroundColor: color.layer2 }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={font.bodyStrong}>
          {e.name}
          {e.receiptUri ? <Text style={[font.caption, { color: color.text2 }]}>  · receipt</Text> : null}
        </Text>
        <Text style={font.caption}>
          {money(e.amount, u)} {repeatText(e, u)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {pm != null ? (
          <Text style={font.statSm}>{perUnit(pm, u)}</Text>
        ) : (
          <Text style={[font.caption, { color: color.warn, textAlign: 'right' }]}>{skipped?.why === 'needs_mileage' ? 'Needs weekly\nmiles' : 'Not counted'}</Text>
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
    <View style={{ gap: space.lg }}>
      <ChoiceChips
        options={(Object.keys(CATEGORY_LABEL) as ExpenseCategory[]).map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))}
        value={category}
        onChange={pickCategory}
      />
      <List>
        <TextBox label="Name" value={name} onChangeText={setName} placeholder="e.g. Car wash" autoCapitalize="sentences" />
      </List>
      <View style={{ flexDirection: 'row' }}>
        <FigureInput
          label="Amount each time"
          value={amount}
          onChange={(t) => {
            setError(null);
            setAmount(t);
          }}
          prefix={u.symSuffix ? undefined : u.sym}
          suffix={u.symSuffix ? u.sym : undefined}
        />
      </View>
      <View style={{ gap: space.xs }}>
        <Text style={font.overline}>Repeats every</Text>
        <Segment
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
          <FigureInput
            label={`Every how many ${u.distWord}`}
            value={everyDist}
            onChange={(t) => {
              setError(null);
              setEveryDist(t);
            }}
            suffix={u.unit}
            integer
          />
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row' }}>
            <FigureInput
              label="Every"
              value={everyN}
              onChange={(t) => {
                setError(null);
                setEveryN(t);
              }}
              integer
            />
          </View>
          <Segment
            options={(['day', 'week', 'month', 'year'] as TimeUnit[]).map((x) => ({ value: x, label: UNIT_WORD[x][parseLocaleNumber(everyN) === 1 ? 0 : 1] }))}
            value={timeUnit}
            onChange={setTimeUnit}
          />
          {askWeekly ? (
            <Panel pad="md" tint={color.infoSoft}>
              <Text style={[font.bodyStrong, { color: color.info }]}>One question, asked once</Text>
              <Text style={[font.body, { fontSize: 15, lineHeight: 21, marginTop: 2, marginBottom: space.sm, color: color.text }]}>
                To spread a monthly or yearly cost over your {u.distWord}, about how far do you drive in a typical week? After two weeks of daily logs, the app uses your log instead.
              </Text>
              <View style={{ flexDirection: 'row' }}>
                <FigureInput compact label="Typical week" value={weekly} onChange={setWeekly} suffix={u.unit} integer />
              </View>
            </Panel>
          ) : null}
        </View>
      )}
      {ReceiptPicker.available ? (
        <View style={{ gap: space.xs }}>
          <Text style={font.overline}>Receipt photo (optional)</Text>
          {receipt ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Image source={{ uri: receipt }} style={styles.receipt} resizeMode="cover" accessibilityLabel="Receipt photo" />
              <Btn
                label="Remove photo"
                kind="plain"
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
            <Btn
              label="Add receipt photo"
              kind="secondary"
              size="sm"
              icon={<Glyph.Plus size={12} />}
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
      {error ? <Text style={[font.bodyStrong, { color: color.warn, fontSize: 15 }]}>{error}</Text> : null}
      <Btn label={initial ? 'Save changes' : 'Add expense'} size="lg" onPress={() => void save()} loading={busy} />
      {initial ? (
        <Btn
          label="Delete this expense"
          kind="danger"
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
            <FigureInput compact label="Typical week" value={text} onChange={setText} suffix={u.unit} integer />
          </View>
          <Btn
            label="Save"
            size="sm"
            onPress={async () => {
              const n = parseLocaleNumber(text);
              await onSave(n > 0 ? fromUnit(n, u.unit) : null);
              setEditing(false);
            }}
            style={{ alignSelf: 'flex-end', minHeight: 52 }}
          />
        </>
      ) : (
        <Pressable
          onPress={() => {
            setText(value != null ? String(Math.round(toUnit(value, u.unit))) : '');
            setEditing(true);
          }}
          accessibilityRole="button"
          style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.7 }]}
        >
          <Text style={[font.body, { fontSize: 15 }]}>
            {value != null ? `Typical week: ${dist(value, u)} ` : `Some costs need your typical weekly ${u.distWord}. `}
            <Text style={{ color: color.info, fontWeight: '600' }}>{value != null ? 'Change' : 'Set it'}</Text>
          </Text>
          <Text style={font.caption}>Used for monthly and yearly costs until you have two weeks of daily logs.</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  splitBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, marginTop: space.lg, marginBottom: space.xs },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 56, paddingVertical: space.xs },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 64, paddingVertical: space.sm, paddingHorizontal: space.lg },
  receipt: { width: 72, height: 96, borderRadius: radius.sm, backgroundColor: color.layer3 },
  weeklyRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, paddingHorizontal: space.xxs },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xxl, paddingHorizontal: space.xxs },
});
