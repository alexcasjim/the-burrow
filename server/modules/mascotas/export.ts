import type { DB } from '../../db.ts';
import { encodeMarker } from '../../lib/marker.ts';
import { completeFolder, exactKeys, fileText, folderEntries, markerRowsByLine, nonBlank, remapUser, validDay, validIso } from '../../lib/restore.ts';
import type { ExportFile, RestorePeople } from '../../module.ts';
import { isBirthday, isClock } from './validate.ts';

/**
 * Mascotas export: one readable markdown file per table, every row followed by a
 * machine marker (`<!-- mascotas-<kind>:<base64url json> -->`). People travel by
 * name and come back through `RestorePeople`.
 */

type Check = (value: unknown) => boolean;
const text: Check = (v) => typeof v === 'string';
const name: Check = (v) => nonBlank(v);
const orNull = (c: Check): Check => (v) => v === null || c(v);
const oneOf = (...allowed: string[]): Check => (v) => typeof v === 'string' && allowed.includes(v);
const whole = (...allowed: number[]): Check => (v) => typeof v === 'number' && allowed.includes(v);
const real: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const day: Check = validDay;
const iso: Check = validIso;
const clockOrEmpty: Check = (v) => v === '' || isClock(v);
const timesList: Check = (v) => typeof v === 'string' && (v === '' || v.split(',').every(isClock));

/** `user: true` columns hold a user id in the table and the person's name in the export. */
type Col = { key: string; check: Check; user?: boolean };
type Spec = {
  kind: string;
  file: string;
  table: string;
  cols: Col[];
  order: string;
  render: (row: Row, pets: Map<string, string>) => string;
};
type Row = Record<string, unknown>;

const SPECIES = ['perro', 'gato', 'otro'];
const SLOTS = ['manana', 'noche'];
const inline = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const dash = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : inline(v));
const petName = (pets: Map<string, string>, id: unknown) => pets.get(String(id)) ?? String(id);

