import type { DB } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { nameFor, namePeople } from '../../lib/guests.ts';
import { dayOf, shiftDay, tz } from '../calendar/time.ts';
import {
  careState, doseTimes, latestCare, mealBlocks, medDueOn, medActiveOn, parseTimes, skipAlert, skipCount, upcomingCare, walkSlots,
  type CareRow, type Every, type MedRule, type Slot, type Species,
} from './due.ts';
import { monthOf, monthSummary, supplyView, weightAlert } from './supplies.ts';

export const today = () => dayOf(Date.now(), tz());
export const houseDayOf = (iso: string) => dayOf(Date.parse(iso), tz());

export const SLOT_WORD: Record<Slot, string> = { manana: 'mañana', noche: 'noche' };
const PLURAL: Record<Species, string> = { perro: 'Perros', gato: 'Gatos', otro: 'Otros' };

export type PetRow = {
  id: string; name: string; species: Species; breed: string; emoji: string; birthday: string | null;
  sex: 'macho' | 'hembra' | null; neutered: number | null; chip: string; allergies: string; vet: string;
  weight_kg: number | null; notes: string; walks_per_day: 0 | 1 | 2; walker_id: string | null; sort: number;
  created_at: string; archived_at: string | null;
};
type MedRow = {
  id: string; pet_id: string; name: string; dose: string; every: Every; times: string; start_day: string;
  end_day: string | null; notes: string; created_at: string; stopped_at: string | null;
};
type CareDbRow = CareRow & { kind: 'vacuna' | 'desparasitacion_interna' | 'desparasitacion_externa'; place: string; notes: string };
type ApptRow = {
  id: string; pet_id: string; kind: 'vet' | 'groomer' | 'otro'; day: string; time: string; place: string;
  reason: string; status: 'pendiente' | 'hecha' | 'cancelada'; notes: string; created_at: string;
  cal_key: string | null; cal_state: 'none' | 'ok' | 'pending' | 'error' | 'skipped';
};

export type Done = { by_id: string | null; by_name: string | null; at: string };

/** Person names for one viewer, every one through the house name seam. */
export class Who {
  private cache = new Map<string, string | null>();
  constructor(readonly db: DB, readonly viewer: string | null) {}

  name(id: string | null): string | null {
    if (!id) return null;
    if (!this.cache.has(id)) {
      const row = this.db
        // guests: filtered by helper: nameFor runs the seam on the name before it leaves
        .query<{ name: string }, [string]>('SELECT name FROM users WHERE id = ?')
        .get(id);
      this.cache.set(id, row ? nameFor(this.db, id, row.name, this.viewer) : null);
    }
    return this.cache.get(id)!;
  }

  done(by: string | null, at: string): Done {
    return { by_id: by, by_name: this.name(by), at };
  }
}

export function people(db: DB, viewer: string | null): { id: string; name: string }[] {
  return namePeople(
    db,
    db
      // guests: filtered by helper: namePeople drops guests and runs the name seam
      .query<{ id: string; name: string }, []>(
        "SELECT id, name FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name, id",
      )
      .all(),
    viewer,
  );
}

export function userIsWalker(db: DB, id: string): boolean {
  const row = db
    // guests: returns no other person's name: role and disabled check only
    .query<{ role: string; disabled_at: string | null }, [string]>('SELECT role, disabled_at FROM users WHERE id = ?')
    .get(id);
  if (!row) throw badRequest('walker_id no es una persona de la casa');
  if (row.role === 'guest' || row.disabled_at) throw badRequest('walker_id no es una persona de la casa');
  return true;
}

export function activePets(db: DB): PetRow[] {
  return db.query<PetRow, []>('SELECT * FROM mascotas_pets WHERE archived_at IS NULL ORDER BY sort, name, id').all();
}

export function getPet(db: DB, id: string): PetRow {
  const pet = db.query<PetRow, [string]>('SELECT * FROM mascotas_pets WHERE id = ? AND archived_at IS NULL').get(id);
  if (!pet) throw notFound('esa mascota no existe');
  return pet;
}

/* ---------------------------------------------------------------- pets */

