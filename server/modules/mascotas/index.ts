import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { refusePatHouseToken } from '../../lib/pat.ts';
import type { BurrowModule, Ctx, DailyHabitsCtx, ProvidedHabit, ViewCtx } from '../../module.ts';
import { shiftDay } from '../calendar/time.ts';
import { doseTimes, medDueOn, walkSlots, SLOTS, type Slot, type Species } from './due.ts';
import { exportMascotas, restoreMascotas } from './export.ts';
import {
  clockOrEmpty, clockValue, dayOrNull, dayValue, enumValue, has, isBirthday, objectValue, textValue,
} from './validate.ts';
import { closeGroceryItem, startSupplySync, syncSupplyAlerts } from './sync.ts';
import { monthOf } from './supplies.ts';
import {
  Who, activePets, buildMonth, expenseOne, getSupply, supplyOne, syncPetWeight, weightOne, weightView, apptOne, buildFicha, buildState, buildWidget, careOne, doseView, getPet, medRow, medRule, medView,
  mealView, petView, dosesDue, today, userIsWalker, walkView, houseDayOf,
} from './view.ts';

const SPECIES: readonly Species[] = ['perro', 'gato', 'otro'];
const CARE_KINDS = ['vacuna', 'desparasitacion_interna', 'desparasitacion_externa'] as const;
const APPT_KINDS = ['vet', 'groomer', 'otro'] as const;
const APPT_STATUS = ['pendiente', 'hecha', 'cancelada'] as const;
const SUPPLY_CATEGORIES = ['comida', 'arena', 'medicamentos', 'accesorios', 'otro'] as const;
const SUPPLY_MODES = ['consumible', 'periodico'] as const;
const EXPENSE_CATEGORIES = ['vet', 'groomer', 'comida', 'arena', 'medicamentos', 'accesorios', 'otro'] as const;
const EXPENSE_SOURCES = ['manual', 'cita', 'compra'] as const;
const EVERY = ['diaria', 'semanal', 'mensual', 'unica'] as const;

function personFor(ctx: Ctx): string {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : agentPerson(ctx.db, ctx.actor, null);
}

const body = async (ctx: Ctx) => objectValue(await ctx.body<unknown>());

function dayParam(value: unknown): string {
  return value === undefined || value === null || value === '' ? today() : dayValue(value, 'day');
}

/** The pet fields a body carries. On create every field takes its default; on patch only the ones present. */
function petFields(db: Ctx['db'], b: Record<string, unknown>, partial: boolean): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  const take = (key: string) => !partial || has(b, key);
  if (take('name')) out.name = textValue(b.name, 'name', { required: true });
  if (take('species')) {
    if (!partial && b.species === undefined) throw badRequest('species es obligatorio');
    out.species = enumValue(b.species, SPECIES, 'species');
  }
  if (take('breed')) out.breed = textValue(b.breed, 'breed');
  if (take('emoji')) out.emoji = textValue(b.emoji, 'emoji', { max: 16 });
  if (take('birthday')) {
    const v = b.birthday;
    if (v === undefined || v === null || v === '') out.birthday = null;
    else if (isBirthday(v)) out.birthday = v;
    else throw badRequest('birthday debe ser AAAA, AAAA-MM o AAAA-MM-DD');
  }
  if (take('sex')) out.sex = b.sex === undefined || b.sex === null || b.sex === '' ? null : enumValue(b.sex, ['macho', 'hembra'], 'sex');
  if (take('neutered')) {
    if (b.neutered === undefined || b.neutered === null) out.neutered = null;
    else if (typeof b.neutered === 'boolean') out.neutered = b.neutered ? 1 : 0;
    else throw badRequest('neutered debe ser verdadero o falso');
  }
  if (take('chip')) out.chip = textValue(b.chip, 'chip');
  if (take('allergies')) out.allergies = textValue(b.allergies, 'allergies', { max: 300 });
  if (take('vet')) out.vet = textValue(b.vet, 'vet');
  if (take('weight_kg')) {
    const v = b.weight_kg;
    if (v === undefined || v === null || v === '') out.weight_kg = null;
    else if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 500) out.weight_kg = v;
    else throw badRequest('weight_kg debe ser un número entre 0 y 500');
  }
  if (take('notes')) out.notes = textValue(b.notes, 'notes', { max: 2000, multiline: true });
  if (take('walks_per_day')) {
    const v = b.walks_per_day ?? 0;
    if (v !== 0 && v !== 1 && v !== 2) throw badRequest('walks_per_day debe ser 0, 1 o 2');
    out.walks_per_day = v;
  }
  if (take('walker_id')) {
    const v = b.walker_id;
    if (v === undefined || v === null || v === '') out.walker_id = null;
    else if (typeof v === 'string' && userIsWalker(db, v)) out.walker_id = v;
    else throw badRequest('walker_id no es una persona de la casa');
  }
  return out;
}

