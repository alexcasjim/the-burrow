import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { createUser } from '../server/auth.ts';
import { rid } from '../server/lib/ids.ts';
import { dayOf, tz } from '../server/modules/calendar/time.ts';
import { seedUsers, userId } from '../server/seed.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
type App = ReturnType<typeof createApp>;

const WALL_IP = '192.0.2.42';
const OTHER_IP = '198.51.100.50';
const P = '/api/panel/m/mascotas';
const TODAY = () => dayOf(Date.now(), tz());
let tmp: string;
const savedNets = process.env.BURROW_WALL_NETS;

beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-mascotas-wall-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });
afterEach(() => { if (savedNets === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = savedNets; });

function house() {
  process.env.BURROW_WALL_NETS = '192.0.2.0/24';
  const app = createApp(join(tmp, `${rid('mw')}.sqlite`));
  seedUsers(app.db);
  const add = (name: string, species: string, extra: Record<string, unknown> = {}) => {
    const id = rid('pet');
    app.db.query(
      `INSERT INTO mascotas_pets (id, name, species, emoji, walks_per_day, sort, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)`,
    ).run(id, name, species, species === 'perro' ? '🐶' : '🐱', (extra.walks as number) ?? 0, new Date().toISOString());
    return id;
  };
  return { app, add };
}

const post = (app: App, path: string, body: unknown, ip = WALL_IP, headers: Record<string, string> = {}) =>
  app.fetch(new Request(`http://burrow.local${P}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', host: 'burrow.local', ...headers }, body: JSON.stringify(body),
  }), ip);
const state = async (app: App): Promise<J> =>
  (await app.fetch(new Request(`http://burrow.local${P}/state`, { headers: { host: 'burrow.local' } }), WALL_IP)).json();
const audits = (app: App) =>
  app.db.query<{ actor: string; action: string; meta: string }, []>("SELECT actor, action, meta FROM audit_log WHERE action LIKE 'mascotas.%' ORDER BY id").all();

describe('mascotas wall block', () => {
  test('rows are ordered pending first (mañana, doses by time, noche), then done', async () => {
    const { app, add } = house();
    const firulais = add('Firulais', 'perro', { walks: 2 });
    const g1 = add('Garfield', 'gato');
    add('Pelusa', 'gato');
    const med = rid('med');
    app.db.query('INSERT INTO mascotas_meds (id, pet_id, name, dose, every, times, start_day, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(med, g1, 'Gabapentina', '50 mg', 'diaria', '08:00,20:00', '2020-01-01', '', new Date().toISOString());
    const panel = (await (await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }), WALL_IP)).json()) as J;
    const block = panel.blocks.mascotas;
    expect(block.day).toBe(TODAY());
    expect(block.people.length).toBeGreaterThan(0);
    expect(block.people[0]).toEqual({ id: expect.any(String), name: expect.any(String), emoji: expect.anything() });
    expect(block.rows.map((r: J) => r.key)).toEqual([
      `walk:${firulais}:manana`, `meal:perro:manana`, `meal:gato:manana`,
      `dose:${med}:08:00`, `dose:${med}:20:00`,
      `walk:${firulais}:noche`, `meal:perro:noche`, `meal:gato:noche`,
    ]);
    const dose = block.rows.find((r: J) => r.key === `dose:${med}:20:00`);
    expect(dose.title).toBe('Garfield · Gabapentina 50 mg · 8:00 p. m.');
    expect(dose.icon).toBe('💊');
    const cats = block.rows.find((r: J) => r.key === 'meal:gato:noche');
    expect(cats.title).toBe('Gatos · cena');
    expect(cats.action).toBe('Ya comieron');
    expect(cats.skip_pets.map((p: J) => p.name)).toEqual(['Garfield', 'Pelusa']);
    const dog = block.rows.find((r: J) => r.key === 'meal:perro:noche');
    expect(dog.skip_pets).toBeUndefined();
    expect(dog.action).toBe('Ya comió');
    expect(block.rows.find((r: J) => r.key === `walk:${firulais}:noche`).title).toBe('Firulais · paseo de la noche');
    // A done row falls behind the pending ones; the read wrote nothing.
    expect(audits(app)).toEqual([]);
    await post(app, '/walk', { pet_id: firulais, slot: 'manana' });
    const after = (await state(app)).block;
    expect(after.rows.at(-1).key).toBe(`walk:${firulais}:manana`);
    expect(after.rows.at(-1).done).toEqual({ by_name: null, at: expect.any(String) });
    app.db.close();
  });
});

describe('mascotas wall writes', () => {
  test('walk, meal and dose by a person or by the kitchen, with undo and audit', async () => {
    const { app, add } = house();
    const firulais = add('Firulais', 'perro', { walks: 2 });
    const garfield = add('Garfield', 'gato');
    const pelusa = add('Pelusa', 'gato');
    const med = rid('med');
    app.db.query('INSERT INTO mascotas_meds (id, pet_id, name, dose, every, times, start_day, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(med, garfield, 'Gabapentina', '50 mg', 'diaria', '20:00', '2020-01-01', '', new Date().toISOString());
    const alex = userId('Alex');

    let res = await post(app, '/walk', { pet_id: firulais, slot: 'noche', by: alex });
    expect(res.status).toBe(200);
    let row = ((await res.json()) as J).block.rows.find((r: J) => r.key === `walk:${firulais}:noche`);
    expect(row.done.by_name).toBe('Alex');

    res = await post(app, '/meal', { species: 'gato', slot: 'noche', skipped: [pelusa] });
    expect(res.status).toBe(200);
    row = ((await res.json()) as J).block.rows.find((r: J) => r.key === 'meal:gato:noche');
    expect(row.done).toEqual({ by_name: null, at: expect.any(String) });
    expect(row.skipped_names).toEqual(['Pelusa']);

    res = await post(app, '/dose', { med_id: med, time: '20:00', by: null });
    expect(res.status).toBe(200);
    expect(app.db.query('SELECT given_by FROM mascotas_doses').get()).toEqual({ given_by: null });

    for (const [path, body] of [
      ['/walk/undo', { pet_id: firulais, slot: 'noche' }],
      ['/meal/undo', { species: 'gato', slot: 'noche' }],
      ['/dose/undo', { med_id: med, time: '20:00' }],
    ] as const) expect((await post(app, path, body)).status).toBe(200);
    const block = (await state(app)).block;
    expect(block.rows.every((r: J) => r.done === null && r.skipped_names.length === 0)).toBe(true);
    expect(app.db.query('SELECT COUNT(*) AS n FROM mascotas_meal_skips').get()).toEqual({ n: 0 });

    const log = audits(app);
    expect(log.map((a) => a.action)).toEqual([
      'mascotas.walk.mark', 'mascotas.meal.mark', 'mascotas.dose.give', 'mascotas.walk.undo', 'mascotas.meal.undo', 'mascotas.dose.undo',
    ]);
    expect(log.every((a) => a.actor === 'agent:panel')).toBe(true);
    expect(log.every((a) => JSON.parse(a.meta).via === 'wall')).toBe(true);
    expect(JSON.parse(log[0]!.meta).by).toBe(alex);
    expect(JSON.parse(log[1]!.meta).by).toBeNull();
    app.db.close();
  });

  test('refuses bad people, bad times, bad slots and strangers\' pets', async () => {
    const { app, add } = house();
    const firulais = add('Firulais', 'perro', { walks: 1 });
    const garfield = add('Garfield', 'gato');
    const guest = createUser(app.db, { name: 'Zz Guest', username: 'zz.guest', role: 'guest', auth_kind: 'password', glyph: '🌻', blurb: '', sort: 50 });
    const med = rid('med');
    app.db.query('INSERT INTO mascotas_meds (id, pet_id, name, dose, every, times, start_day, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(med, garfield, 'Gabapentina', '50 mg', 'diaria', '20:00', '2020-01-01', '', new Date().toISOString());
    expect((await post(app, '/walk', { pet_id: firulais, slot: 'noche', by: 'nobody' })).status).toBe(400);
    expect((await post(app, '/walk', { pet_id: firulais, slot: 'noche', by: guest.id })).status).toBe(400);
    expect((await post(app, '/walk', { pet_id: firulais, slot: 'tarde' })).status).toBe(400);
    expect((await post(app, '/dose', { med_id: med, time: '09:00' })).status).toBe(400);
    expect((await post(app, '/meal', { species: 'gato', slot: 'noche', skipped: [firulais] })).status).toBe(400);
    expect((await post(app, '/meal', { species: 'otro', slot: 'noche' })).status).toBe(400);
    expect(audits(app)).toEqual([]);
    expect((await state(app)).block.people.map((p: J) => p.id)).not.toContain(guest.id);
    app.db.close();
  });

  test('a body day is ignored: the house day is always today', async () => {
    const { app, add } = house();
    const firulais = add('Firulais', 'perro', { walks: 2 });
    await post(app, '/walk', { pet_id: firulais, slot: 'noche', day: '2020-01-01' });
    expect(app.db.query('SELECT day FROM mascotas_walks').get()).toEqual({ day: TODAY() });
    app.db.close();
  });

  test('writes are 404 outside the wall networks and through a proxy header', async () => {
    const { app, add } = house();
    const firulais = add('Firulais', 'perro', { walks: 2 });
    const body = { pet_id: firulais, slot: 'noche' };
    expect((await post(app, '/walk', body, OTHER_IP)).status).toBe(404);
    expect((await post(app, '/walk', body, WALL_IP, { 'cf-connecting-ip': WALL_IP })).status).toBe(404);
    expect((await post(app, '/walk', body, WALL_IP, { 'x-forwarded-for': '203.0.113.9' })).status).toBe(404);
    delete process.env.BURROW_WALL_NETS;
    expect((await post(app, '/walk', body, WALL_IP)).status).toBe(404);
    expect(app.db.query('SELECT COUNT(*) AS n FROM mascotas_walks').get()).toEqual({ n: 0 });
    app.db.close();
  });
});