const SPECS: Spec[] = [
  {
    kind: 'pet', file: 'pets.md', table: 'mascotas_pets', order: 'sort, name, id',
    cols: [
      { key: 'id', check: name }, { key: 'name', check: name }, { key: 'species', check: oneOf(...SPECIES) },
      { key: 'breed', check: text }, { key: 'emoji', check: text }, { key: 'birthday', check: orNull(isBirthday) },
      { key: 'sex', check: orNull(oneOf('macho', 'hembra')) }, { key: 'neutered', check: orNull(whole(0, 1)) },
      { key: 'chip', check: text }, { key: 'allergies', check: text }, { key: 'vet', check: text },
      { key: 'weight_kg', check: orNull(real) }, { key: 'notes', check: text },
      { key: 'walks_per_day', check: whole(0, 1, 2) }, { key: 'walker_id', check: () => true, user: true },
      { key: 'sort', check: (v) => Number.isInteger(v) },
      { key: 'created_at', check: iso }, { key: 'archived_at', check: orNull(iso) },
    ],
    render: (r) =>
      `## ${inline(r.name)}\n\n- Especie: ${r.species}\n- Raza: ${dash(r.breed)}\n- Nacimiento: ${dash(r.birthday)}\n` +
      `- Sexo: ${dash(r.sex)}\n- Peso (kg): ${dash(r.weight_kg)}\n- Veterinario: ${dash(r.vet)}\n` +
      `- Alergias: ${dash(r.allergies)}\n- Paseos por día: ${r.walks_per_day}\n- Paseador: ${dash(r.walker_id)}\n` +
      `- Archivada: ${dash(r.archived_at)}\n- Notas: ${dash(r.notes)}`,
  },
  {
    kind: 'walk', file: 'walks.md', table: 'mascotas_walks', order: 'day, slot, pet_id',
    cols: [
      { key: 'pet_id', check: name }, { key: 'day', check: day }, { key: 'slot', check: oneOf(...SLOTS) },
      { key: 'done_by', check: () => true, user: true }, { key: 'done_at', check: iso },
    ],
    render: (r, pets) => `- ${petName(pets, r.pet_id)} · ${r.day} · ${r.slot} · ${dash(r.done_by)} · ${r.done_at}`,
  },
  {
    kind: 'meal', file: 'meals.md', table: 'mascotas_meals', order: 'day, slot, species',
    cols: [
      { key: 'day', check: day }, { key: 'slot', check: oneOf(...SLOTS) }, { key: 'species', check: oneOf(...SPECIES) },
      { key: 'done_by', check: () => true, user: true }, { key: 'done_at', check: iso },
    ],
    render: (r) => `- ${r.day} · ${r.slot} · ${r.species} · ${dash(r.done_by)} · ${r.done_at}`,
  },
  {
    kind: 'meal-skip', file: 'meal-skips.md', table: 'mascotas_meal_skips', order: 'day, slot, pet_id',
    cols: [{ key: 'day', check: day }, { key: 'slot', check: oneOf(...SLOTS) }, { key: 'pet_id', check: name }],
    render: (r, pets) => `- ${petName(pets, r.pet_id)} no comió · ${r.day} · ${r.slot}`,
  },
  {
    kind: 'med', file: 'meds.md', table: 'mascotas_meds', order: 'pet_id, created_at, id',
    cols: [
      { key: 'id', check: name }, { key: 'pet_id', check: name }, { key: 'name', check: name }, { key: 'dose', check: text },
      { key: 'every', check: oneOf('diaria', 'semanal', 'mensual', 'unica') }, { key: 'times', check: timesList },
      { key: 'start_day', check: day }, { key: 'end_day', check: orNull(day) }, { key: 'notes', check: text },
      { key: 'created_at', check: iso }, { key: 'stopped_at', check: orNull(iso) },
    ],
    render: (r, pets) =>
      `- ${petName(pets, r.pet_id)} · ${inline(r.name)} ${inline(r.dose)} · ${r.every} · horas ${dash(r.times)} · ` +
      `${r.start_day} a ${dash(r.end_day)} · detenido ${dash(r.stopped_at)}`,
  },
  {
    kind: 'dose', file: 'doses.md', table: 'mascotas_doses', order: 'day, med_id, time',
    cols: [
      { key: 'med_id', check: name }, { key: 'day', check: day }, { key: 'time', check: clockOrEmpty },
      { key: 'given_by', check: () => true, user: true }, { key: 'given_at', check: iso },
    ],
    render: (r) => `- dosis de ${r.med_id} · ${r.day} ${dash(r.time)} · ${dash(r.given_by)} · ${r.given_at}`,
  },
  {
    kind: 'care', file: 'care.md', table: 'mascotas_care', order: 'pet_id, given_day, created_at, id',
    cols: [
      { key: 'id', check: name }, { key: 'pet_id', check: name },
      { key: 'kind', check: oneOf('vacuna', 'desparasitacion_interna', 'desparasitacion_externa') },
      { key: 'name', check: name }, { key: 'given_day', check: day }, { key: 'next_day', check: orNull(day) },
      { key: 'place', check: text }, { key: 'notes', check: text }, { key: 'created_at', check: iso },
    ],
    render: (r, pets) =>
      `- ${petName(pets, r.pet_id)} · ${r.kind} · ${inline(r.name)} · dada ${r.given_day} · próxima ${dash(r.next_day)} · ${dash(r.place)}`,
  },
  {
    kind: 'appt', file: 'appts.md', table: 'mascotas_appts', order: 'day, time, id',
    cols: [
      { key: 'id', check: name }, { key: 'pet_id', check: name }, { key: 'kind', check: oneOf('vet', 'groomer', 'otro') },
      { key: 'day', check: day }, { key: 'time', check: clockOrEmpty }, { key: 'place', check: text },
      { key: 'reason', check: text }, { key: 'status', check: oneOf('pendiente', 'hecha', 'cancelada') },
      { key: 'notes', check: text }, { key: 'created_at', check: iso },
      { key: 'cal_key', check: orNull((v) => typeof v === 'string' && /^mascotas-appt:[A-Za-z0-9_-]{1,80}$/.test(v)) },
      { key: 'cal_state', check: oneOf('none', 'ok', 'pending', 'error', 'skipped') },
    ],
    render: (r, pets) =>
      `- ${petName(pets, r.pet_id)} · ${r.kind} · ${r.day} ${dash(r.time)} · ${r.status} · ${dash(r.place)} · ${dash(r.reason)}`,
  },
  {
    kind: 'weight', file: 'weights.md', table: 'mascotas_weights', order: 'pet_id, day, created_at, id',
    cols: [
      { key: 'id', check: name }, { key: 'pet_id', check: name }, { key: 'day', check: day },
      { key: 'kg', check: (v) => real(v) && (v as number) > 0 && (v as number) <= 500 },
      { key: 'by_id', check: () => true, user: true }, { key: 'created_at', check: iso },
    ],
    render: (r, pets) => `- ${petName(pets, r.pet_id)} · ${r.day} · ${r.kg} kg · ${dash(r.by_id)}`,
  },
  {
    kind: 'supply', file: 'supplies.md', table: 'mascotas_supplies', order: 'created_at, id',
    cols: [
      { key: 'id', check: name }, { key: 'name', check: name }, { key: 'for_species', check: orNull(oneOf(...SPECIES)) },
      { key: 'for_pet_id', check: orNull(name) },
      { key: 'category', check: oneOf('comida', 'arena', 'medicamentos', 'accesorios', 'otro') },
      { key: 'mode', check: oneOf('consumible', 'periodico') }, { key: 'unit_label', check: text },
      { key: 'unit_days', check: (v) => real(v) && (v as number) > 0 },
      { key: 'units_closed', check: (v) => Number.isInteger(v) && (v as number) >= 0 },
      { key: 'opened_day', check: orNull(day) }, { key: 'last_used_day', check: orNull(day) },
      { key: 'warn_days', check: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 60 },
      { key: 'grocery_item_id', check: orNull(text) }, { key: 'notes', check: text },
      { key: 'created_by', check: () => true, user: true }, { key: 'created_at', check: iso }, { key: 'archived_at', check: orNull(iso) },
    ],
    render: (r, pets) =>
      `- ${inline(r.name)} · ${r.category} · ${r.mode} · ${r.unit_days} días por ${inline(r.unit_label)} · cerradas ${r.units_closed} · ` +
      `para ${r.for_pet_id ? petName(pets, r.for_pet_id) : dash(r.for_species)} · archivado ${dash(r.archived_at)}`,
  },
  {
    kind: 'expense', file: 'expenses.md', table: 'mascotas_expenses', order: 'day, created_at, id',
    cols: [
      { key: 'id', check: name }, { key: 'day', check: day },
      { key: 'amount_crc', check: (v) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 100000000 },
      { key: 'category', check: oneOf('vet', 'groomer', 'comida', 'arena', 'medicamentos', 'accesorios', 'otro') },
      { key: 'pet_id', check: orNull(name) }, { key: 'note', check: text },
      { key: 'source', check: oneOf('manual', 'cita', 'compra') }, { key: 'source_id', check: orNull(text) },
      { key: 'by_id', check: () => true, user: true }, { key: 'created_at', check: iso },
    ],
    render: (r, pets) =>
      `- ${r.day} · ₡${r.amount_crc} · ${r.category} · ${r.pet_id ? petName(pets, r.pet_id) : 'De la casa'} · ${dash(r.note)} · ${r.source}`,
  },
];
const FILES = SPECS.map((s) => s.file).sort();
const TITLES: Record<string, string> = {
  pet: 'Mascotas', walk: 'Paseos', meal: 'Comidas', 'meal-skip': 'Comidas que no se comieron', med: 'Medicamentos',
  dose: 'Dosis dadas', care: 'Vacunas y desparasitación', appt: 'Citas',
  weight: 'Pesos', supply: 'Inventario', expense: 'Gastos',
};