function timesList(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (!Array.isArray(value) || value.length > 8) throw badRequest('times debe ser una lista de hasta 8 horas HH:MM');
  return [...new Set(value.map((t) => clockValue(t, 'times')))].sort().join(',');
}

function walkInput(ctx: Ctx, b: Record<string, unknown>) {
  const pet = getPet(ctx.db, typeof b.pet_id === 'string' ? b.pet_id : '');
  const slot = enumValue(b.slot, SLOTS, 'slot');
  if (!walkSlots(pet.walks_per_day).includes(slot)) throw badRequest(`${pet.name} no tiene paseo de ${slot === 'manana' ? 'mañana' : 'noche'}`);
  return { pet, slot, day: dayParam(b.day) };
}

function mealInput(ctx: Ctx, b: Record<string, unknown>) {
  const species = enumValue(b.species, SPECIES, 'species');
  const slot = enumValue(b.slot, SLOTS, 'slot');
  const pets = activePets(ctx.db).filter((p) => p.species === species);
  if (pets.length === 0) throw badRequest('no hay mascotas de esa especie');
  return { species, slot, pets, day: dayParam(b.day) };
}

function doseInput(ctx: Ctx, b: Record<string, unknown>) {
  const med = medRow(ctx.db, typeof b.med_id === 'string' ? b.med_id : '');
  const time = clockOrEmpty(b.time, 'time');
  const pet = getPet(ctx.db, med.pet_id);
  return { med, pet, time, day: dayParam(b.day) };
}

function widget(ctx: ViewCtx) {
  return buildWidget(ctx.db, ctx.userId);
}

/** One walk habit per pet and slot for the pet's walker. Reads only. */
export function mascotasHabits({ db, userId, day }: DailyHabitsCtx): ProvidedHabit[] {
  const pets = db
    .query<{ id: string; name: string; emoji: string; walks_per_day: number }, [string]>(
      `SELECT id, name, emoji, walks_per_day FROM mascotas_pets
        WHERE archived_at IS NULL AND walker_id = ? AND walks_per_day > 0 ORDER BY sort, name, id`,
    )
    .all(userId);
  return pets.flatMap((pet) =>
    walkSlots(pet.walks_per_day).map((slot) => {
      const days = new Set(
        db.query<{ day: string }, [string, Slot, string]>('SELECT day FROM mascotas_walks WHERE pet_id = ? AND slot = ? AND day <= ?')
          .all(pet.id, slot, day).map((r) => r.day),
      );
      let streak = 0;
      for (let d = shiftDay(day, -1); streak < 365 && days.has(d); d = shiftDay(d, -1)) streak += 1;
      return {
        id: `provided:mascotas:walk:${pet.id}:${slot}` as const,
        name: `Pasear a ${pet.name} · ${slot === 'manana' ? 'mañana' : 'noche'}`,
        picture: pet.emoji || '🐕',
        done: days.has(day),
        streak,
        href: '/mascotas',
      };
    }));
}

function intIn(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw badRequest(`${label} debe ser un número entero entre ${min} y ${max}`);
  }
  return value;
}

type SupplyDb = ReturnType<typeof getSupply>;

