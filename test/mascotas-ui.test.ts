import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MascotaExpense, MascotaFichaData, MascotaMonth, MascotaPet, MascotaSupply, MascotasState, MascotasWidget } from '../client/src/api.ts';
import { mascotasHomeMeta } from '../client/src/home-plan.ts';
import {
  ageText, careBadge, daysBetween, distanceWords, formatAt, formatDay, formatLongDay, formatTime, formatWhen,
  mealButtonLabel, medSchedule, parseDay, pendingCount, skippedLine, toggleId,
} from '../client/src/mascotas-format.ts';
import {
  chartModel, formatCrc, formatKg, lowSupplyWords, monthLabel, parseCrc, parseKg, pluralUnit, shiftMonth, supplyFine, supplyStateText, weightChange,
} from '../client/src/mascotas-numbers.ts';
import { FichaView, type FichaActions } from '../client/src/screens/MascotaFicha.tsx';
import { MascotasView, type MascotasActions } from '../client/src/screens/Mascotas.tsx';

const ROOT = join(import.meta.dir, '..');
const source = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const NOOP = () => undefined;
const EMOJI_FREE = /\p{Extended_Pictographic}/u;

const pet = (over: Partial<MascotaPet>): MascotaPet => ({
  id: 'pet_a', name: 'Firulais', species: 'perro', breed: 'Zaguate', emoji: '', birthday: '2020', sex: null, neutered: true,
  chip: '', allergies: 'Pollo', vet: 'Dra. Mora', weight_kg: 12.5, notes: '', walks_per_day: 2, walker_id: 'usr_a',
  walker_name: 'Alex', sort: 0, alert: null, status_line: null, ...over,
});
const FIRU = pet({ status_line: 'Todo al día' });
const MICHI = pet({ id: 'pet_b', name: 'Michi', species: 'gato', breed: '', emoji: '😼', walks_per_day: 0, walker_id: null, walker_name: null, alert: 'No comió 2 de las últimas 6 comidas — considera llamar al vet' });
const done = { by_id: 'usr_a', by_name: 'Alex', at: '2026-12-11T12:40:00.000Z' };

const STATE: MascotasState = {
  day: '2026-12-11',
  pets: [FIRU, MICHI],
  walks: [
    { pet_id: 'pet_a', pet_name: 'Firulais', slot: 'manana', walker_name: 'Alex', done },
    { pet_id: 'pet_a', pet_name: 'Firulais', slot: 'noche', walker_name: 'Alex', done: null },
  ],
  meals: [
    { species: 'gato', label: 'Gatos (3)', slot: 'noche', pets: [{ id: 'pet_b', name: 'Michi', emoji: '😼' }, { id: 'pet_c', name: 'Pelusa', emoji: '' }, { id: 'pet_d', name: 'Garfield', emoji: '' }], done: null, skipped: [] },
    { species: 'perro', label: 'Firulais', slot: 'noche', pets: [{ id: 'pet_a', name: 'Firulais', emoji: '' }], done: null, skipped: [] },
    { species: 'gato', label: 'Gatos (3)', slot: 'manana', pets: [{ id: 'pet_b', name: 'Michi', emoji: '' }, { id: 'pet_c', name: 'Pelusa', emoji: '' }], done, skipped: [{ id: 'pet_b', name: 'Michi' }] },
  ],
  doses: [{ med_id: 'med_a', pet_id: 'pet_b', pet_name: 'Michi', name: 'Gotas para los ojos', dose: '1 gota', time: '20:00', done: null }],
  appts: [
    { id: 'ap_a', pet_id: 'pet_a', pet_name: 'Firulais', kind: 'vet', day: '2026-12-18', time: '10:00', place: 'Veterinaria San Pedro', reason: 'vacunas', status: 'pendiente', notes: '', in_google: false, cal_state: 'no_configurado' },
    { id: 'ap_b', pet_id: 'pet_b', pet_name: 'Michi', kind: 'groomer', day: '2026-12-21', time: '', place: '', reason: 'baño y corte', status: 'pendiente', notes: '', in_google: false, cal_state: 'no_configurado' },
  ],
  care: [
    { id: 'c_a', pet_id: 'pet_b', pet_name: 'Michi', kind: 'desparasitacion_interna', name: 'Desparasitación', given_day: '2026-09-06', next_day: '2026-12-06', place: '', notes: '', state: 'overdue' },
    { id: 'c_b', pet_id: 'pet_a', pet_name: 'Firulais', kind: 'vacuna', name: 'Antirrábica', given_day: '2025-12-18', next_day: '2026-12-18', place: '', notes: '', state: 'soon' },
  ],
  people: [{ id: 'usr_a', name: 'Alex' }],
  supplies: [],
};
const EMPTY: MascotasState = { ...STATE, pets: [], walks: [], meals: [], doses: [], appts: [], care: [] };