function recordedSlots(db: DB, species: Species, day: string) {
  return db
    .query<{ day: string; slot: Slot }, [string, string, string]>(
      'SELECT day, slot FROM mascotas_meals WHERE species = ? AND day BETWEEN ? AND ?',
    )
    .all(species, shiftDay(day, -2), day);
}

export function petAlert(db: DB, pet: PetRow, day: string): string | null {
  const skipped = new Set(
    db
      .query<{ day: string; slot: string }, [string, string, string]>(
        'SELECT day, slot FROM mascotas_meal_skips WHERE pet_id = ? AND day BETWEEN ? AND ?',
      )
      .all(pet.id, shiftDay(day, -2), day)
      .map((r) => `${r.day}|${r.slot}`),
  );
  const count = skipCount(recordedSlots(db, pet.species, day), skipped);
  return skipAlert(count) ? `${pet.name} no comió ${count} veces en los últimos 3 días` : null;
}

export type DoseView = { med_id: string; pet_id: string; pet_name: string; name: string; dose: string; time: string; done: Done | null };

export function petView(db: DB, who: Who, pet: PetRow, day: string, doses: readonly DoseView[]) {
  const slots = walkSlots(pet.walks_per_day);
  const walked = slots.length
    ? db.query<{ n: number }, [string, string]>('SELECT COUNT(*) AS n FROM mascotas_walks WHERE pet_id = ? AND day = ?').get(pet.id, day)!.n
    : 0;
  const pendingDoses = doses.filter((d) => d.pet_id === pet.id && !d.done).length;
  const parts = [
    ...(slots.length ? [`Paseos hoy: ${Math.min(walked, slots.length)}/${slots.length}`] : []),
    ...(pendingDoses ? [`${pendingDoses} ${pendingDoses === 1 ? 'medicamento pendiente' : 'medicamentos pendientes'}`] : []),
  ];
  return {
    id: pet.id, name: pet.name, species: pet.species, breed: pet.breed, emoji: pet.emoji, birthday: pet.birthday,
    sex: pet.sex, neutered: pet.neutered === null ? null : pet.neutered === 1, chip: pet.chip, allergies: pet.allergies,
    vet: pet.vet, weight_kg: pet.weight_kg, notes: pet.notes, walks_per_day: pet.walks_per_day,
    walker_id: pet.walker_id, walker_name: who.name(pet.walker_id), sort: pet.sort,
    alert: petAlert(db, pet, day), status_line: parts.length ? parts.join(' · ') : null,
  };
}

/* --------------------------------------------------------------- walks */

export function walkView(db: DB, who: Who, pet: PetRow, slot: Slot, day: string) {
  const row = db
    .query<{ done_by: string | null; done_at: string }, [string, string, Slot]>(
      'SELECT done_by, done_at FROM mascotas_walks WHERE pet_id = ? AND day = ? AND slot = ?',
    )
    .get(pet.id, day, slot);
  return {
    pet_id: pet.id, pet_name: pet.name, slot, walker_name: who.name(pet.walker_id),
    done: row ? who.done(row.done_by, row.done_at) : null,
  };
}

export function walksFor(db: DB, who: Who, pets: readonly PetRow[], day: string) {
  return pets.flatMap((pet) => walkSlots(pet.walks_per_day).map((slot) => walkView(db, who, pet, slot, day)));
}

/* --------------------------------------------------------------- meals */

export function mealView(db: DB, who: Who, species: Species, slot: Slot, day: string, pets = activePets(db)) {
  const block = pets.filter((p) => p.species === species);
  const row = db
    .query<{ done_by: string | null; done_at: string }, [string, Slot, Species]>(
      'SELECT done_by, done_at FROM mascotas_meals WHERE day = ? AND slot = ? AND species = ?',
    )
    .get(day, slot, species);
  const skips = new Set(
    db.query<{ pet_id: string }, [string, Slot]>('SELECT pet_id FROM mascotas_meal_skips WHERE day = ? AND slot = ?')
      .all(day, slot).map((r) => r.pet_id),
  );
  return {
    species,
    label: block.length === 1 ? block[0]!.name : `${PLURAL[species]} (${block.length})`,
    slot,
    pets: block.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji })),
    done: row ? who.done(row.done_by, row.done_at) : null,
    skipped: block.filter((p) => skips.has(p.id)).map((p) => ({ id: p.id, name: p.name })),
  };
}

