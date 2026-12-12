import type {
  MascotaApptKind,
  MascotaCareKind,
  MascotaDone,
  MascotaEvery,
  MascotaMed,
  MascotaPet,
  MascotaSlot,
  MascotaSpecies,
  MascotasState,
} from './api.ts';

/**
 * MASCOTAS — the pure words and dates of the pets module (Spanish, Costa Rica).
 *
 * A date-only string ("2026-12-18") is a LOCAL day, never an instant: it is split into its numbers and counted with
 * integer arithmetic, so no timezone can move it a day (the `new Date('2026-12-18')` UTC trap). An instant (a done-at
 * ISO string) is shown in the viewer's own local time. No React in this file.
 */

const WEEKDAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;
const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] as const;
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;
const MONTHS_LONG = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const;

export type DayParts = { y: number; m: number; d: number };

/** "2026-12-18" to its numbers; null for anything that is not a real calendar day. */
export function parseDay(day: string | null | undefined): DayParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '');
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** The viewer's local calendar day as YYYY-MM-DD. */
export function localDay(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function dayIndex(parts: DayParts): number {
  return Math.round(Date.UTC(parts.y, parts.m - 1, parts.d) / 86_400_000);
}

/** Whole days from `from` to `to` (positive when `to` is later); null when either is not a day. */
export function daysBetween(from: string, to: string): number | null {
  const a = parseDay(from);
  const b = parseDay(to);
  return a && b ? dayIndex(b) - dayIndex(a) : null;
}

function weekdayIndex(parts: DayParts): number {
  return new Date(Date.UTC(parts.y, parts.m - 1, parts.d)).getUTCDay();
}

/** "vie 18 dic". */
export function formatDay(day: string): string {
  const p = parseDay(day);
  if (!p) return day;
  return `${WEEKDAYS_SHORT[weekdayIndex(p)]} ${p.d} ${MONTHS_SHORT[p.m - 1]}`;
}

/** "18 dic 2026". */
export function formatDayYear(day: string | null): string {
  const p = parseDay(day);
  if (!p) return '—';
  return `${p.d} ${MONTHS_SHORT[p.m - 1]} ${p.y}`;
}

/** "Viernes 11 de diciembre". */
export function formatLongDay(day: string): string {
  const p = parseDay(day);
  if (!p) return day;
  const word = WEEKDAYS_LONG[weekdayIndex(p)]!;
  return `${word.charAt(0).toUpperCase()}${word.slice(1)} ${p.d} de ${MONTHS_LONG[p.m - 1]}`;
}

/** "10:00 a. m." from "10:00"; empty when there is no time. */
export function formatTime(time: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
  if (!match) return '';
  const h = Number(match[1]);
  const suffix = h < 12 ? 'a. m.' : 'p. m.';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${match[2]} ${suffix}`;
}

/** "vie 18 dic · 10:00 a. m." or "vie 18 dic · hora por confirmar". */
export function formatWhen(day: string, time: string): string {
  return `${formatDay(day)} · ${formatTime(time) || 'hora por confirmar'}`;
}

/** An instant in the viewer's local clock: "7:05 a. m.". */
export function formatClock(at: string): string {
  const instant = new Date(at);
  if (Number.isNaN(instant.getTime())) return '';
  return formatTime(`${instant.getHours()}:${String(instant.getMinutes()).padStart(2, '0')}`);
}

/** "Hoy, 7:05 a. m." / "Ayer, 8:05 p. m." / "mié 9 dic, 8:05 p. m." — `now` is passed so this stays pure. */
export function formatAt(at: string, now: Date = new Date()): string {
  const instant = new Date(at);
  if (Number.isNaN(instant.getTime())) return '';
  const gap = daysBetween(localDay(instant), localDay(now));
  const clock = formatClock(at);
  const when = gap === 0 ? 'Hoy' : gap === 1 ? 'Ayer' : formatDay(localDay(instant));
  return `${when}, ${clock}`;
}

/** "Hoy" / "Ayer" / "mié 9 dic" for a day relative to `today`. */
export function formatDayRelative(day: string, today: string): string {
  const gap = daysBetween(day, today);
  if (gap === 0) return 'Hoy';
  if (gap === 1) return 'Ayer';
  return formatDay(day);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The distance to a due day, in words: "hoy", "mañana", "en 7 días", "hace 5 días". */
export function distanceWords(today: string, day: string): string {
  const gap = daysBetween(today, day);
  if (gap === null) return '';
  if (gap === 0) return 'hoy';
  if (gap === 1) return 'mañana';
  if (gap === -1) return 'ayer';
  return gap > 0 ? `en ${gap} días` : `hace ${-gap} días`;
}

/** The badge on a health line: "Vencida hace 5 días", "Vence hoy", "Vence en 7 días", "En 40 días". */
export function careBadge(state: 'ok' | 'soon' | 'overdue' | null, today: string, nextDay: string | null): string {
  if (!nextDay) return '';
  const gap = daysBetween(today, nextDay);
  if (gap === null) return '';
  if (state === 'overdue' || gap < 0) return gap === -1 ? 'Vencida desde ayer' : `Vencida hace ${-gap} días`;
  if (gap === 0) return 'Vence hoy';
  if (gap === 1) return 'Vence mañana';
  return state === 'soon' ? `Vence en ${gap} días` : `En ${gap} días`;
}

/** "6 años aprox." from a YYYY / YYYY-MM / YYYY-MM-DD birthday; "8 meses aprox." under two years; '' when unknown. */
export function ageText(birthday: string | null, today: string): string {
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(birthday ?? '');
  const now = parseDay(today);
  if (!match || !now) return '';
  const y = Number(match[1]);
  const m = match[2] ? Number(match[2]) : 6;
  let months = (now.y - y) * 12 + (now.m - m);
  if (match[3] && now.d < Number(match[3])) months -= 1;
  if (months < 0) return '';
  const approx = match[2] && match[3] ? '' : ' aprox.';
  if (months < 24) return months < 1 ? 'Menos de un mes' : `${plural(months, 'mes', 'meses')}${approx}`;
  return `${plural(Math.floor(months / 12), 'año', 'años')}${approx}`;
}

export const SPECIES_LABEL: Record<MascotaSpecies, string> = { perro: 'Perro', gato: 'Gato', otro: 'Otro' };
export const SPECIES_EMOJI: Record<MascotaSpecies, string> = { perro: '🐕', gato: '🐈', otro: '🐾' };
export const SLOT_LABEL: Record<MascotaSlot, string> = { manana: 'Mañana', noche: 'Noche' };
export const APPT_KIND_LABEL: Record<MascotaApptKind, string> = { vet: 'Vet', groomer: 'Groomer', otro: 'Cita' };
export const CARE_KIND_LABEL: Record<MascotaCareKind, string> = {
  vacuna: 'Vacuna',
  desparasitacion_interna: 'Desparasitación interna',
  desparasitacion_externa: 'Desparasitación externa',
};
export const EVERY_LABEL: Record<MascotaEvery, string> = {
  diaria: 'Todos los días',
  semanal: 'Una vez por semana',
  mensual: 'Una vez al mes',
  unica: 'Una sola vez',
};

export function petEmoji(pet: Pick<MascotaPet, 'emoji' | 'species'>): string {
  return pet.emoji.trim() || SPECIES_EMOJI[pet.species];
}

/** "Perro · Zaguate" (breed left off when empty). */
export function speciesLine(pet: Pick<MascotaPet, 'species' | 'breed'>): string {
  return [SPECIES_LABEL[pet.species], pet.breed.trim()].filter(Boolean).join(' · ');
}

export function walksLabel(n: 0 | 1 | 2): string {
  return n === 2 ? 'Mañana y noche' : n === 1 ? 'Solo en la mañana' : 'Sin paseos';
}

/** The medicine's schedule in one line: "Todos los días · 8:00 a. m. y 8:00 p. m.". */
export function medSchedule(med: Pick<MascotaMed, 'every' | 'times'>): string {
  const times = med.times.map(formatTime).filter(Boolean);
  const list = times.length > 1 ? `${times.slice(0, -1).join(', ')} y ${times.at(-1)}` : times[0] ?? '';
  return [EVERY_LABEL[med.every], list].filter(Boolean).join(' · ');
}

/** Where the medicine stands: "Hasta el 30 dic", "Continuo", "Detenido". */
export function medSpan(med: Pick<MascotaMed, 'active' | 'end_day' | 'every'>): string {
  if (!med.active) return 'Detenido';
  if (med.every === 'unica') return 'Una sola vez';
  return med.end_day ? `Hasta el ${formatDay(med.end_day)}` : 'Continuo';
}

/** "Alex · 6:40 a. m." for a done mark, or just the clock when nobody is named. */
export function doneLine(done: MascotaDone): string {
  const clock = formatClock(done.at);
  return [done.by_name, clock].filter(Boolean).join(' · ');
}

/** A chip toggled in a "¿Quién no comió?" list; the list stays in the order the chips were first pressed. */
export function toggleId(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

/** "Michi no comió" / "Michi y Pelusa no comieron" / "Michi, Pelusa y Garfield no comieron". */
export function skippedLine(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} no comió`;
  return `${names.slice(0, -1).join(', ')} y ${names.at(-1)} no comieron`;
}

/** The button on a feeding row: "Ya comió", or "Ya comieron" with the count once someone is marked: "(5 de 6)". */
export function mealButtonLabel(total: number, skipped: number): string {
  if (total <= 1) return 'Ya comió';
  return skipped > 0 ? `Ya comieron (${total - skipped} de ${total})` : 'Ya comieron';
}

/** How many of today's walks, meals and doses are still waiting. */
export function pendingCount(state: Pick<MascotasState, 'walks' | 'meals' | 'doses'>): number {
  return [...state.walks, ...state.meals, ...state.doses].filter((row) => row.done === null).length;
}

/** The header line under "Mascotas": the date and who lives here. */
export function petsLede(day: string, pets: readonly Pick<MascotaPet, 'name'>[]): string {
  const names = pets.map((pet) => pet.name);
  const who = names.length === 0
    ? ''
    : names.length === 1
      ? names[0]!
      : names.length <= 3
        ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`
        : `${plural(names.length, 'mascota', 'mascotas')}`;
  return [formatLongDay(day), who].filter(Boolean).join(' · ');
}