const supply = (over: Partial<MascotaSupply>): MascotaSupply => ({
  id: 'sup_a', name: 'Croquetas gato 10 kg', for_species: 'gato', for_pet_id: null, for_label: 'Gatos', category: 'comida', mode: 'consumible',
  unit_label: 'bolsa', unit_days: 17, units_closed: 0, opened_day: '2026-11-28', last_used_day: null, next_use_day: null, warn_days: 5,
  days_left: 4, state: 'poco', percent: 13, in_grocery: true, notes: '', ...over,
});
const SUPPLIES: MascotaSupply[] = [
  supply({}),
  supply({ id: 'sup_b', name: 'Pipeta Firulais', for_species: null, for_pet_id: 'pet_a', for_label: 'Firulais', category: 'medicamentos', mode: 'periodico', unit_label: 'pipeta', unit_days: 30, units_closed: 2, opened_day: null, last_used_day: '2026-11-28', next_use_day: '2026-12-28', days_left: 77, state: 'ok', percent: 100, in_grocery: false }),
  supply({ id: 'sup_c', name: 'Arena 12 kg', for_species: null, for_label: 'Casa', category: 'arena', days_left: 0, state: 'agotado', percent: 0, opened_day: null, in_grocery: false }),
];
const expense = (over: Partial<MascotaExpense>): MascotaExpense => ({
  id: 'ex_a', day: '2026-12-02', amount_crc: 18000, category: 'vet', pet_id: 'pet_a', pet_name: 'Firulais', note: 'Consulta', source: 'manual', source_id: null, by_name: 'Alex', ...over,
});
const MONTH: MascotaMonth = {
  month: '2026-12', total: 47500, prev_month: '2026-11', prev_total: 112000, delta_pct: -57.6,
  by_category: [{ category: 'vet', total: 28000 }, { category: 'comida', total: 19500 }],
  by_pet: [{ pet_id: 'pet_a', name: 'Firulais', total: 28000 }, { pet_id: null, name: 'De la casa', total: 19500 }],
  items: [expense({}), expense({ id: 'ex_b', day: '2026-12-05', amount_crc: 19500, category: 'comida', pet_id: null, pet_name: null, note: 'Croquetas' })],
};

const ACTIONS = new Proxy({}, { get: () => NOOP }) as MascotasActions;
const FICHA_ACTIONS = new Proxy({}, { get: () => NOOP }) as FichaActions;
const PICKER = { open: {}, skips: {} };

function portal(state: MascotasState, extra: Partial<Parameters<typeof MascotasView>[0]> = {}): string {
  return renderToStaticMarkup(createElement(MascotasView, {
    state, pending: null, notice: null, form: null, formError: null, picker: PICKER, month: MONTH, monthError: null, buying: null,
    confirming: null, costPrompt: null, actions: ACTIONS, ...extra,
  }));
}

