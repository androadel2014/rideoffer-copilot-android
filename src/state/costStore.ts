import type { AppSettings } from '../config/defaults';
import { gradingFor } from '../config/validate';
import {
  clearCostData,
  deleteCostLog,
  deleteExpense,
  getKv,
  insertCostLog,
  insertExpense,
  listCostLogs,
  listExpenses,
  setKv,
  updateCostLog,
  updateExpense,
} from '../db/database';
import {
  computeCostBasis,
  type CostBasis,
  type CostProfile,
  type DailyLogEntry,
  type ExpenseEntry,
} from '../engine/costEngine';
import { ReceiptPicker } from '../../modules/receipt-picker';
import { createStore } from './createStore';

/**
 * vc14 Real Cost Engine state: the daily log, the expenses book and the one-time
 * "typical weekly miles" answer. Everything lives in the local SQLite database only.
 * Nothing here is ever exported or synced.
 */
interface CostState {
  loaded: boolean;
  logs: DailyLogEntry[];
  expenses: ExpenseEntry[];
  profile: CostProfile;
}

export const costStore = createStore<CostState>({
  loaded: false,
  logs: [],
  expenses: [],
  profile: { typicalWeeklyMiles: null },
});

const PROFILE_KEY = 'cost.profile.v1';

export async function loadCosts(): Promise<void> {
  let logs: DailyLogEntry[] = [];
  let expenses: ExpenseEntry[] = [];
  let profile: CostProfile = { typicalWeeklyMiles: null };
  try {
    [logs, expenses] = await Promise.all([listCostLogs(), listExpenses()]);
  } catch {
    /* empty book → fixed default, exactly as before */
  }
  try {
    const raw = await getKv(PROFILE_KEY);
    const p = raw ? JSON.parse(raw) : {};
    const w = Number(p?.typicalWeeklyMiles);
    profile = { typicalWeeklyMiles: Number.isFinite(w) && w > 0 ? w : null };
  } catch {
    /* keep null */
  }
  costStore.set({ loaded: true, logs, expenses, profile });
}

// Memoized: the live pipeline asks for this on every offer card.
let memo: { logs: DailyLogEntry[]; expenses: ExpenseEntry[]; profile: CostProfile; def: number; basis: CostBasis } | null = null;

/** The driver's learned cost basis for his home market (the fixed default when nothing is logged). */
export function learnedBasis(settings: Pick<AppSettings, 'grading' | 'market'>): CostBasis {
  const { logs, expenses, profile } = costStore.get();
  const def = gradingFor(settings, settings.market.home).costPerMile;
  if (memo && memo.logs === logs && memo.expenses === expenses && memo.profile === profile && memo.def === def) return memo.basis;
  const basis = computeCostBasis(logs, expenses, profile, def);
  memo = { logs, expenses, profile, def, basis };
  return basis;
}

export async function addLog(e: Omit<DailyLogEntry, 'id'>): Promise<void> {
  const id = await insertCostLog(e);
  costStore.set((s) => ({ logs: sortLogs([{ ...e, id }, ...s.logs]) }));
}

export async function saveLog(e: DailyLogEntry): Promise<void> {
  await updateCostLog(e);
  costStore.set((s) => ({ logs: sortLogs(s.logs.map((l) => (l.id === e.id ? e : l))) }));
}

export async function removeLog(id: number): Promise<void> {
  await deleteCostLog(id);
  costStore.set((s) => ({ logs: s.logs.filter((l) => l.id !== id) }));
}

export async function addExpense(e: Omit<ExpenseEntry, 'id'>): Promise<void> {
  const id = await insertExpense(e);
  costStore.set((s) => ({ expenses: [...s.expenses, { ...e, id }] }));
}

export async function saveExpense(e: ExpenseEntry): Promise<void> {
  const prev = costStore.get().expenses.find((x) => x.id === e.id);
  await updateExpense(e);
  if (prev?.receiptUri && prev.receiptUri !== e.receiptUri) void ReceiptPicker.remove(prev.receiptUri);
  costStore.set((s) => ({ expenses: s.expenses.map((x) => (x.id === e.id ? e : x)) }));
}

export async function removeExpense(id: number): Promise<void> {
  const prev = costStore.get().expenses.find((x) => x.id === id);
  await deleteExpense(id);
  if (prev?.receiptUri) void ReceiptPicker.remove(prev.receiptUri);
  costStore.set((s) => ({ expenses: s.expenses.filter((x) => x.id !== id) }));
}

export async function setTypicalWeeklyMiles(miles: number | null): Promise<void> {
  const profile: CostProfile = { typicalWeeklyMiles: miles != null && miles > 0 ? miles : null };
  await setKv(PROFILE_KEY, JSON.stringify(profile));
  costStore.set({ profile });
}

export async function eraseCostData(): Promise<void> {
  const receipts = costStore.get().expenses.map((e) => e.receiptUri).filter(Boolean);
  await clearCostData();
  await setKv(PROFILE_KEY, JSON.stringify({ typicalWeeklyMiles: null }));
  for (const r of receipts) void ReceiptPicker.remove(r);
  costStore.set({ logs: [], expenses: [], profile: { typicalWeeklyMiles: null } });
}

function sortLogs(logs: DailyLogEntry[]): DailyLogEntry[] {
  return [...logs].sort((a, b) => (a.day === b.day ? b.id - a.id : a.day < b.day ? 1 : -1));
}
