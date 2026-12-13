import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { inNets } from '../../lib/nets.ts';
import type { PanelApiCtx } from '../../module.ts';
import type { Slot, Species } from './due.ts';
import { objectValue } from './validate.ts';
import {
  Who, activePets, dosesDue, mealsFor, today, walksFor,
} from './view.ts';
import {
  checkDose, doseInput, eraseDose, eraseMeal, eraseWalk, mealInput, skippedInput, walkInput, writeDose, writeMeal, writeWalk,
} from './writes.ts';

/**
 * The kitchen wall's Mascotas card: the block it reads (`GET /api/panel`) and
 * the login-free writes under `/api/panel/m/mascotas`, answered only inside
 * `BURROW_WALL_NETS`. The block is one house day (today), read with the same
 * helpers the portal uses, so the wall and the phone agree.
 */

export type MascotasPanelRow = {
  key: string;
  kind: 'walk' | 'meal' | 'dose';
  icon: string;
  title: string;
  action: string;
  pet_id?: string;
  species?: Species;
  slot?: Slot;
  med_id?: string;
  time?: string;
  skip_pets?: { id: string; name: string; emoji: string }[];
  done: { by_name: string | null; at: string } | null;
  skipped_names: string[];
};
export type MascotasPanelBlock = {
  day: string;
  people: { id: string; name: string; emoji: string | null }[];
  rows: MascotasPanelRow[];
};

const WALL: Actor = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] };

const WALK_WORD: Record<Slot, string> = { manana: 'de la mañana', noche: 'de la noche' };
const MEAL_WORD: Record<Slot, string> = { manana: 'desayuno', noche: 'cena' };
const PLURAL: Record<Species, string> = { perro: 'Perros', gato: 'Gatos', otro: 'Otros' };

/** "20:00" as "8:00 p. m."; '' (any time of day) stays empty. */
export function clockWord(time: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) return time;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

type Ranked = { rank: number; time: string; row: MascotasPanelRow };
const slotRank = (slot: Slot) => (slot === 'manana' ? 0 : 2);

/** The wall's people: enabled, non-guest, as the bare wall (no viewer) names them. */
function wallPeople(db: DB, who: Who) {
  return db
    // guests: filtered by helper: role and disabled checks here, the name through Who
    .query<{ id: string; glyph: string | null }, []>(
      "SELECT id, glyph FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, name, id",
    )
    .all()
    .map((u) => ({ id: u.id, name: who.name(u.id) ?? '', emoji: u.glyph || null }));
}

export function buildPanelBlock(db: DB): MascotasPanelBlock {
  const who = new Who(db, null);
  const day = today();
  const pets = activePets(db);
  const emojiOf = new Map(pets.map((p) => [p.id, p.emoji || '🐾']));
  const ranked: Ranked[] = [];

  for (const w of walksFor(db, who, pets, day)) {
    ranked.push({
      rank: slotRank(w.slot), time: '',
      row: {
        key: `walk:${w.pet_id}:${w.slot}`, kind: 'walk', icon: emojiOf.get(w.pet_id) ?? '🐾',
        title: `${w.pet_name} · paseo ${WALK_WORD[w.slot]}`, action: 'Ya lo saqué',
        pet_id: w.pet_id, slot: w.slot,
        done: w.done ? { by_name: w.done.by_name, at: w.done.at } : null, skipped_names: [],
      },
    });
  }
  for (const m of mealsFor(db, who, pets, day)) {
    const many = m.pets.length > 1;
    ranked.push({
      rank: slotRank(m.slot), time: '',
      row: {
        key: `meal:${m.species}:${m.slot}`, kind: 'meal', icon: m.pets[0]?.emoji || '🐾',
        title: `${many ? PLURAL[m.species] : m.pets[0]!.name} · ${MEAL_WORD[m.slot]}`,
        action: many ? 'Ya comieron' : 'Ya comió',
        species: m.species, slot: m.slot,
        ...(many ? { skip_pets: m.pets.map((p) => ({ id: p.id, name: p.name, emoji: p.emoji || '🐾' })) } : {}),
        done: m.done ? { by_name: m.done.by_name, at: m.done.at } : null,
        skipped_names: m.skipped.map((p) => p.name),
      },
    });
  }
  for (const d of dosesDue(db, who, day, pets)) {
    ranked.push({
      rank: 1, time: d.time,
      row: {
        key: `dose:${d.med_id}:${d.time}`, kind: 'dose', icon: '💊',
        title: [d.pet_name, d.dose ? `${d.name} ${d.dose}` : d.name, d.time ? clockWord(d.time) : ''].filter(Boolean).join(' · '),
        action: 'Dado', med_id: d.med_id, time: d.time,
        done: d.done ? { by_name: d.done.by_name, at: d.done.at } : null, skipped_names: [],
      },
    });
  }
  // Pending first, then done; inside each, mañana, then doses by time, then noche (stable otherwise).
  const order = (a: Ranked, b: Ranked) => a.rank - b.rank || a.time.localeCompare(b.time);
  const pending = ranked.filter((r) => !r.row.done).sort(order);
  const done = ranked.filter((r) => r.row.done).sort(order);
  return { day, people: wallPeople(db, who), rows: [...pending, ...done].map((r) => r.row) };
}