/** The supply fields a body carries (create: all, with defaults; patch: only those present). */
function supplyFields(db: Ctx['db'], b: Record<string, unknown>, current: SupplyDb | null): Record<string, string | number | null> {
  const partial = current !== null;
  const out: Record<string, string | number | null> = {};
  const take = (key: string) => !partial || has(b, key);
  if (take('name')) out.name = textValue(b.name, 'name', { required: true });
  if (take('category')) out.category = enumValue(b.category, SUPPLY_CATEGORIES, 'category');
  if (take('mode')) out.mode = enumValue(b.mode, SUPPLY_MODES, 'mode');
  if (take('unit_label')) out.unit_label = textValue(b.unit_label, 'unit_label', { max: 30 }) || 'unidad';
  if (take('unit_days')) {
    const v = b.unit_days;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 3650) throw badRequest('unit_days debe ser un número mayor que 0 y hasta 3650');
    out.unit_days = v;
  }
  if (take('units_closed')) out.units_closed = b.units_closed === undefined || b.units_closed === null ? 0 : intIn(b.units_closed, 'units_closed', 0, 1000);
  if (take('opened_day')) out.opened_day = dayOrNull(b.opened_day, 'opened_day');
  if (take('last_used_day')) out.last_used_day = dayOrNull(b.last_used_day, 'last_used_day');
  if (take('warn_days')) out.warn_days = b.warn_days === undefined || b.warn_days === null ? 5 : intIn(b.warn_days, 'warn_days', 0, 60);
  if (take('notes')) out.notes = textValue(b.notes, 'notes', { max: 500, multiline: true });
  if (take('for_species') || take('for_pet_id')) {
    const species = b.for_species === undefined || b.for_species === null || b.for_species === '' ? null : enumValue(b.for_species, SPECIES, 'for_species');
    const petId = b.for_pet_id === undefined || b.for_pet_id === null || b.for_pet_id === '' ? null : b.for_pet_id;
    if (species !== null && petId !== null) throw badRequest('un producto es para una especie o para una mascota, no ambas');
    if (petId !== null) {
      if (typeof petId !== 'string') throw badRequest('for_pet_id debe ser texto');
      getPet(db, petId);
    }
    out.for_species = species;
    out.for_pet_id = petId as string | null;
  }
  return out;
}

function expenseInput(ctx: Ctx, b: Record<string, unknown>, current: Record<string, unknown> | null) {
  const partial = current !== null;
  const out: Record<string, string | number | null> = {};
  const take = (key: string) => !partial || has(b, key);
  if (take('amount_crc')) out.amount_crc = intIn(b.amount_crc, 'amount_crc', 1, 100_000_000);
  if (take('day')) out.day = dayParam(b.day);
  if (take('category')) out.category = enumValue(b.category, EXPENSE_CATEGORIES, 'category');
  if (take('pet_id')) {
    const v = b.pet_id;
    if (v === undefined || v === null || v === '') out.pet_id = null;
    else if (typeof v === 'string') out.pet_id = getPet(ctx.db, v).id;
    else throw badRequest('pet_id debe ser texto');
  }
  if (take('note')) out.note = textValue(b.note, 'note', { max: 200 });
  if (!partial) {
    out.source = b.source === undefined || b.source === null ? 'manual' : enumValue(b.source, EXPENSE_SOURCES, 'source');
    out.source_id = b.source_id === undefined || b.source_id === null || b.source_id === '' ? null : textValue(b.source_id, 'source_id');
  }
  return out;
}

const supplyAudit = (ctx: Ctx) => (action: string, id: string, meta: Record<string, unknown>) => audit(ctx.db, ctx.actor, action, id, meta);