export function mealsFor(db: DB, who: Who, pets: readonly PetRow[], day: string) {
  return mealBlocks(pets.map((p) => p.species)).flatMap((species) =>
    (['manana', 'noche'] as const).map((slot) => mealView(db, who, species, slot, day, pets as PetRow[])));
}

/* --------------------------------------------------------------- meds */

const rule = (m: MedRow): MedRule => ({
  every: m.every, start_day: m.start_day, end_day: m.end_day, stopped_day: m.stopped_at ? houseDayOf(m.stopped_at) : null,
});

export function medRow(db: DB, id: string): MedRow {
  const med = db
    .query<MedRow, [string]>(
      'SELECT m.* FROM mascotas_meds m JOIN mascotas_pets p ON p.id = m.pet_id WHERE m.id = ? AND p.archived_at IS NULL',
    )
    .get(id);
  if (!med) throw notFound('ese medicamento no existe');
  return med;
}

export const medRule = rule;

export function medView(db: DB, who: Who, med: MedRow, day = today()) {
  const last = db
    .query<{ given_by: string | null; given_at: string }, [string]>(
      'SELECT given_by, given_at FROM mascotas_doses WHERE med_id = ? ORDER BY given_at DESC, day DESC, time DESC LIMIT 1',
    )
    .get(med.id);
  return {
    id: med.id, pet_id: med.pet_id, name: med.name, dose: med.dose, every: med.every, times: parseTimes(med.times),
    start_day: med.start_day, end_day: med.end_day, notes: med.notes, active: medActiveOn(rule(med), day),
    last_given: last ? who.done(last.given_by, last.given_at) : null,
  };
}

export function doseView(db: DB, who: Who, med: MedRow, petName: string, day: string, time: string): DoseView {
  const row = db
    .query<{ given_by: string | null; given_at: string }, [string, string, string]>(
      'SELECT given_by, given_at FROM mascotas_doses WHERE med_id = ? AND day = ? AND time = ?',
    )
    .get(med.id, day, time);
  return {
    med_id: med.id, pet_id: med.pet_id, pet_name: petName, name: med.name, dose: med.dose, time,
    done: row ? who.done(row.given_by, row.given_at) : null,
  };
}

export function dosesDue(db: DB, who: Who, day: string, pets: readonly PetRow[] = activePets(db)): DoseView[] {
  const byPet = new Map(pets.map((p) => [p.id, p]));
  const meds = db.query<MedRow, []>('SELECT * FROM mascotas_meds ORDER BY created_at, id').all();
  const out: DoseView[] = [];
  for (const med of meds) {
    const pet = byPet.get(med.pet_id);
    if (!pet || !medDueOn(rule(med), day)) continue;
    for (const time of doseTimes(med.times)) out.push(doseView(db, who, med, pet.name, day, time));
  }
  return out.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.pet_name.localeCompare(b.pet_name) || a.name.localeCompare(b.name));
}

/* ---------------------------------------------------------------- care */

export function careViews(db: DB, rows: readonly CareDbRow[], petNames: Map<string, string>, day: string) {
  const latest = new Set([...latestCare(rows).values()].map((r) => r.id));
  return rows.map((r) => ({
    id: r.id, pet_id: r.pet_id, pet_name: petNames.get(r.pet_id) ?? '', kind: r.kind, name: r.name,
    given_day: r.given_day, next_day: r.next_day, place: r.place, notes: r.notes,
    state: latest.has(r.id) ? careState(r.next_day, day) : null,
  }));
}