describe('dates are local days, in Spanish', () => {
  test('a date-only string never slips a day', () => {
    expect(parseDay('2026-12-18')).toEqual({ y: 2026, m: 12, d: 18 });
    expect(parseDay('2026-02-30')).toBeNull();
    expect(formatDay('2026-12-18')).toBe('vie 18 dic');
    expect(formatLongDay('2026-12-11')).toBe('Viernes 11 de diciembre');
    expect(daysBetween('2026-12-11', '2026-12-18')).toBe(7);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
  test('clock and when', () => {
    expect(formatTime('10:00')).toBe('10:00 a. m.');
    expect(formatTime('00:05')).toBe('12:05 a. m.');
    expect(formatTime('12:00')).toBe('12:00 p. m.');
    expect(formatTime('20:00')).toBe('8:00 p. m.');
    expect(formatTime('')).toBe('');
    expect(formatWhen('2026-12-18', '10:00')).toBe('vie 18 dic · 10:00 a. m.');
    expect(formatWhen('2026-12-21', '')).toBe('lun 21 dic · hora por confirmar');
  });
  test('an instant is read on the local clock, relative to today', () => {
    const now = new Date(2026, 11, 11, 15, 0);
    expect(formatAt(new Date(2026, 11, 11, 7, 5).toISOString(), now)).toBe('Hoy, 7:05 a. m.');
    expect(formatAt(new Date(2026, 11, 10, 20, 5).toISOString(), now)).toBe('Ayer, 8:05 p. m.');
    expect(formatAt(new Date(2026, 11, 9, 20, 5).toISOString(), now)).toBe('mié 9 dic, 8:05 p. m.');
  });
  test('distances and health badges', () => {
    expect(distanceWords('2026-12-11', '2026-12-11')).toBe('hoy');
    expect(distanceWords('2026-12-11', '2026-12-12')).toBe('mañana');
    expect(distanceWords('2026-12-11', '2026-12-18')).toBe('en 7 días');
    expect(careBadge('soon', '2026-12-11', '2026-12-18')).toBe('Vence en 7 días');
    expect(careBadge('overdue', '2026-12-11', '2026-12-06')).toBe('Vencida hace 5 días');
    expect(careBadge('ok', '2026-12-11', '2027-01-20')).toBe('En 40 días');
    expect(careBadge(null, '2026-12-11', null)).toBe('');
  });
  test('ages from approximate birthdays', () => {
    expect(ageText('2020', '2026-12-11')).toBe('6 años aprox.');
    expect(ageText('2026-04', '2026-12-11')).toBe('8 meses aprox.');
    expect(ageText('2020-12-11', '2026-12-11')).toBe('6 años');
    expect(ageText('2020-12-12', '2026-12-11')).toBe('5 años');
    expect(ageText(null, '2026-12-11')).toBe('');
  });
  test('words for meals, schedules and skips', () => {
    expect(mealButtonLabel(1, 0)).toBe('Ya comió');
    expect(mealButtonLabel(6, 0)).toBe('Ya comieron');
    expect(mealButtonLabel(6, 1)).toBe('Ya comieron (5 de 6)');
    expect(skippedLine(['Michi'])).toBe('Michi no comió');
    expect(skippedLine(['Michi', 'Garfield'])).toBe('Michi y Garfield no comieron');
    expect(toggleId(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleId(['a', 'b'], 'a')).toEqual(['b']);
    expect(medSchedule({ every: 'diaria', times: ['08:00', '20:00'] })).toBe('Todos los días · 8:00 a. m. y 8:00 p. m.');
    expect(pendingCount(STATE)).toBe(4);
  });
});

describe('the portal', () => {
  test('lays out the four regions with the mockup words', () => {
    const html = portal(STATE);
    for (const text of ['Pendientes de hoy', 'Nuestras mascotas', 'Próximas citas', 'Salud próxima', 'Viernes 11 de diciembre', 'Paseo de Firulais · Noche', 'Pendiente · asignado a Alex', 'Ya lo saqué', 'Gatos (3) · Noche', 'Medicamentos de hoy', 'Michi — Gotas para los ojos 1 gota · 8:00 p. m.', 'Vet — Firulais, vacunas', 'vie 18 dic · 10:00 a. m. · Veterinaria San Pedro', 'lun 21 dic · hora por confirmar', 'Nueva cita', 'Vencida hace 5 días', 'Próxima dosis: vie 18 dic']) {
      expect(html, text).toContain(text);
    }
    // Not connected to Google: no tag at all.
    expect(html).not.toMatch(/Solo en The Burrow|Pendiente de subir/);
    expect(html).toContain('href="/mascotas/pet_a"');
    expect(html).toContain('No comió 2 de las últimas 6 comidas');
    expect(html).not.toMatch(/En Google Calendar/);
  });
  test('an appointment shows its Google Calendar tag only when connected', () => {
    const [a, b] = STATE.appts;
    const html = portal({ ...STATE, appts: [{ ...a!, in_google: true, cal_state: 'ok' }, { ...b!, cal_state: 'error' }] });
    expect(html.match(/En Google Calendar/g)).toHaveLength(1);
    expect(html.match(/Pendiente de subir a Google/g)).toHaveLength(1);
    const settled = portal({ ...STATE, appts: [{ ...b!, status: 'cancelada', cal_state: 'error' }] });
    expect(settled).not.toContain('Pendiente de subir');
  });
  test('done rows show who and offer undo; the walk button is gone', () => {
    const html = portal(STATE);
    expect(html).toContain('Alex · ');
    expect(html.match(/Deshacer/g)?.length).toBe(2);
    expect(html).toContain('Michi no comió');
  });
  test('the "¿Alguien no comió?" picker lists the block and marks the chosen', () => {
    const closed = portal(STATE);
    expect(closed).toContain('¿Alguien no comió?');
    expect(closed).not.toContain('Toca a cada uno');
    const open = portal(STATE, { picker: { open: { 'meal:gato:noche': true }, skips: { 'meal:gato:noche': ['pet_b'] } } });
    expect(open).toContain('Toca a cada uno; se anota en su ficha.');
    expect(open).toContain('aria-pressed="true"');
    expect(open).toContain('Pelusa');
    expect(open).toContain('Ya comieron (2 de 3)');
    expect(open).toContain('Ocultar');
  });
  test('a single-pet block has no picker', () => {
    const html = portal({ ...STATE, meals: [STATE.meals[1]!] });
    expect(html).toContain('Ya comió');
    expect(html).not.toContain('¿Alguien no comió?');
  });
  test('empty states', () => {
    const html = portal(EMPTY);
    for (const text of ['Todavía no hay mascotas en The Burrow', 'No hay citas a la vista', 'Sin vacunas ni desparasitaciones registradas', 'Agregar mascota']) expect(html, text).toContain(text);
    expect(html).not.toContain('Nueva cita');
  });
  test('the form opens in place, shows the server error, and every control is labelled', () => {
    const html = portal(STATE, { form: 'pet', formError: 'El nombre ya existe' });
    expect(html).toContain('role="alert"');
    expect(html).toContain('El nombre ya existe');
    expect(html).toContain('<span>Nombre</span>');
    expect(html).toContain('Especie');
    const appt = portal(STATE, { form: 'appt' });
    expect(appt).toContain('Nueva cita');
    expect(appt).toContain('Tipo de cita');
    expect(appt).toContain('>Groomer<');
  });
  test('while one save is running every action waits', () => {
    const html = portal(STATE, { pending: 'walk:pet_a:noche' });
    expect(html.match(/<button[^>]*class="mas-btn"[^>]*disabled=""/g)?.length).toBeGreaterThan(2);
  });
  test('drawn icons only, never an emoji outside the pets own', () => {
    const html = portal(EMPTY);
    expect(html).not.toMatch(EMOJI_FREE);
  });
});

const FICHA: MascotaFichaData = {
  pet: MICHI,
  meds: [{ id: 'med_a', pet_id: 'pet_b', name: 'Gotas para los ojos', dose: '1 gota por ojo', every: 'diaria', times: ['08:00', '20:00'], start_day: '2026-12-01', end_day: '2026-12-30', notes: '', active: true, last_given: done }],
  care: [{ id: 'c_a', pet_id: 'pet_b', pet_name: 'Michi', kind: 'vacuna', name: 'Triple felina', given_day: '2026-01-09', next_day: '2027-01-09', place: 'Dra. Mora', notes: '', state: 'ok' }],
  appts: [{ id: 'ap_b', pet_id: 'pet_b', pet_name: 'Michi', kind: 'groomer', day: '2026-12-21', time: '', place: '', reason: 'baño y corte', status: 'pendiente', notes: '', in_google: false, cal_state: 'no_configurado' }],
  meals: [{ day: '2026-12-11', slot: 'manana', done: true, skipped: true }, { day: '2026-12-10', slot: 'noche', done: true, skipped: false }, { day: '2026-12-09', slot: 'noche', done: false, skipped: false }],
  events: [{ at: new Date(2026, 11, 11, 7, 5).toISOString(), day: '2026-12-11', kind: 'meal_skip', text: 'No comió · mañana', by_name: 'Nati' }],
  weights: [
    { id: 'w1', pet_id: 'pet_b', day: '2026-10-08', kg: 5.5, by_name: 'Alex' },
    { id: 'w2', pet_id: 'pet_b', day: '2026-11-05', kg: 5.5, by_name: 'Nati' },
    { id: 'w3', pet_id: 'pet_b', day: '2026-12-03', kg: 4.8, by_name: 'Alex' },
  ],
  weight_alert: 'Bajó 13 % desde la pesada anterior (5,5 → 4,8 kg) — considera consultarlo con el vet',
  expenses: [expense({ pet_id: 'pet_b', pet_name: 'Michi' })],
  expense_totals: { month: 18000, year: 55000 },
};

function ficha(over: Partial<Parameters<typeof FichaView>[0]> = {}, data: MascotaFichaData = FICHA): string {
  return renderToStaticMarkup(createElement(FichaView, {
    ficha: data, people: [], tab: 'resumen', form: null, formError: null, pending: null, notice: null, confirming: null, costPrompt: null,
    today: '2026-12-11', now: new Date(2026, 11, 11, 15, 0), actions: FICHA_ACTIONS, ...over,
  }));
}

describe('the ficha', () => {
  test('header, facts, buttons, tabs and the alert banner', () => {
    const html = ficha();
    for (const text of ['Michi', 'Gato', 'Editar ficha', 'Medicamento', 'Vacuna', 'Cita', 'Resumen', 'Vacunas y desparasitación', 'Comidas', 'No comió 2 de las últimas 6 comidas', 'Últimos eventos', 'No comió · mañana', 'Hoy, 7:05 a. m. · por Nati', 'Archivar']) {
      expect(html, text).toContain(text);
    }
    expect(html.match(/role="tab"/g)).toHaveLength(7);
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('href="/mascotas"');
    expect(html).not.toContain('Chip');
  });
  test('each tab', () => {
    const meds = ficha({ tab: 'meds' });
    expect(meds).toContain('Todos los días · 8:00 a. m. y 8:00 p. m.');
    expect(meds).toContain('Hasta el');
    expect(meds).toContain('Detener');
    expect(ficha({ tab: 'meds', confirming: 'stop:med_a' })).toContain('¿Detener Gotas para los ojos?');
    const vacunas = ficha({ tab: 'vacunas' });
    expect(vacunas).toContain('9 ene 2027');
    expect(vacunas).toContain('En 29 días');
    const citas = ficha({ tab: 'citas' });
    expect(citas).toContain('Groomer — baño y corte');
    expect(citas).not.toContain('Pendiente de subir a Google');
    expect(citas).toContain('Cancelar cita');
    const comidas = ficha({ tab: 'comidas' });
    expect(comidas).toContain('Hoy');
    expect(comidas).toContain('Ayer');
    expect(comidas).toContain('mié 9 dic');
    expect(comidas).toContain('No comió');
    expect(comidas).toContain('Sin anotar');
  });
  test('empty states per tab, and the quiet pet has no banner', () => {
    const calm = { ...MICHI, alert: null };
    const bare: MascotaFichaData = { pet: calm, meds: [], care: [], appts: [], meals: [], events: [], weights: [], weight_alert: null, expenses: [], expense_totals: { month: 0, year: 0 } };
    expect(ficha({}, bare)).toContain('Todavía no hay nada registrado para Michi');
    expect(ficha({}, bare)).not.toContain('mas-banner');
    expect(ficha({ tab: 'meds' }, bare)).toContain('Michi no tiene medicamentos activos');
    expect(ficha({ tab: 'vacunas' }, bare)).toContain('Aún no hay vacunas ni desparasitaciones');
    expect(ficha({ tab: 'citas' }, bare)).toContain('Sin citas todavía');
    expect(ficha({ tab: 'comidas' }, bare)).toContain('el historial de Michi aparece aquí');
    expect(ficha({ tab: 'peso' }, bare)).toContain('Sin pesadas todavía. Registren la primera para ver cómo va Michi mes a mes.');
    expect(ficha({ tab: 'gastos' }, bare)).toContain('Sin gastos todavía');
  });
  test('each header button opens its form', () => {
    expect(ficha({ form: 'med' })).toContain('Agregar medicamento');
    expect(ficha({ form: 'med' })).toContain('Una vez por semana');
    expect(ficha({ form: 'care' })).toContain('Desparasitación externa');
    expect(ficha({ form: 'appt' })).toContain('Nueva cita');
    expect(ficha({ form: 'pet' })).toContain('Editar ficha de Michi');
  });
});

describe('the home card and the wiring', () => {
  const widget = (over: Partial<MascotasWidget>): MascotasWidget => ({ pending: [], pending_count: 0, next_appt: null, low_supplies: [], ...over });
  test('the line speaks only when there is something', () => {
    const now = new Date(2026, 11, 11, 9, 0);
    expect(mascotasHomeMeta(widget({}), now)).toBeNull();
    expect(mascotasHomeMeta(widget({ pending_count: 4, pending: [{ kind: 'walk', text: 'Paseo noche de Firulais' }] }), now)).toBe('4 pendientes · Paseo noche de Firulais');
    expect(mascotasHomeMeta(widget({ pending_count: 1, pending: [] }), now)).toBe('1 pendiente');
    expect(mascotasHomeMeta(widget({ next_appt: { pet_name: 'Firulais', kind: 'vet', day: '2026-12-18', time: '10:00' } }), now)).toBe('Próxima cita: Firulais, vet, en 7 días');
    expect(mascotasHomeMeta(widget({ next_appt: { pet_name: 'Firulais', kind: 'vet', day: '2026-12-19', time: '' } }), now)).toBeNull();
  });
  test('low supplies get their own words, and show the card by themselves', () => {
    const now = new Date(2026, 11, 11, 9, 0);
    const low = [{ name: 'croquetas de gato', days_left: 2, in_grocery: true }, { name: 'arena', days_left: 0, in_grocery: false }];
    expect(mascotasHomeMeta(widget({ low_supplies: low }), now)).toBe('Se está acabando: croquetas de gato (2 días), arena (agotado)');
    expect(mascotasHomeMeta(widget({ pending_count: 1, low_supplies: [low[0]!] }), now)).toBe('1 pendiente · Se está acabando: croquetas de gato (2 días)');
    expect(lowSupplyWords({ name: 'arena', days_left: 1 })).toBe('arena (1 día)');
  });
  test('App routes /mascotas and /mascotas/<id> for non-guests and imports the stylesheet', () => {
    const app = source('client/src/App.tsx');
    expect(app).toContain("import './mascotas.css';");
    expect(app).toContain("path === '/mascotas' && me.role !== 'guest'");
    expect(app).toContain("path.startsWith('/mascotas/') && me.role !== 'guest' ? safeSegment(");
  });
  test('the stylesheet follows the house rules', () => {
    const css = source('client/src/mascotas.css');
    expect(css).not.toMatch(/transition:[^;]*background/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    for (const rule of ['.mas-btn', '.mas-input', '.mas-chip', '.mas-link']) {
      const block = css.match(new RegExp(`${rule.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
      expect(block, rule).toMatch(/min-height:\s*var\(--tap-target\)/);
    }
    expect(css).toContain('@media (max-width: 600px)');
  });
});

describe('money, kilos and the chart', () => {
  test('colones and kilos in Costa Rican style', () => {
    expect(formatCrc(12500)).toBe('₡12\u202f500');
    expect(formatCrc(900)).toBe('₡900');
    expect(formatKg(4.8)).toBe('4,8 kg');
    expect(formatKg(5)).toBe('5,0 kg');
    expect(parseCrc('₡ 12 500')).toBe(12500);
    expect(parseCrc('0')).toBeNull();
    expect(parseCrc('')).toBeNull();
    expect(parseKg('4,8')).toBe(4.8);
    expect(parseKg('0')).toBeNull();
    expect(parseKg('abc')).toBeNull();
    expect(weightChange(5.5, 4.8).text).toBe('−0,7 kg (−13\u00a0%)');
    expect(monthLabel('2026-12')).toBe('Diciembre 2026');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(pluralUnit('bolsa', 2)).toBe('bolsas');
    expect(pluralUnit('unidad', 2)).toBe('unidades');
  });
  test('supply words are never only a colour', () => {
    expect(supplyStateText({ state: 'ok', days_left: 12 })).toBe('Bien · 12 días');
    expect(supplyStateText({ state: 'poco', days_left: 1 })).toBe('Poco · 1 día');
    expect(supplyStateText({ state: 'agotado', days_left: 0 })).toBe('Agotado');
    expect(supplyFine(SUPPLIES[0]!, '2026-12-11', (d) => d)).toBe('Abierta hace 13 de ≈17 días');
    expect(supplyFine(SUPPLIES[1]!, '2026-12-11', (d) => d)).toContain('Se usa 1 cada 30 días · última: 2026-11-28');
  });
  test('every value label sits in clear space, inside the picture', () => {
    const weights = [5.3, 5.4, 5.4, 5.5, 5.6, 5.6, 5.5, 5.5, 5.4, 5.5, 5.5, 4.8].map((kg, i) => ({ id: `w${i}`, day: `2026-${String(i + 1).padStart(2, '0')}-08`, kg }));
    for (const width of [340, 720]) {
      const model = chartModel(weights, width)!;
      expect(model.points).toHaveLength(12);
      expect(model.points.at(-1)!.label?.text).toBe('4,8');
      for (const p of model.points) {
        if (!p.label) continue;
        expect(p.label.x).toBeGreaterThan(0);
        expect(p.label.x).toBeLessThan(model.width);
        expect(p.label.y).toBeGreaterThan(0);
        expect(p.label.y).toBeLessThan(model.height);
      }
    }
    expect(chartModel([], 600)).toBeNull();
  });
});

describe('the phase 2 surfaces', () => {
  test('inventario: rows, bars, state words, the grocery tag and the buttons', () => {
    const html = portal({ ...STATE, supplies: SUPPLIES });
    for (const text of ['Inventario', 'Croquetas gato 10 kg', 'para: Gatos · 0 bolsas en casa + 1 abierta', 'Poco · 4 días', 'Bien · 77 días', 'Agotado', 'En la lista de compras', 'Abrí una nueva', 'Usé una', 'Compré', 'Sin unidades cerradas en casa', 'Abierta hace 13 de ≈17 días', 'Cómo se lee:', 'Producto']) {
      expect(html, text).toContain(text);
    }
    expect(html).toContain('disabled=""');
    expect(html).toContain('role="img" aria-label="Poco · 4 días"');
    expect(portal({ ...STATE, supplies: [] })).toContain('Agrega tu primer producto para saber cuándo comprar.');
  });
  test('inventario forms', () => {
    expect(portal({ ...STATE, supplies: SUPPLIES }, { buying: 'sup_a' })).toContain('Compré · Croquetas gato 10 kg');
    expect(portal({ ...STATE, supplies: SUPPLIES }, { buying: 'sup_a' })).toContain('Precio total (opcional, ₡)');
    const form = portal(STATE, { form: 'supply' });
    for (const text of ['Nuevo producto', 'Cómo se gasta', 'Días que dura una unidad', 'Avisar cuando queden (días)']) expect(form, text).toContain(text);
  });
  test('gastos: month, total, comparison, bars, list and the cost prompt', () => {
    const html = portal(STATE);
    for (const text of ['Gastos', 'Diciembre 2026', '₡47\u202f500', 'vs noviembre: ₡112\u202f000 (−58\u00a0%)', 'Por categoría', 'Por mascota', 'De la casa', 'Gastos de diciembre', 'Consulta', 'Mes siguiente (este es el mes actual)']) {
      expect(html, text).toContain(text);
    }
    expect(portal(STATE, { month: { ...MONTH, items: [], by_category: [], by_pet: [], total: 0 } })).toContain('Sin gastos este mes');
    expect(portal(STATE, { month: { ...MONTH, prev_total: 0, delta_pct: null } })).toContain('Sin datos de noviembre para comparar');
    expect(portal(STATE, { month: null })).toContain('Buscando los gastos');
    expect(portal(STATE, { form: 'expense' })).toContain('Nuevo gasto');
    const prompt = portal(STATE, { costPrompt: { apptId: 'ap_a', petId: 'pet_a', petName: 'Firulais', kind: 'vet', phase: 'ask', amount: null } });
    expect(prompt).toContain('Cita hecha · Vet — Firulais.');
    expect(prompt).toContain('¿Cuánto costó?');
    expect(prompt).toContain('Ahora no');
    expect(portal(STATE, { costPrompt: { apptId: 'ap_a', petId: 'pet_a', petName: 'Firulais', kind: 'vet', phase: 'saved', amount: 12500 } })).toContain('Gasto de ₡12\u202f500 guardado en Vet — Firulais.');
  });
  test('ficha Peso: latest weight, change badge, alert banner, list with delete, form', () => {
    const html = ficha({ tab: 'peso' });
    for (const text of ['4,8 kg', '3 dic', '−0,7 kg (−13\u00a0%)', 'Bajó 13 % desde la pesada anterior', 'Registrar peso', 'Pesadas', '5,5 kg', 'Eliminar', 'class="mas-chart-svg"']) {
      expect(html, text).toContain(text);
    }
    expect(ficha({ tab: 'peso', confirming: 'weight:w3' })).toContain('¿Eliminar la pesada de 4,8 kg?');
    expect(ficha({ tab: 'peso', form: 'peso' })).toContain('Peso (kg)');
    expect(ficha({ tab: 'peso' }, { ...FICHA, weight_alert: null })).not.toContain('mas-banner');
  });
  test('ficha Gastos: year and month tiles, list, prefilled form, cost prompt above the tabs', () => {
    const html = ficha({ tab: 'gastos' });
    for (const text of ['Este año · 2026', '₡55\u202f000', 'Este mes · diciembre', '₡18\u202f000', 'Gastos de Michi', 'Consulta']) expect(html, text).toContain(text);
    expect(ficha({ tab: 'gastos', form: 'gasto' })).toContain('Nuevo gasto');
    expect(ficha({ costPrompt: { apptId: 'ap_b', petId: 'pet_b', petName: 'Michi', kind: 'groomer', phase: 'ask', amount: null } })).toContain('Cita hecha · Groomer — Michi.');
  });
  test('drawn icons only on the new surfaces', () => {
    expect(portal({ ...EMPTY, supplies: SUPPLIES })).not.toMatch(EMOJI_FREE);
  });
  test('the chart is drawn at clientWidth through a named ResizeObserver', () => {
    const peso = source('client/src/screens/MascotaPeso.tsx');
    expect(peso).toContain('weightChartObserver');
    expect(peso).toContain('clientWidth');
    expect(peso).toContain('.disconnect()');
  });
});