export function exportMascotas(db: DB): ExportFile[] {
  const users = new Map(
    db
      // guests: export/restore/migration: household-readable durable content keeps real names
      .query<{ id: string; name: string }, []>('SELECT id, name FROM users')
      .all()
      .map((u) => [u.id, u.name]),
  );
  const petNames = new Map(
    db.query<{ id: string; name: string }, []>('SELECT id, name FROM mascotas_pets').all().map((p) => [p.id, p.name]),
  );
  return SPECS.map((spec) => {
    const rows = db
      .query<Row, []>(`SELECT ${spec.cols.map((c) => `"${c.key}"`).join(', ')} FROM ${spec.table} ORDER BY ${spec.order}`)
      .all()
      .map((row) => {
        const out: Row = { ...row };
        for (const col of spec.cols) if (col.user) out[col.key] = out[col.key] === null ? null : (users.get(out[col.key] as string) ?? null);
        return out;
      });
    const body = rows.length === 0
      ? '_Nada por aquí._'
      : rows.map((row) => `${spec.render(row, petNames)}\n<!-- mascotas-${spec.kind}:${encodeMarker(row)} -->`).join('\n\n');
    return { path: `mascotas/${spec.file}`, content: `# ${TITLES[spec.kind]}\n\n${body}\n` };
  });
}

export function restoreMascotas(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const entries = folderEntries(files, 'mascotas');
  if (entries.length === 0) return;
  completeFolder('mascotas', entries, FILES);

  // Read and check every row before the first write.
  const parsed = SPECS.map((spec) => {
    const rows = markerRowsByLine(
      fileText(files, `mascotas/${spec.file}`)!, `mascotas-${spec.kind}`,
      (index) => `mascotas ${spec.kind} marker ${index} is malformed`,
    );
    const bad = (index: number) => new Error(`mascotas ${spec.kind} marker ${index} is malformed`);
    return {
      spec,
      rows: rows.map((row, index) => {
        if (!exactKeys(row, spec.cols.map((c) => c.key))) throw bad(index);
        const values = spec.cols.map((col) => {
          if (col.user) return remapUser(people, row[col.key], `mascotas ${spec.kind} marker ${index} is malformed`);
          if (!col.check(row[col.key])) throw bad(index);
          return row[col.key];
        });
        return { index, values };
      }),
    };
  });

  db.transaction(() => {
    for (const { spec, rows } of parsed) {
      const insert = db.query(
        `INSERT INTO ${spec.table} (${spec.cols.map((c) => `"${c.key}"`).join(', ')}) VALUES (${spec.cols.map(() => '?').join(', ')})`,
      );
      for (const { index, values } of rows) {
        try {
          insert.run(...(values as (string | number | null)[]));
        } catch {
          throw new Error(`mascotas ${spec.kind} marker ${index} is malformed`);
        }
      }
    }
  }).immediate();
}