export function careOne(db: DB, id: string, day = today()) {
  const row = db
    .query<CareDbRow, [string]>(
      'SELECT c.* FROM mascotas_care c JOIN mascotas_pets p ON p.id = c.pet_id WHERE c.id = ? AND p.archived_at IS NULL',
    )
    .get(id);
  if (!row) throw notFound('ese registro no existe');
  const pet = db.query<{ name: string }, [string]>('SELECT name FROM mascotas_pets WHERE id = ?').get(row.pet_id)!;
  const siblings = db.query<CareDbRow, [string, string]>('SELECT * FROM mascotas_care WHERE pet_id = ? AND kind = ?').all(row.pet_id, row.kind);
  return careViews(db, siblings, new Map([[row.pet_id, pet.name]]), day).find((v) => v.id === id)!;
}

/* --------------------------------------------------------------- appts */

export type CalState = 'ok' | 'pendiente' | 'no_configurado' | 'error';
const CAL_WORD: Record<ApptRow['cal_state'], CalState> = { ok: 'ok', pending: 'pendiente', skipped: 'pendiente', error: 'error', none: 'no_configurado' };

export function apptView(r: ApptRow, petName: string) {
  return {
    id: r.id, pet_id: r.pet_id, pet_name: petName, kind: r.kind, day: r.day, time: r.time, place: r.place,
    reason: r.reason, status: r.status, notes: r.notes, in_google: r.cal_state === 'ok', cal_state: CAL_WORD[r.cal_state],
  };
}

export function apptOne(db: DB, id: string) {
  const row = db
    .query<ApptRow & { pet_name: string }, [string]>(
      `SELECT a.*, p.name AS pet_name FROM mascotas_appts a JOIN mascotas_pets p ON p.id = a.pet_id
        WHERE a.id = ? AND p.archived_at IS NULL`,
    )
    .get(id);
  if (!row) throw notFound('esa cita no existe');
  return apptView(row, row.pet_name);
}

function upcomingAppts(db: DB, day: string, limit: number) {
  return db
    .query<ApptRow & { pet_name: string }, [string, number]>(
      `SELECT a.*, p.name AS pet_name FROM mascotas_appts a JOIN mascotas_pets p ON p.id = a.pet_id
        WHERE a.status = 'pendiente' AND a.day >= ? AND p.archived_at IS NULL
        ORDER BY a.day, (a.time = ''), a.time, a.created_at, a.id LIMIT ?`,
    )
    .all(day, limit)
    .map((r) => apptView(r, r.pet_name));
}

/* --------------------------------------------------------------- state */

export function buildState(db: DB, viewer: string | null, day: string) {
  const who = new Who(db, viewer);
  const pets = activePets(db);
  const doses = dosesDue(db, who, day, pets);
  const names = new Map(pets.map((p) => [p.id, p.name]));
  const careRows = db.query<CareDbRow, []>('SELECT * FROM mascotas_care').all().filter((r) => names.has(r.pet_id));
  const upcoming = upcomingCare(careRows).slice(0, 10);
  const careById = new Map(careViews(db, careRows, names, day).map((v) => [v.id, v]));
  return {
    day,
    pets: pets.map((p) => petView(db, who, p, day, doses)),
    walks: walksFor(db, who, pets, day),
    meals: mealsFor(db, who, pets, day),
    doses,
    appts: upcomingAppts(db, day, 10),
    care: upcoming.map((r) => careById.get(r.id)!),
    people: people(db, viewer),
    supplies: suppliesList(db, day),
  };
}

/* --------------------------------------------------------------- ficha */

const KIND_WORD: Record<string, string> = {
  vacuna: 'Vacuna', desparasitacion_interna: 'Desparasitación interna', desparasitacion_externa: 'Desparasitación externa',
};
const APPT_WORD: Record<string, string> = { vet: 'veterinario', groomer: 'peluquería', otro: 'otra' };

