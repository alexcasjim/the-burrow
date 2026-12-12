import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MascotaFichaData, MascotaPet, MascotasState, MascotasWidget } from '../client/src/api.ts';
import { mascotasHomeMeta } from '../client/src/home-plan.ts';
import {
  ageText, careBadge, daysBetween, distanceWords, formatAt, formatDay, formatLongDay, formatTime, formatWhen,
  mealButtonLabel, medSchedule, parseDay, pendingCount, skippedLine, toggleId,
} from '../client/src/mascotas-format.ts';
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
    { id: 'ap_a', pet_id: 'pet_a', pet_name: 'Firulais', kind: 'vet', day: '2026-12-18', time: '10:00', place: 'Veterinaria San Pedro', reason: 'vacunas', status: 'pendiente', notes: '', in_google: false },
    { id: 'ap_b', pet_id: 'pet_b', pet_name: 'Michi', kind: 'groomer', day: '2026-12-21', time: '', place: '', reason: 'baño y corte', status: 'pendiente', notes: '', in_google: false },
  ],
  care: [
    { id: 'c_a', pet_id: 'pet_b', pet_name: 'Michi', kind: 'desparasitacion_interna', name: 'Desparasitación', given_day: '2026-09-06', next_day: '2026-12-06', place: '', notes: '', state: 'overdue' },
    { id: 'c_b', pet_id: 'pet_a', pet_name: 'Firulais', kind: 'vacuna', name: 'Antirrábica', given_day: '2025-12-18', next_day: '2026-12-18', place: '', notes: '', state: 'soon' },
  ],
  people: [{ id: 'usr_a', name: 'Alex' }],
};
const EMPTY: MascotasState = { ...STATE, pets: [], walks: [], meals: [], doses: [], appts: [], care: [] };

const ACTIONS = new Proxy({}, { get: () => NOOP }) as MascotasActions;
const FICHA_ACTIONS = new Proxy({}, { get: () => NOOP }) as FichaActions;
const PICKER = { open: {}, skips: {} };

function portal(state: MascotasState, extra: Partial<Parameters<typeof MascotasView>[0]> = {}): string {
  return renderToStaticMarkup(createElement(MascotasView, {
    state, pending: null, notice: null, form: null, formError: null, picker: PICKER, actions: ACTIONS, ...extra,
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
    expect(html.match(/Solo en The Burrow/g)).toHaveLength(2);
    expect(html).toContain('href="/mascotas/pet_a"');
    expect(html).toContain('No comió 2 de las últimas 6 comidas');
    expect(html).not.toMatch(/En Google Calendar/);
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
  appts: [{ id: 'ap_b', pet_id: 'pet_b', pet_name: 'Michi', kind: 'groomer', day: '2026-12-21', time: '', place: '', reason: 'baño y corte', status: 'pendiente', notes: '', in_google: false }],
  meals: [{ day: '2026-12-11', slot: 'manana', done: true, skipped: true }, { day: '2026-12-10', slot: 'noche', done: true, skipped: false }, { day: '2026-12-09', slot: 'noche', done: false, skipped: false }],
  events: [{ at: new Date(2026, 11, 11, 7, 5).toISOString(), day: '2026-12-11', kind: 'meal_skip', text: 'No comió · mañana', by_name: 'Nati' }],
};

function ficha(over: Partial<Parameters<typeof FichaView>[0]> = {}, data: MascotaFichaData = FICHA): string {
  return renderToStaticMarkup(createElement(FichaView, {
    ficha: data, people: [], tab: 'resumen', form: null, formError: null, pending: null, notice: null, confirming: null,
    today: '2026-12-11', now: new Date(2026, 11, 11, 15, 0), actions: FICHA_ACTIONS, ...over,
  }));
}

describe('the ficha', () => {
  test('header, facts, buttons, tabs and the alert banner', () => {
    const html = ficha();
    for (const text of ['Michi', 'Gato', 'Editar ficha', 'Medicamento', 'Vacuna', 'Cita', 'Resumen', 'Vacunas y desparasitación', 'Comidas', 'No comió 2 de las últimas 6 comidas', 'Últimos eventos', 'No comió · mañana', 'Hoy, 7:05 a. m. · por Nati', 'Archivar']) {
      expect(html, text).toContain(text);
    }
    expect(html.match(/role="tab"/g)).toHaveLength(5);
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
    expect(citas).toContain('Solo en The Burrow');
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
    const bare: MascotaFichaData = { pet: calm, meds: [], care: [], appts: [], meals: [], events: [] };
    expect(ficha({}, bare)).toContain('Todavía no hay nada registrado para Michi');
    expect(ficha({}, bare)).not.toContain('mas-banner');
    expect(ficha({ tab: 'meds' }, bare)).toContain('Michi no tiene medicamentos activos');
    expect(ficha({ tab: 'vacunas' }, bare)).toContain('Aún no hay vacunas ni desparasitaciones');
    expect(ficha({ tab: 'citas' }, bare)).toContain('Sin citas todavía');
    expect(ficha({ tab: 'comidas' }, bare)).toContain('el historial de Michi aparece aquí');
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
  const widget = (over: Partial<MascotasWidget>): MascotasWidget => ({ pending: [], pending_count: 0, next_appt: null, ...over });
  test('the line speaks only when there is something', () => {
    const now = new Date(2026, 11, 11, 9, 0);
    expect(mascotasHomeMeta(widget({}), now)).toBeNull();
    expect(mascotasHomeMeta(widget({ pending_count: 4, pending: [{ kind: 'walk', text: 'Paseo noche de Firulais' }] }), now)).toBe('4 pendientes · Paseo noche de Firulais');
    expect(mascotasHomeMeta(widget({ pending_count: 1, pending: [] }), now)).toBe('1 pendiente');
    expect(mascotasHomeMeta(widget({ next_appt: { pet_name: 'Firulais', kind: 'vet', day: '2026-12-18', time: '10:00' } }), now)).toBe('Próxima cita: Firulais, vet, en 7 días');
    expect(mascotasHomeMeta(widget({ next_appt: { pet_name: 'Firulais', kind: 'vet', day: '2026-12-19', time: '' } }), now)).toBeNull();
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
