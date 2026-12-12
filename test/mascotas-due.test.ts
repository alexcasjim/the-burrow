import { describe, expect, test } from 'bun:test';
import {
  careState, doseTimes, latestCare, mealBlocks, medActiveOn, medDueOn, skipAlert, skipCount, upcomingCare, walkSlots,
  type MedRule,
} from '../server/modules/mascotas/due.ts';

const med = (over: Partial<MedRule> = {}): MedRule => ({
  every: 'diaria', start_day: '2026-01-31', end_day: null, stopped_day: null, ...over,
});

describe('mascotas due rules', () => {
  test('active window: start, end inclusive, stopped day excluded', () => {
    expect(medActiveOn(med(), '2026-01-30')).toBe(false);
    expect(medActiveOn(med(), '2026-01-31')).toBe(true);
    expect(medActiveOn(med({ end_day: '2026-02-10' }), '2026-02-10')).toBe(true);
    expect(medActiveOn(med({ end_day: '2026-02-10' }), '2026-02-11')).toBe(false);
    expect(medActiveOn(med({ stopped_day: '2026-02-05' }), '2026-02-04')).toBe(true);
    expect(medActiveOn(med({ stopped_day: '2026-02-05' }), '2026-02-05')).toBe(false);
  });

  test('diaria is due every active day', () => {
    expect(medDueOn(med(), '2026-03-14')).toBe(true);
    expect(medDueOn(med({ end_day: '2026-02-01' }), '2026-02-02')).toBe(false);
    expect(medDueOn(med({ stopped_day: '2026-02-01' }), '2026-02-02')).toBe(false);
  });

  test('semanal falls on the weekday of the start day', () => {
    const w = med({ every: 'semanal', start_day: '2026-03-02' });
    expect(medDueOn(w, '2026-03-02')).toBe(true);
    expect(medDueOn(w, '2026-03-09')).toBe(true);
    expect(medDueOn(w, '2026-03-10')).toBe(false);
    expect(medDueOn(w, '2026-02-23')).toBe(false);
  });

  test('mensual keeps the day of month, clamped to the month length', () => {
    const m = med({ every: 'mensual', start_day: '2026-01-31' });
    expect(medDueOn(m, '2026-01-31')).toBe(true);
    expect(medDueOn(m, '2026-02-28')).toBe(true);
    expect(medDueOn(m, '2026-02-27')).toBe(false);
    expect(medDueOn(m, '2026-03-31')).toBe(true);
    expect(medDueOn(m, '2026-04-30')).toBe(true);
    expect(medDueOn(m, '2026-04-29')).toBe(false);
    expect(medDueOn(med({ every: 'mensual', start_day: '2026-01-15' }), '2026-02-15')).toBe(true);
    expect(medDueOn(med({ every: 'mensual', start_day: '2024-01-31' }), '2028-02-29')).toBe(true);
  });

  test('unica is due only on its start day', () => {
    const u = med({ every: 'unica', start_day: '2026-05-05' });
    expect(medDueOn(u, '2026-05-05')).toBe(true);
    expect(medDueOn(u, '2026-05-06')).toBe(false);
    expect(medDueOn(med({ every: 'unica', start_day: '2026-05-05', stopped_day: '2026-05-05' }), '2026-05-05')).toBe(false);
  });

  test('dose times: one per entry, or a single any-time dose', () => {
    expect(doseTimes('')).toEqual(['']);
    expect(doseTimes('08:00,20:00')).toEqual(['08:00', '20:00']);
  });

  test('walk slots and meal blocks', () => {
    expect(walkSlots(0)).toEqual([]);
    expect(walkSlots(1)).toEqual(['manana']);
    expect(walkSlots(2)).toEqual(['manana', 'noche']);
    expect(mealBlocks(['gato', 'perro', 'gato'])).toEqual(['perro', 'gato']);
    expect(mealBlocks([])).toEqual([]);
  });

  test('care state: overdue, soon within 30 days, ok, none', () => {
    expect(careState(null, '2026-06-01')).toBeNull();
    expect(careState('2026-05-31', '2026-06-01')).toBe('overdue');
    expect(careState('2026-06-01', '2026-06-01')).toBe('soon');
    expect(careState('2026-07-01', '2026-06-01')).toBe('soon');
    expect(careState('2026-07-02', '2026-06-01')).toBe('ok');
  });

  test('upcoming care keeps the latest row per pet, kind and name, soonest first', () => {
    const row = (id: string, name: string, given_day: string, next_day: string | null, pet_id = 'p1') =>
      ({ id, pet_id, kind: 'vacuna', name, given_day, next_day, created_at: `${given_day}T00:00:00Z` });
    const rows = [
      row('a', 'Rabia', '2025-01-01', '2026-01-01'),
      row('b', 'rabia ', '2026-01-02', '2027-01-02'),
      row('c', 'Triple', '2026-02-01', '2026-03-01'),
      row('d', 'Sin aviso', '2026-02-01', null),
      row('e', 'Rabia', '2026-02-01', '2026-09-09', 'p2'),
    ];
    expect([...latestCare(rows).values()].map((r) => r.id).sort()).toEqual(['b', 'c', 'd', 'e']);
    expect(upcomingCare(rows).map((r) => r.id)).toEqual(['c', 'e', 'b']);
  });

  test('skip alert counts skips in the last six recorded slots', () => {
    const slot = (day: string, s: 'manana' | 'noche') => ({ day, slot: s });
    const recorded = [slot('2026-06-01', 'manana'), slot('2026-06-01', 'noche'), slot('2026-06-02', 'manana'),
      slot('2026-06-02', 'noche'), slot('2026-06-03', 'manana'), slot('2026-06-03', 'noche'), slot('2026-05-31', 'noche')];
    expect(skipCount(recorded, new Set(['2026-06-03|noche']))).toBe(1);
    expect(skipAlert(1)).toBe(false);
    expect(skipCount(recorded, new Set(['2026-06-03|noche', '2026-06-01|manana']))).toBe(2);
    expect(skipAlert(2)).toBe(true);
    // the seventh-oldest recorded slot is outside the window
    expect(skipCount(recorded, new Set(['2026-05-31|noche', '2026-06-03|noche']))).toBe(1);
    // a slot nobody recorded does not count
    expect(skipCount([slot('2026-06-03', 'noche')], new Set(['2026-06-03|manana', '2026-06-03|noche']))).toBe(1);
  });
});