export function buildFicha(db: DB, viewer: string | null, id: string) {
  const who = new Who(db, viewer);
  const pet = getPet(db, id);
  const day = today();
  const doses = dosesDue(db, who, day, [pet]);
  const names = new Map([[pet.id, pet.name]]);
  const meds = db.query<MedRow, [string]>('SELECT * FROM mascotas_meds WHERE pet_id = ? ORDER BY created_at DESC, id').all(id);
  const careRows = db.query<CareDbRow, [string]>('SELECT * FROM mascotas_care WHERE pet_id = ? ORDER BY given_day DESC, created_at DESC, id').all(id);
  const apptRows = db
    .query<ApptRow, [string]>('SELECT * FROM mascotas_appts WHERE pet_id = ? ORDER BY day DESC, time DESC, created_at DESC, id')
    .all(id);
  const appts = apptRows.map((r) => apptView(r, pet.name));
  const weights = weightRows(db, who, id);

  const recorded = new Set(
    db.query<{ day: string; slot: string }, [string, string]>('SELECT day, slot FROM mascotas_meals WHERE species = ? AND day >= ?')
      .all(pet.species, shiftDay(day, -13)).map((r) => `${r.day}|${r.slot}`),
  );
  const skipped = new Set(
    db.query<{ day: string; slot: string }, [string, string]>('SELECT day, slot FROM mascotas_meal_skips WHERE pet_id = ? AND day >= ?')
      .all(id, shiftDay(day, -13)).map((r) => `${r.day}|${r.slot}`),
  );
  const meals = Array.from({ length: 14 }, (_, i) => shiftDay(day, -i)).flatMap((d) =>
    (['noche', 'manana'] as const).map((slot) => ({
      day: d, slot, done: recorded.has(`${d}|${slot}`), skipped: skipped.has(`${d}|${slot}`),
    })));

  type Ev = { at: string; day: string; kind: string; text: string; by_name: string | null };
  const events: Ev[] = [
    ...db.query<{ day: string; slot: Slot; done_by: string | null; done_at: string }, [string]>(
      'SELECT day, slot, done_by, done_at FROM mascotas_walks WHERE pet_id = ? ORDER BY done_at DESC LIMIT 20').all(id)
      .map((r) => ({ at: r.done_at, day: r.day, kind: 'walk', text: `Paseo de ${SLOT_WORD[r.slot]}`, by_name: who.name(r.done_by) })),
    ...db.query<{ day: string; slot: Slot; done_by: string | null; done_at: string | null }, [string, string]>(
      `SELECT s.day, s.slot, m.done_by, m.done_at FROM mascotas_meal_skips s
         LEFT JOIN mascotas_meals m ON m.day = s.day AND m.slot = s.slot AND m.species = ?
        WHERE s.pet_id = ? ORDER BY s.day DESC, s.slot DESC LIMIT 20`).all(pet.species, id)
      .map((r) => ({ at: r.done_at ?? `${r.day}T00:00:00.000Z`, day: r.day, kind: 'meal_skip', text: `No comió (${SLOT_WORD[r.slot]})`, by_name: who.name(r.done_by) })),
    ...db.query<{ day: string; slot: Slot; done_by: string | null; done_at: string }, [string]>(
      'SELECT day, slot, done_by, done_at FROM mascotas_meals WHERE species = ? ORDER BY done_at DESC LIMIT 20').all(pet.species)
      .map((r) => ({ at: r.done_at, day: r.day, kind: 'meal', text: `Comida de ${SLOT_WORD[r.slot]}`, by_name: who.name(r.done_by) })),
    ...db.query<{ day: string; name: string; dose: string; given_by: string | null; given_at: string }, [string]>(
      `SELECT d.day, m.name, m.dose, d.given_by, d.given_at FROM mascotas_doses d JOIN mascotas_meds m ON m.id = d.med_id
        WHERE m.pet_id = ? ORDER BY d.given_at DESC LIMIT 20`).all(id)
      .map((r) => ({ at: r.given_at, day: r.day, kind: 'dose', text: `${r.name}${r.dose ? ` · ${r.dose}` : ''}`, by_name: who.name(r.given_by) })),
    ...careRows.slice(0, 20).map((r) => ({ at: r.created_at, day: r.given_day, kind: 'care', text: `${KIND_WORD[r.kind]}: ${r.name}`, by_name: null })),
    ...apptRows.slice(0, 20).map((r) => ({ at: r.created_at, day: r.day, kind: 'appt', text: `Cita (${APPT_WORD[r.kind]}) · ${r.status}`, by_name: null })),
  ]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, 20);

  return {
    pet: petView(db, who, pet, day, doses),
    meds: meds.map((m) => medView(db, who, m, day)),
    care: careViews(db, careRows, names, day),
    appts,
    meals,
    events,
    weights,
    weight_alert: weightAlert(weights),
    expenses: expenseRows(db, who, 'WHERE e.pet_id = ?', [id], 100),
    expense_totals: {
      month: expenseTotal(db, id, monthOf(day)),
      year: expenseTotal(db, id, day.slice(0, 4)),
    },
  };
}

