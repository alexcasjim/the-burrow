import { daySpan, shiftDay } from '../calendar/time.ts';

/**
 * Mascotas phase 2: the pure inventory, weight and spending rules. No database,
 * no clock: every function is handed the day it is asked about.
 */

export type SupplyMode = 'consumible' | 'periodico';
export type SupplyState = 'ok' | 'poco' | 'agotado';

export type SupplyRule = {
  mode: SupplyMode;
  unit_days: number;
  units_closed: number;
  opened_day: string | null;
  last_used_day: string | null;
  warn_days: number;
};

const between = (from: string, to: string) => daySpan(from, to) - 1;

/** Whole days of stock left (rounded down). */
export function supplyDaysLeft(s: SupplyRule, today: string): number {
  const closed = s.units_closed * s.unit_days;
  let current = 0;
  if (s.mode === 'consumible') {
    if (s.opened_day) current = Math.max(0, s.unit_days - between(s.opened_day, today));
  } else if (s.last_used_day) {
    current = Math.max(0, s.unit_days - between(s.last_used_day, today));
  } else {
    return Math.floor(closed);
  }
  return Math.floor(current + closed);
}

export function supplyState(daysLeft: number, warnDays: number): SupplyState {
  return daysLeft <= 0 ? 'agotado' : daysLeft <= warnDays ? 'poco' : 'ok';
}

export const supplyPercent = (daysLeft: number) => Math.max(0, Math.min(100, Math.round((daysLeft / 30) * 100)));

/** The day a periodic supply is next used: last use + its rhythm, or today if never used. */
export function nextUseDay(s: Pick<SupplyRule, 'mode' | 'unit_days' | 'last_used_day'>, today: string): string | null {
  if (s.mode !== 'periodico') return null;
  return s.last_used_day ? shiftDay(s.last_used_day, Math.round(s.unit_days)) : today;
}

export function supplyView(s: SupplyRule, today: string) {
  const days_left = supplyDaysLeft(s, today);
  return { days_left, state: supplyState(days_left, s.warn_days), percent: supplyPercent(days_left), next_use_day: nextUseDay(s, today) };
}

const KG = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** The alert for a big jump between the last two weigh-ins (oldest first), or null. */
export function weightAlert(weights: readonly { day: string; kg: number }[]): string | null {
  if (weights.length < 2) return null;
  const prev = weights[weights.length - 2]!;
  const last = weights[weights.length - 1]!;
  const delta = (last.kg - prev.kg) / prev.kg;
  if (Math.abs(delta) < 0.1) return null;
  const pct = Math.round(Math.abs(delta) * 100);
  return `${delta < 0 ? 'Bajó' : 'Subió'} ${pct} % desde la pesada anterior (${KG(prev.kg)} → ${KG(last.kg)} kg) — considera consultarlo con el vet`;
}

export const monthOf = (day: string) => day.slice(0, 7);

export function prevMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export type ExpenseLite = { day: string; amount_crc: number; category: string; pet_id: string | null };

export function monthSummary(
  expenses: readonly ExpenseLite[], month: string, petNames: ReadonlyMap<string, string>,
) {
  const prev = prevMonth(month);
  const inMonth = expenses.filter((e) => monthOf(e.day) === month);
  const total = inMonth.reduce((n, e) => n + e.amount_crc, 0);
  const prev_total = expenses.filter((e) => monthOf(e.day) === prev).reduce((n, e) => n + e.amount_crc, 0);
  const cat = new Map<string, number>();
  const pets = new Map<string | null, number>();
  for (const e of inMonth) {
    cat.set(e.category, (cat.get(e.category) ?? 0) + e.amount_crc);
    pets.set(e.pet_id, (pets.get(e.pet_id) ?? 0) + e.amount_crc);
  }
  return {
    month, total, prev_month: prev, prev_total,
    delta_pct: prev_total === 0 ? null : Math.round(((total - prev_total) / prev_total) * 100),
    by_category: [...cat].map(([category, t]) => ({ category, total: t })).filter((c) => c.total > 0)
      .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category)),
    by_pet: [...pets].map(([pet_id, t]) => ({ pet_id, name: pet_id === null ? 'De la casa' : (petNames.get(pet_id) ?? pet_id), total: t }))
      .filter((p) => p.total > 0).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}
