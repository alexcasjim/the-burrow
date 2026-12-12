import { daySpan, shiftDay } from '../calendar/time.ts';

/**
 * Mascotas: the pure "what is due" rules. No database, no clock: every
 * function is handed the day it is asked about.
 */

export type Slot = 'manana' | 'noche';
export type Species = 'perro' | 'gato' | 'otro';
export type Every = 'diaria' | 'semanal' | 'mensual' | 'unica';

export const SLOTS: readonly Slot[] = ['manana', 'noche'];

export type MedRule = {
  every: Every;
  start_day: string;
  end_day: string | null;
  /** The house day the medicine was stopped on, or null. */
  stopped_day: string | null;
};

/** Active on `day`: started, not ended, and not stopped on or before it. */
export function medActiveOn(med: MedRule, day: string): boolean {
  if (med.start_day > day) return false;
  if (med.end_day !== null && day > med.end_day) return false;
  if (med.stopped_day !== null && med.stopped_day <= day) return false;
  return true;
}

function daysInMonth(day: string): number {
  const [y, m] = day.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Whether the medicine falls due on `day` (active, and on its rhythm). */
export function medDueOn(med: MedRule, day: string): boolean {
  if (!medActiveOn(med, day)) return false;
  switch (med.every) {
    case 'diaria':
      return true;
    case 'unica':
      return day === med.start_day;
    case 'semanal':
      return (daySpan(med.start_day, day) - 1) % 7 === 0;
    case 'mensual': {
      const wanted = Number(med.start_day.slice(8, 10));
      return Number(day.slice(8, 10)) === Math.min(wanted, daysInMonth(day));
    }
  }
}

/** The stored comma list as clock times; '' stands for "any time of day". */
export function parseTimes(times: string): string[] {
  return times.split(',').map((t) => t.trim()).filter(Boolean);
}

/** The dose times due on a due day: one per entry, or a single '' when none are set. */
export function doseTimes(times: string): string[] {
  const list = parseTimes(times);
  return list.length ? list : [''];
}

export function walkSlots(walksPerDay: number): Slot[] {
  return walksPerDay >= 2 ? ['manana', 'noche'] : walksPerDay === 1 ? ['manana'] : [];
}

/** One feeding block per species that has at least one pet, in a stable order. */
export function mealBlocks(speciesOfPets: readonly Species[]): Species[] {
  const present = new Set(speciesOfPets);
  return (['perro', 'gato', 'otro'] as const).filter((s) => present.has(s));
}

export type CareState = 'ok' | 'soon' | 'overdue';
export const SOON_DAYS = 30;

export function careState(nextDay: string | null, today: string): CareState | null {
  if (!nextDay) return null;
  if (nextDay < today) return 'overdue';
  return nextDay <= shiftDay(today, SOON_DAYS) ? 'soon' : 'ok';
}

export type CareRow = { id: string; pet_id: string; kind: string; name: string; given_day: string; next_day: string | null; created_at: string };

export const careKey = (row: Pick<CareRow, 'pet_id' | 'kind' | 'name'>) =>
  `${row.pet_id}\u0000${row.kind}\u0000${row.name.trim().toLowerCase()}`;

/** The latest row per (pet, kind, name): the one whose next_day is still the live reminder. */
export function latestCare<T extends CareRow>(rows: readonly T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const key = careKey(row);
    const best = latest.get(key);
    if (!best || `${row.given_day}|${row.created_at}|${row.id}` > `${best.given_day}|${best.created_at}|${best.id}`) {
      latest.set(key, row);
    }
  }
  return latest;
}

/** "Salud próxima": latest rows with a next_day, soonest first (overdue lead). */
export function upcomingCare<T extends CareRow>(rows: readonly T[]): T[] {
  return [...latestCare(rows).values()]
    .filter((row) => row.next_day !== null)
    .sort((a, b) => (a.next_day! < b.next_day! ? -1 : a.next_day! > b.next_day! ? 1 : a.id < b.id ? -1 : 1));
}

export const SKIP_WINDOW_SLOTS = 6;
export const SKIP_ALERT_AT = 2;

/**
 * The "no comió" count for one pet: the skips among the last six recorded
 * meal slots of its block (three days of two slots; a slot nobody recorded does not count).
 * `recorded` holds the block's recorded `day|slot` keys; `skipped` this pet's.
 */
export function skipCount(recorded: readonly { day: string; slot: Slot }[], skipped: ReadonlySet<string>): number {
  const order = (r: { day: string; slot: Slot }) => `${r.day}|${r.slot === 'manana' ? 0 : 1}`;
  const last = [...recorded].sort((a, b) => (order(a) < order(b) ? 1 : -1)).slice(0, SKIP_WINDOW_SLOTS);
  return last.filter((r) => skipped.has(`${r.day}|${r.slot}`)).length;
}

export const skipAlert = (count: number) => count >= SKIP_ALERT_AT;