/* -------------------------------------------------------------- widget */

export function buildWidget(db: DB, userId: string) {
  const who = new Who(db, userId);
  const day = today();
  const pets = activePets(db);
  const pending: { kind: 'walk' | 'meal' | 'dose'; text: string }[] = [
    ...walksFor(db, who, pets, day).filter((w) => !w.done)
      .map((w) => ({ kind: 'walk' as const, text: `Pasear a ${w.pet_name} · ${SLOT_WORD[w.slot]}` })),
    ...mealsFor(db, who, pets, day).filter((m) => !m.done)
      .map((m) => ({ kind: 'meal' as const, text: `Dar de comer a ${m.label} · ${SLOT_WORD[m.slot]}` })),
    ...dosesDue(db, who, day, pets).filter((d) => !d.done)
      .map((d) => ({ kind: 'dose' as const, text: `${d.pet_name}: ${d.name}${d.time ? ` · ${d.time}` : ''}` })),
  ];
  const next = upcomingAppts(db, day, 1)[0];
  return {
    pending: pending.slice(0, 3),
    pending_count: pending.length,
    next_appt: next ? { pet_name: next.pet_name, kind: next.kind, day: next.day, time: next.time } : null,
    low_supplies: suppliesList(db, day).filter((s) => s.state !== 'ok').slice(0, 3)
      .map((s) => ({ name: s.name, days_left: s.days_left, in_grocery: s.in_grocery })),
  };
}

/* ------------------------------------------------------------- weights */

export type WeightRow = { id: string; pet_id: string; day: string; kg: number; by_id: string | null; created_at: string };

export function weightView(who: Who, r: WeightRow) {
  return { id: r.id, pet_id: r.pet_id, day: r.day, kg: r.kg, by_name: who.name(r.by_id) };
}

/** Oldest to newest. */
export function weightRows(db: DB, who: Who, petId: string) {
  return db
    .query<WeightRow, [string]>('SELECT * FROM mascotas_weights WHERE pet_id = ? ORDER BY day, created_at, id')
    .all(petId)
    .map((r) => weightView(who, r));
}

export function weightOne(db: DB, id: string): WeightRow {
  const row = db
    .query<WeightRow, [string]>(
      'SELECT w.* FROM mascotas_weights w JOIN mascotas_pets p ON p.id = w.pet_id WHERE w.id = ? AND p.archived_at IS NULL',
    )
    .get(id);
  if (!row) throw notFound('esa pesada no existe');
  return row;
}

/** The pet's current weight is the kg of its latest-by-day pesada (unchanged when it has none). */
export function syncPetWeight(db: DB, petId: string): void {
  const last = db
    .query<{ kg: number }, [string]>('SELECT kg FROM mascotas_weights WHERE pet_id = ? ORDER BY day DESC, created_at DESC, id DESC LIMIT 1')
    .get(petId);
  db.query('UPDATE mascotas_pets SET weight_kg = ? WHERE id = ?').run(last ? last.kg : null, petId);
}

/* ------------------------------------------------------------ supplies */

export type SupplyRow = {
  id: string; name: string; for_species: Species | null; for_pet_id: string | null;
  category: 'comida' | 'arena' | 'medicamentos' | 'accesorios' | 'otro'; mode: 'consumible' | 'periodico';
  unit_label: string; unit_days: number; units_closed: number; opened_day: string | null; last_used_day: string | null;
  warn_days: number; grocery_item_id: string | null; notes: string; created_by: string | null;
  created_at: string; archived_at: string | null;
};

export function getSupply(db: DB, id: string): SupplyRow {
  const row = db.query<SupplyRow, [string]>('SELECT * FROM mascotas_supplies WHERE id = ? AND archived_at IS NULL').get(id);
  if (!row) throw notFound('ese producto no existe');
  return row;
}