export function mascotasPanel(ctx: { db: DB }): MascotasPanelBlock {
  return buildPanelBlock(ctx.db);
}

/** Wall writes answer only inside the wall's networks; everyone else gets a plain 404. */
function fromTheWall(ip: string): void {
  if (!inNets(ip, process.env.BURROW_WALL_NETS)) throw notFound();
}

/** `by`: an enabled, non-guest person's id, or null/absent for "Cocina". */
function byInput(db: DB, value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value === '') throw badRequest('by no es una persona de la casa');
  const row = db
    // guests: returns no other person's name: role and disabled check only
    .query<{ role: string; disabled_at: string | null }, [string]>('SELECT role, disabled_at FROM users WHERE id = ?')
    .get(value);
  if (!row || row.role === 'guest' || row.disabled_at) throw badRequest('by no es una persona de la casa');
  return value;
}

const answer = (db: DB) => json({ block: buildPanelBlock(db) });
const bodyOf = async (ctx: PanelApiCtx) => objectValue(await ctx.body<unknown>());

/** The wall's Mascotas routes; null passes the request on. */
export async function mascotasPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const { db, subPath, method } = ctx;
  const routes = ['/walk', '/walk/undo', '/meal', '/meal/undo', '/dose', '/dose/undo'];
  if (method === 'GET' && subPath === '/state') return answer(db);
  if (method !== 'POST' || !routes.includes(subPath)) return null;
  fromTheWall(ctx.ip);
  if (ctx.req.headers.has('cf-connecting-ip')) throw notFound();

  if (subPath === '/walk') {
    const b = await bodyOf(ctx);
    const by = byInput(db, b.by);
    const { pet, slot, day } = walkInput(db, { ...b, day: undefined });
    db.transaction(() => {
      writeWalk(db, pet.id, day, slot, by);
      audit(db, WALL, 'mascotas.walk.mark', pet.id, { day, slot, by, via: 'wall' });
    }).immediate();
    return answer(db);
  }
  if (subPath === '/walk/undo') {
    const b = await bodyOf(ctx);
    const { pet, slot, day } = walkInput(db, { ...b, day: undefined });
    db.transaction(() => {
      eraseWalk(db, pet.id, day, slot);
      audit(db, WALL, 'mascotas.walk.undo', pet.id, { day, slot, by: null, via: 'wall' });
    }).immediate();
    return answer(db);
  }
  if (subPath === '/meal') {
    const b = await bodyOf(ctx);
    const by = byInput(db, b.by);
    const { species, slot, pets, day } = mealInput(db, { ...b, day: undefined });
    const skipped = skippedInput(b.skipped, pets);
    db.transaction(() => {
      writeMeal(db, species, day, slot, by, skipped);
      audit(db, WALL, 'mascotas.meal.mark', species, { day, slot, skipped, by, via: 'wall' });
    }).immediate();
    return answer(db);
  }
  if (subPath === '/meal/undo') {
    const b = await bodyOf(ctx);
    const { species, slot, day } = mealInput(db, { ...b, day: undefined });
    db.transaction(() => {
      eraseMeal(db, species, day, slot);
      audit(db, WALL, 'mascotas.meal.undo', species, { day, slot, by: null, via: 'wall' });
    }).immediate();
    return answer(db);
  }
  if (subPath === '/dose') {
    const b = await bodyOf(ctx);
    const by = byInput(db, b.by);
    const { med, time, day } = doseInput(db, { ...b, day: undefined });
    checkDose(med, day, time);
    db.transaction(() => {
      writeDose(db, med.id, day, time, by);
      audit(db, WALL, 'mascotas.dose.give', med.id, { day, time, by, via: 'wall' });
    }).immediate();
    return answer(db);
  }
  const b = await bodyOf(ctx);
  const { med, time, day } = doseInput(db, { ...b, day: undefined });
  db.transaction(() => {
    eraseDose(db, med.id, day, time);
    audit(db, WALL, 'mascotas.dose.undo', med.id, { day, time, by: null, via: 'wall' });
  }).immediate();
  return answer(db);
}
