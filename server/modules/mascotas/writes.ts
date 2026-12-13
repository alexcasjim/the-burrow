import type { DB } from '../../db.ts';
import { badRequest } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';
import { doseTimes, medDueOn, walkSlots, SLOTS, type Slot, type Species } from './due.ts';
import { clockOrEmpty, dayValue, enumValue } from './validate.ts';
import { activePets, getPet, medRow, medRule, today } from './view.ts';

/**
 * The walk, meal and dose writes the phone routes and the kitchen wall share.
 * Input parsing and the SQL live here once; each caller audits its own write
 * (the phone as the signed-in person, the wall as the Kitchen panel actor).
 */

export const SPECIES: readonly Species[] = ['perro', 'gato', 'otro'];

export function dayParam(value: unknown): string {
  return value === undefined || value === null || value === '' ? today() : dayValue(value, 'day');
}

export function walkInput(db: DB, b: Record<string, unknown>) {
  const pet = getPet(db, typeof b.pet_id === 'string' ? b.pet_id : '');
  const slot = enumValue(b.slot, SLOTS, 'slot');
  if (!walkSlots(pet.walks_per_day).includes(slot)) throw badRequest(`${pet.name} no tiene paseo de ${slot === 'manana' ? 'mañana' : 'noche'}`);
  return { pet, slot, day: dayParam(b.day) };
}

export function mealInput(db: DB, b: Record<string, unknown>) {
  const species = enumValue(b.species, SPECIES, 'species');
  const slot = enumValue(b.slot, SLOTS, 'slot');
  const pets = activePets(db).filter((p) => p.species === species);
  if (pets.length === 0) throw badRequest('no hay mascotas de esa especie');
  return { species, slot, pets, day: dayParam(b.day) };
}

/** The `skipped` list of a meal body: unique ids, all of the meal's own pets. */
export function skippedInput(raw: unknown, pets: readonly { id: string }[]): string[] {
  const list = raw ?? [];
  if (!Array.isArray(list) || list.some((id) => typeof id !== 'string')) throw badRequest('skipped debe ser una lista de ids');
  const skipped = [...new Set(list as string[])];
  for (const id of skipped) {
    if (!pets.some((p) => p.id === id)) throw badRequest('skipped solo admite mascotas de ese grupo');
  }
  return skipped;
}

export function doseInput(db: DB, b: Record<string, unknown>) {
  const med = medRow(db, typeof b.med_id === 'string' ? b.med_id : '');
  const time = clockOrEmpty(b.time, 'time');
  const pet = getPet(db, med.pet_id);
  return { med, pet, time, day: dayParam(b.day) };
}

/** A dose may be given only on a day the medicine is due and at one of its times. */
export function checkDose(med: ReturnType<typeof medRow>, day: string, time: string): void {
  if (!medDueOn(medRule(med), day) || !doseTimes(med.times).includes(time)) {
    throw badRequest('esa dosis no corresponde a ese día u hora');
  }
}

export function writeWalk(db: DB, petId: string, day: string, slot: Slot, by: string | null): void {
  db.query('INSERT INTO mascotas_walks (pet_id, day, slot, done_by, done_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .run(petId, day, slot, by, now());
}

export function eraseWalk(db: DB, petId: string, day: string, slot: Slot): void {
  db.query('DELETE FROM mascotas_walks WHERE pet_id = ? AND day = ? AND slot = ?').run(petId, day, slot);
}

export function eraseMealSkips(db: DB, species: Species, day: string, slot: Slot): void {
  db.query('DELETE FROM mascotas_meal_skips WHERE day = ? AND slot = ? AND pet_id IN (SELECT id FROM mascotas_pets WHERE species = ?)')
    .run(day, slot, species);
}

export function writeMeal(db: DB, species: Species, day: string, slot: Slot, by: string | null, skipped: readonly string[]): void {
  db.query('INSERT INTO mascotas_meals (day, slot, species, done_by, done_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .run(day, slot, species, by, now());
  eraseMealSkips(db, species, day, slot);
  for (const id of skipped) {
    db.query('INSERT INTO mascotas_meal_skips (day, slot, pet_id) VALUES (?, ?, ?)').run(day, slot, id);
  }
}

export function eraseMeal(db: DB, species: Species, day: string, slot: Slot): void {
  db.query('DELETE FROM mascotas_meals WHERE day = ? AND slot = ? AND species = ?').run(day, slot, species);
  eraseMealSkips(db, species, day, slot);
}

export function writeDose(db: DB, medId: string, day: string, time: string, by: string | null): void {
  db.query('INSERT INTO mascotas_doses (med_id, day, time, given_by, given_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .run(medId, day, time, by, now());
}

export function eraseDose(db: DB, medId: string, day: string, time: string): void {
  db.query('DELETE FROM mascotas_doses WHERE med_id = ? AND day = ? AND time = ?').run(medId, day, time);
}