function groceryActive(db: DB, itemId: string | null): boolean {
  if (!itemId) return false;
  return !!db.query("SELECT 1 FROM grocery_items WHERE id = ? AND state = 'active'").get(itemId);
}

export function supplyFull(db: DB, row: SupplyRow, day: string) {
  const petName = row.for_pet_id
    ? db.query<{ name: string }, [string]>('SELECT name FROM mascotas_pets WHERE id = ?').get(row.for_pet_id)?.name ?? null
    : null;
  const view = supplyView(row, day);
  return {
    id: row.id, name: row.name, for_species: row.for_species, for_pet_id: row.for_pet_id,
    for_label: petName ?? (row.for_species ? PLURAL[row.for_species] : 'Casa'),
    category: row.category, mode: row.mode, unit_label: row.unit_label, unit_days: row.unit_days,
    units_closed: row.units_closed, opened_day: row.opened_day, last_used_day: row.last_used_day,
    next_use_day: view.next_use_day, warn_days: row.warn_days, days_left: view.days_left, state: view.state,
    percent: view.percent, in_grocery: groceryActive(db, row.grocery_item_id), notes: row.notes,
  };
}

export function supplyOne(db: DB, id: string, day = today()) {
  return supplyFull(db, getSupply(db, id), day);
}

const STATE_ORDER = { agotado: 0, poco: 0, ok: 1 } as const;

export function suppliesList(db: DB, day: string) {
  return db
    .query<SupplyRow, []>('SELECT * FROM mascotas_supplies WHERE archived_at IS NULL ORDER BY created_at, id')
    .all()
    .map((r) => supplyFull(db, r, day))
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.days_left - b.days_left || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------ expenses */

type ExpenseDbRow = {
  id: string; day: string; amount_crc: number; category: string; pet_id: string | null; pet_name: string | null;
  note: string; source: 'manual' | 'cita' | 'compra'; source_id: string | null; by_id: string | null;
};

const expenseView = (who: Who, r: ExpenseDbRow) => ({
  id: r.id, day: r.day, amount_crc: r.amount_crc, category: r.category, pet_id: r.pet_id, pet_name: r.pet_name,
  note: r.note, source: r.source, source_id: r.source_id, by_name: who.name(r.by_id),
});

export function expenseRows(db: DB, who: Who, where: string, params: (string | number)[], limit?: number) {
  return db
    .query<ExpenseDbRow, (string | number)[]>(
      `SELECT e.*, p.name AS pet_name FROM mascotas_expenses e LEFT JOIN mascotas_pets p ON p.id = e.pet_id
        ${where} ORDER BY e.day DESC, e.created_at DESC, e.id DESC${limit ? ` LIMIT ${limit}` : ''}`,
    )
    .all(...params)
    .map((r) => expenseView(who, r));
}

export function expenseOne(db: DB, who: Who, id: string) {
  const row = expenseRows(db, who, 'WHERE e.id = ?', [id])[0];
  if (!row) throw notFound('ese gasto no existe');
  return row;
}

/** Total for one pet over a `YYYY-MM` month or a `YYYY` year prefix. */
export function expenseTotal(db: DB, petId: string, prefix: string): number {
  return db
    .query<{ n: number }, [string, string]>('SELECT COALESCE(SUM(amount_crc), 0) AS n FROM mascotas_expenses WHERE pet_id = ? AND day LIKE ?')
    .get(petId, `${prefix}%`)!.n;
}

export function buildMonth(db: DB, viewer: string | null, month: string) {
  const who = new Who(db, viewer);
  const names = new Map(db.query<{ id: string; name: string }, []>('SELECT id, name FROM mascotas_pets').all().map((p) => [p.id, p.name]));
  const all = db.query<{ day: string; amount_crc: number; category: string; pet_id: string | null }, []>(
    'SELECT day, amount_crc, category, pet_id FROM mascotas_expenses').all();
  return { ...monthSummary(all, month, names), items: expenseRows(db, who, 'WHERE e.day LIKE ?', [`${month}-%`]) };
}