export const mascotas: BurrowModule = {
  id: 'mascotas',
  title: 'Mascotas',
  nav: { label: 'Mascotas', glyph: 'paw', href: '/mascotas', order: 76 },
  migrations: [
    { name: 'mascotas/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') },
    { name: 'mascotas/002_fase2.sql', sql: readFileSync(join(import.meta.dir, '002_fase2.sql'), 'utf8') },
  ],
  routes: [
    {
      method: 'GET', path: '/state', scope: 'mascotas:read',
      handler: (ctx) => buildState(ctx.db, personFor(ctx), dayParam(ctx.url.searchParams.get('day'))),
    },
    {
      method: 'GET', path: '/pets/:id', scope: 'mascotas:read',
      handler: (ctx) => buildFicha(ctx.db, personFor(ctx), ctx.params.id!),
    },
    {
      method: 'POST', path: '/pets', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const fields = petFields(ctx.db, await body(ctx), false);
        return ctx.db.transaction(() => {
          const id = rid('pet');
          const sort = ctx.db.query<{ n: number }, []>('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM mascotas_pets').get()!.n;
          const all = { id, ...fields, sort, created_at: now() };
          ctx.db.query(`INSERT INTO mascotas_pets (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map(() => '?').join(', ')})`)
            .run(...(Object.values(all) as (string | number | null)[]));
          audit(ctx.db, ctx.actor, 'mascotas.pet.add', id, { user: userId });
          const who = new Who(ctx.db, userId);
          return petView(ctx.db, who, getPet(ctx.db, id), today(), []);
        }).immediate();
      },
    },
    {
      method: 'PATCH', path: '/pets/:id', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const id = getPet(ctx.db, ctx.params.id!).id;
        const fields = petFields(ctx.db, await body(ctx), true);
        return ctx.db.transaction(() => {
          const keys = Object.keys(fields);
          if (keys.length) {
            ctx.db.query(`UPDATE mascotas_pets SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
              .run(...(Object.values(fields) as (string | number | null)[]), id);
          }
          audit(ctx.db, ctx.actor, 'mascotas.pet.edit', id, { user: userId, fields: keys });
          const who = new Who(ctx.db, userId);
          return petView(ctx.db, who, getPet(ctx.db, id), today(), dosesDue(ctx.db, who, today()));
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/pets/:id/archive', scope: 'mascotas:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        return ctx.db.transaction(() => {
          const pet = getPet(ctx.db, ctx.params.id!);
          ctx.db.query('UPDATE mascotas_pets SET archived_at = ? WHERE id = ?').run(now(), pet.id);
          audit(ctx.db, ctx.actor, 'mascotas.pet.archive', pet.id, { user: userId });
          return { ok: true };
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/walks', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const { pet, slot, day } = walkInput(ctx, await body(ctx));
        return ctx.db.transaction(() => {
          ctx.db.query('INSERT INTO mascotas_walks (pet_id, day, slot, done_by, done_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
            .run(pet.id, day, slot, userId, now());
          audit(ctx.db, ctx.actor, 'mascotas.walk.mark', pet.id, { user: userId, day, slot });
          return walkView(ctx.db, new Who(ctx.db, userId), pet, slot, day);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/walks/undo', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const { pet, slot, day } = walkInput(ctx, await body(ctx));
        return ctx.db.transaction(() => {
          ctx.db.query('DELETE FROM mascotas_walks WHERE pet_id = ? AND day = ? AND slot = ?').run(pet.id, day, slot);
          audit(ctx.db, ctx.actor, 'mascotas.walk.undo', pet.id, { user: userId, day, slot });
          return walkView(ctx.db, new Who(ctx.db, userId), pet, slot, day);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/meals', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const b = await body(ctx);
        const { species, slot, pets, day } = mealInput(ctx, b);
        const raw = b.skipped ?? [];
        if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string')) throw badRequest('skipped debe ser una lista de ids');
        const skipped = [...new Set(raw as string[])];
        for (const id of skipped) {
          if (!pets.some((p) => p.id === id)) throw badRequest('skipped solo admite mascotas de ese grupo');
        }
        return ctx.db.transaction(() => {
          ctx.db.query('INSERT INTO mascotas_meals (day, slot, species, done_by, done_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
            .run(day, slot, species, userId, now());
          ctx.db.query('DELETE FROM mascotas_meal_skips WHERE day = ? AND slot = ? AND pet_id IN (SELECT id FROM mascotas_pets WHERE species = ?)')
            .run(day, slot, species);
          for (const id of skipped) {
            ctx.db.query('INSERT INTO mascotas_meal_skips (day, slot, pet_id) VALUES (?, ?, ?)').run(day, slot, id);
          }
          audit(ctx.db, ctx.actor, 'mascotas.meal.mark', species, { user: userId, day, slot, skipped });
          return mealView(ctx.db, new Who(ctx.db, userId), species, slot, day, pets);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/meals/undo', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const { species, slot, pets, day } = mealInput(ctx, await body(ctx));
        return ctx.db.transaction(() => {
          ctx.db.query('DELETE FROM mascotas_meals WHERE day = ? AND slot = ? AND species = ?').run(day, slot, species);
          ctx.db.query('DELETE FROM mascotas_meal_skips WHERE day = ? AND slot = ? AND pet_id IN (SELECT id FROM mascotas_pets WHERE species = ?)')
            .run(day, slot, species);
          audit(ctx.db, ctx.actor, 'mascotas.meal.undo', species, { user: userId, day, slot });
          return mealView(ctx.db, new Who(ctx.db, userId), species, slot, day, pets);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/meds', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const b = await body(ctx);
        const pet = getPet(ctx.db, typeof b.pet_id === 'string' ? b.pet_id : '');
        const name = textValue(b.name, 'name', { required: true });
        const dose = textValue(b.dose, 'dose');
        const every = enumValue(b.every, EVERY, 'every');
        const times = timesList(b.times);
        const start = b.start_day === undefined || b.start_day === null ? today() : dayValue(b.start_day, 'start_day');
        const end = dayOrNull(b.end_day, 'end_day');
        if (end !== null && end < start) throw badRequest('end_day no puede ser antes de start_day');
        const notes = textValue(b.notes, 'notes', { max: 500, multiline: true });
        return ctx.db.transaction(() => {
          const id = rid('med');
          ctx.db.query(
            `INSERT INTO mascotas_meds (id, pet_id, name, dose, every, times, start_day, end_day, notes, created_at, stopped_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          ).run(id, pet.id, name, dose, every, times, start, end, notes, now());
          audit(ctx.db, ctx.actor, 'mascotas.med.add', id, { user: userId, pet: pet.id });
          return medView(ctx.db, new Who(ctx.db, userId), medRow(ctx.db, id));
        }).immediate();
      },
    },
    {
      method: 'PATCH', path: '/meds/:id', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const med = medRow(ctx.db, ctx.params.id!);
        const b = await body(ctx);
        const next = {
          name: has(b, 'name') ? textValue(b.name, 'name', { required: true }) : med.name,
          dose: has(b, 'dose') ? textValue(b.dose, 'dose') : med.dose,
          every: has(b, 'every') ? enumValue(b.every, EVERY, 'every') : med.every,
          times: has(b, 'times') ? timesList(b.times) : med.times,
          start_day: has(b, 'start_day') ? dayValue(b.start_day, 'start_day') : med.start_day,
          end_day: has(b, 'end_day') ? dayOrNull(b.end_day, 'end_day') : med.end_day,
          notes: has(b, 'notes') ? textValue(b.notes, 'notes', { max: 500, multiline: true }) : med.notes,
        };
        if (next.end_day !== null && next.end_day < next.start_day) throw badRequest('end_day no puede ser antes de start_day');
        return ctx.db.transaction(() => {
          ctx.db.query('UPDATE mascotas_meds SET name = ?, dose = ?, every = ?, times = ?, start_day = ?, end_day = ?, notes = ? WHERE id = ?')
            .run(next.name, next.dose, next.every, next.times, next.start_day, next.end_day, next.notes, med.id);
          audit(ctx.db, ctx.actor, 'mascotas.med.edit', med.id, { user: userId });
          return medView(ctx.db, new Who(ctx.db, userId), medRow(ctx.db, med.id));
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/meds/:id/stop', scope: 'mascotas:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        return ctx.db.transaction(() => {
          const med = medRow(ctx.db, ctx.params.id!);
          ctx.db.query('UPDATE mascotas_meds SET stopped_at = COALESCE(stopped_at, ?) WHERE id = ?').run(now(), med.id);
          audit(ctx.db, ctx.actor, 'mascotas.med.stop', med.id, { user: userId });
          return medView(ctx.db, new Who(ctx.db, userId), medRow(ctx.db, med.id));
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/doses', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const { med, pet, time, day } = doseInput(ctx, await body(ctx));
        if (!medDueOn(medRule(med), day) || !doseTimes(med.times).includes(time)) {
          throw badRequest('esa dosis no corresponde a ese día u hora');
        }
        return ctx.db.transaction(() => {
          ctx.db.query('INSERT INTO mascotas_doses (med_id, day, time, given_by, given_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
            .run(med.id, day, time, userId, now());
          audit(ctx.db, ctx.actor, 'mascotas.dose.give', med.id, { user: userId, day, time });
          return doseView(ctx.db, new Who(ctx.db, userId), med, pet.name, day, time);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/doses/undo', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const { med, pet, time, day } = doseInput(ctx, await body(ctx));
        return ctx.db.transaction(() => {
          ctx.db.query('DELETE FROM mascotas_doses WHERE med_id = ? AND day = ? AND time = ?').run(med.id, day, time);
          audit(ctx.db, ctx.actor, 'mascotas.dose.undo', med.id, { user: userId, day, time });
          return doseView(ctx.db, new Who(ctx.db, userId), med, pet.name, day, time);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/care', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const b = await body(ctx);
        const pet = getPet(ctx.db, typeof b.pet_id === 'string' ? b.pet_id : '');
        const kind = enumValue(b.kind, CARE_KINDS, 'kind');
        const name = textValue(b.name, 'name', { required: true });
        const given = dayValue(b.given_day, 'given_day');
        const next = dayOrNull(b.next_day, 'next_day');
        if (next !== null && next < given) throw badRequest('next_day no puede ser antes de given_day');
        const place = textValue(b.place, 'place');
        const notes = textValue(b.notes, 'notes', { max: 500, multiline: true });
        return ctx.db.transaction(() => {
          const id = rid('care');
          ctx.db.query('INSERT INTO mascotas_care (id, pet_id, kind, name, given_day, next_day, place, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(id, pet.id, kind, name, given, next, place, notes, now());
          audit(ctx.db, ctx.actor, 'mascotas.care.add', id, { user: userId, pet: pet.id });
          return careOne(ctx.db, id);
        }).immediate();
      },
    },
    {
      method: 'PATCH', path: '/care/:id', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const current = careOne(ctx.db, ctx.params.id!);
        const b = await body(ctx);
        const next = {
          kind: has(b, 'kind') ? enumValue(b.kind, CARE_KINDS, 'kind') : current.kind,
          name: has(b, 'name') ? textValue(b.name, 'name', { required: true }) : current.name,
          given_day: has(b, 'given_day') ? dayValue(b.given_day, 'given_day') : current.given_day,
          next_day: has(b, 'next_day') ? dayOrNull(b.next_day, 'next_day') : current.next_day,
          place: has(b, 'place') ? textValue(b.place, 'place') : current.place,
          notes: has(b, 'notes') ? textValue(b.notes, 'notes', { max: 500, multiline: true }) : current.notes,
        };
        if (next.next_day !== null && next.next_day < next.given_day) throw badRequest('next_day no puede ser antes de given_day');
        return ctx.db.transaction(() => {
          ctx.db.query('UPDATE mascotas_care SET kind = ?, name = ?, given_day = ?, next_day = ?, place = ?, notes = ? WHERE id = ?')
            .run(next.kind, next.name, next.given_day, next.next_day, next.place, next.notes, current.id);
          audit(ctx.db, ctx.actor, 'mascotas.care.edit', current.id, { user: userId });
          return careOne(ctx.db, current.id);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/care/:id/delete', scope: 'mascotas:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        return ctx.db.transaction(() => {
          const row = careOne(ctx.db, ctx.params.id!);
          ctx.db.query('DELETE FROM mascotas_care WHERE id = ?').run(row.id);
          audit(ctx.db, ctx.actor, 'mascotas.care.delete', row.id, { user: userId });
          return { ok: true };
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/appts', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const b = await body(ctx);
        const pet = getPet(ctx.db, typeof b.pet_id === 'string' ? b.pet_id : '');
        const kind = enumValue(b.kind, APPT_KINDS, 'kind');
        const day = dayValue(b.day, 'day');
        const time = clockOrEmpty(b.time, 'time');
        const place = textValue(b.place, 'place');
        const reason = textValue(b.reason, 'reason', { max: 200 });
        const notes = textValue(b.notes, 'notes', { max: 500, multiline: true });
        return ctx.db.transaction(() => {
          const id = rid('appt');
          ctx.db.query("INSERT INTO mascotas_appts (id, pet_id, kind, day, time, place, reason, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?)")
            .run(id, pet.id, kind, day, time, place, reason, notes, now());
          audit(ctx.db, ctx.actor, 'mascotas.appt.add', id, { user: userId, pet: pet.id });
          return apptOne(ctx.db, id);
        }).immediate();
      },
    },
    {
      method: 'PATCH', path: '/appts/:id', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const current = apptOne(ctx.db, ctx.params.id!);
        const b = await body(ctx);
        const next = {
          kind: has(b, 'kind') ? enumValue(b.kind, APPT_KINDS, 'kind') : current.kind,
          day: has(b, 'day') ? dayValue(b.day, 'day') : current.day,
          time: has(b, 'time') ? clockOrEmpty(b.time, 'time') : current.time,
          place: has(b, 'place') ? textValue(b.place, 'place') : current.place,
          reason: has(b, 'reason') ? textValue(b.reason, 'reason', { max: 200 }) : current.reason,
          status: has(b, 'status') ? enumValue(b.status, APPT_STATUS, 'status') : current.status,
          notes: has(b, 'notes') ? textValue(b.notes, 'notes', { max: 500, multiline: true }) : current.notes,
        };
        return ctx.db.transaction(() => {
          ctx.db.query('UPDATE mascotas_appts SET kind = ?, day = ?, time = ?, place = ?, reason = ?, status = ?, notes = ? WHERE id = ?')
            .run(next.kind, next.day, next.time, next.place, next.reason, next.status, next.notes, current.id);
          audit(ctx.db, ctx.actor, 'mascotas.appt.edit', current.id, { user: userId, status: next.status });
          return apptOne(ctx.db, current.id);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/pets/:id/weights', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const pet = getPet(ctx.db, ctx.params.id!);
        const b = await body(ctx);
        const kg = b.kg;
        if (typeof kg !== 'number' || !Number.isFinite(kg) || kg <= 0 || kg > 500) throw badRequest('kg debe ser un número entre 0 y 500');
        const day = dayParam(b.day);
        return ctx.db.transaction(() => {
          const id = rid('wt');
          ctx.db.query('INSERT INTO mascotas_weights (id, pet_id, day, kg, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, pet.id, day, kg, userId, now());
          syncPetWeight(ctx.db, pet.id);
          audit(ctx.db, ctx.actor, 'mascotas.weight.add', id, { user: userId, pet: pet.id, kg });
          return weightView(new Who(ctx.db, userId), weightOne(ctx.db, id));
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/weights/:id/delete', scope: 'mascotas:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        return ctx.db.transaction(() => {
          const row = weightOne(ctx.db, ctx.params.id!);
          ctx.db.query('DELETE FROM mascotas_weights WHERE id = ?').run(row.id);
          syncPetWeight(ctx.db, row.pet_id);
          audit(ctx.db, ctx.actor, 'mascotas.weight.delete', row.id, { user: userId, pet: row.pet_id });
          return { ok: true };
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/supplies', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const f = supplyFields(ctx.db, await body(ctx), null);
        const id = rid('sup');
        ctx.db.transaction(() => {
          const all = { id, ...f, grocery_item_id: null, created_by: userId, created_at: now() };
          ctx.db.query(`INSERT INTO mascotas_supplies (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map(() => '?').join(', ')})`)
            .run(...(Object.values(all) as (string | number | null)[]));
          audit(ctx.db, ctx.actor, 'mascotas.supply.add', id, { user: userId });
        }).immediate();
        syncSupplyAlerts(ctx.db, today(), supplyAudit(ctx));
        return supplyOne(ctx.db, id);
      },
    },
    {
      method: 'PATCH', path: '/supplies/:id', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const current = getSupply(ctx.db, ctx.params.id!);
        const f = supplyFields(ctx.db, await body(ctx), current);
        ctx.db.transaction(() => {
          const keys = Object.keys(f);
          if (keys.length) {
            ctx.db.query(`UPDATE mascotas_supplies SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
              .run(...(Object.values(f) as (string | number | null)[]), current.id);
          }
          audit(ctx.db, ctx.actor, 'mascotas.supply.edit', current.id, { user: userId, fields: keys });
        }).immediate();
        syncSupplyAlerts(ctx.db, today(), supplyAudit(ctx));
        return supplyOne(ctx.db, current.id);
      },
    },
    {
      method: 'POST', path: '/supplies/:id/archive', scope: 'mascotas:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        return ctx.db.transaction(() => {
          const row = getSupply(ctx.db, ctx.params.id!);
          ctx.db.query('UPDATE mascotas_supplies SET archived_at = ? WHERE id = ?').run(now(), row.id);
          audit(ctx.db, ctx.actor, 'mascotas.supply.archive', row.id, { user: userId });
          return { ok: true };
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/supplies/:id/open', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const row = getSupply(ctx.db, ctx.params.id!);
        const day = dayParam((await body(ctx)).day);
        if (row.mode !== 'consumible') throw badRequest('solo los productos consumibles se abren');
        if (row.units_closed < 1) throw badRequest('No hay unidades cerradas');
        ctx.db.transaction(() => {
          ctx.db.query('UPDATE mascotas_supplies SET units_closed = units_closed - 1, opened_day = ? WHERE id = ?').run(day, row.id);
          audit(ctx.db, ctx.actor, 'mascotas.supply.open', row.id, { user: userId, day });
        }).immediate();
        syncSupplyAlerts(ctx.db, today(), supplyAudit(ctx));
        return supplyOne(ctx.db, row.id);
      },
    },
    {
      method: 'POST', path: '/supplies/:id/use', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const row = getSupply(ctx.db, ctx.params.id!);
        const day = dayParam((await body(ctx)).day);
        if (row.mode !== 'periodico') throw badRequest('solo los productos periódicos se usan por turnos');
        ctx.db.transaction(() => {
          ctx.db.query('UPDATE mascotas_supplies SET last_used_day = ?, units_closed = MAX(0, units_closed - 1) WHERE id = ?').run(day, row.id);
          audit(ctx.db, ctx.actor, 'mascotas.supply.use', row.id, { user: userId, day });
        }).immediate();
        syncSupplyAlerts(ctx.db, today(), supplyAudit(ctx));
        return supplyOne(ctx.db, row.id);
      },
    },
    {
      method: 'POST', path: '/supplies/:id/bought', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const row = getSupply(ctx.db, ctx.params.id!);
        const b = await body(ctx);
        const units = intIn(b.units, 'units', 1, 1000);
        const price = b.price_crc === undefined || b.price_crc === null || b.price_crc === '' ? null : intIn(b.price_crc, 'price_crc', 1, 100_000_000);
        const day = dayParam(b.day);
        const expenseId = ctx.db.transaction(() => {
          ctx.db.query('UPDATE mascotas_supplies SET units_closed = units_closed + ?, grocery_item_id = NULL WHERE id = ?').run(units, row.id);
          closeGroceryItem(ctx.db, row.grocery_item_id, userId, supplyAudit(ctx));
          audit(ctx.db, ctx.actor, 'mascotas.supply.bought', row.id, { user: userId, units, day });
          if (price === null) return null;
          const id = rid('exp');
          ctx.db.query(
            `INSERT INTO mascotas_expenses (id, day, amount_crc, category, pet_id, note, source, source_id, by_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'compra', ?, ?, ?)`,
          ).run(id, day, price, row.category, row.for_pet_id, row.name, row.id, userId, now());
          audit(ctx.db, ctx.actor, 'mascotas.expense.add', id, { user: userId, source: 'compra', amount_crc: price });
          return id;
        }).immediate();
        syncSupplyAlerts(ctx.db, today(), supplyAudit(ctx));
        return { supply: supplyOne(ctx.db, row.id), expense: expenseId ? expenseOne(ctx.db, new Who(ctx.db, userId), expenseId) : null };
      },
    },
    {
      method: 'GET', path: '/expenses', scope: 'mascotas:read',
      handler: (ctx) => {
        const raw = ctx.url.searchParams.get('month');
        const month = raw === null || raw === '' ? monthOf(today()) : raw;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest('month debe ser AAAA-MM');
        return buildMonth(ctx.db, personFor(ctx), month);
      },
    },
    {
      method: 'POST', path: '/expenses', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const f = expenseInput(ctx, await body(ctx), null);
        return ctx.db.transaction(() => {
          const id = rid('exp');
          const all = { id, ...f, by_id: userId, created_at: now() };
          ctx.db.query(`INSERT INTO mascotas_expenses (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map(() => '?').join(', ')})`)
            .run(...(Object.values(all) as (string | number | null)[]));
          audit(ctx.db, ctx.actor, 'mascotas.expense.add', id, { user: userId, source: f.source, amount_crc: f.amount_crc });
          return expenseOne(ctx.db, new Who(ctx.db, userId), id);
        }).immediate();
      },
    },
    {
      method: 'PATCH', path: '/expenses/:id', scope: 'mascotas:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const who = new Who(ctx.db, userId);
        const current = expenseOne(ctx.db, who, ctx.params.id!);
        const f = expenseInput(ctx, await body(ctx), current);
        return ctx.db.transaction(() => {
          const keys = Object.keys(f);
          if (keys.length) {
            ctx.db.query(`UPDATE mascotas_expenses SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
              .run(...(Object.values(f) as (string | number | null)[]), current.id);
          }
          audit(ctx.db, ctx.actor, 'mascotas.expense.edit', current.id, { user: userId, fields: keys });
          return expenseOne(ctx.db, who, current.id);
        }).immediate();
      },
    },
    {
      method: 'POST', path: '/expenses/:id/delete', scope: 'mascotas:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        return ctx.db.transaction(() => {
          const row = expenseOne(ctx.db, new Who(ctx.db, userId), ctx.params.id!);
          ctx.db.query('DELETE FROM mascotas_expenses WHERE id = ?').run(row.id);
          audit(ctx.db, ctx.actor, 'mascotas.expense.delete', row.id, { user: userId });
          return { ok: true };
        }).immediate();
      },
    },
  ],
  widget,
  start: (db) => startSupplySync(db),
  dailyHabits: mascotasHabits,
  exportContent: exportMascotas,
  restore: restoreMascotas,
};
