import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, createUser, setGrants } from '../server/auth.ts';
import { providedHabits } from '../server/daily-habits.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { dayOf, shiftDay, tz } from '../server/modules/calendar/time.ts';
import { mascotas } from '../server/modules/mascotas/index.ts';
import { seedUsers, userId } from '../server/seed.ts';

type App = ReturnType<typeof createApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;

const M = '/api/m/mascotas';
let tmp: string;
const TODAY = () => dayOf(Date.now(), tz());

beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-mascotas-api-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('mascotas')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function sessionFor(app: App, id: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), id, at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'mascotas-test');
  return `${COOKIE}=${raw}`;
}

function call(app: App, cookie: string, path: string, method = 'GET', body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { host: 'burrow.local', cookie, origin: 'http://burrow.local' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.fetch(new Request(`http://burrow.local${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
}

async function ok(app: App, cookie: string, path: string, method = 'GET', body?: unknown): Promise<J> {
  const res = await call(app, cookie, path, method, body);
  expect(res.status, `${method} ${path}`).toBe(200);
  return res.json();
}

function setup() {
  const app = freshApp();
  const cookie = sessionFor(app, userId('Alex'));
  return { app, cookie };
}

const pet = (app: App, cookie: string, body: Record<string, unknown>): Promise<J> =>
  ok(app, cookie, `${M}/pets`, 'POST', body);

describe('mascotas api', () => {
  test('creates, reads, edits and archives a pet', async () => {
    const { app, cookie } = setup();
    const p = await pet(app, cookie, { name: 'Firulais', species: 'perro', emoji: '🐶', birthday: '2020-05', sex: 'macho', neutered: true, weight_kg: 12.5, walks_per_day: 2, walker_id: userId('Nora') });
    expect(p).toMatchObject({ name: 'Firulais', species: 'perro', birthday: '2020-05', neutered: true, walks_per_day: 2, walker_name: 'Nora', alert: null });
    const state = await ok(app, cookie, `${M}/state`);
    expect(state.day).toBe(TODAY());
    expect(state.pets.map((x: J) => x.id)).toEqual([p.id]);
    expect(state.people.length).toBeGreaterThan(0);
    const edited = await ok(app, cookie, `${M}/pets/${p.id}`, 'PATCH', { breed: 'Criollo', weight_kg: null });
    expect(edited).toMatchObject({ breed: 'Criollo', weight_kg: null, name: 'Firulais' });
    const ficha = await ok(app, cookie, `${M}/pets/${p.id}`);
    expect(ficha.pet.id).toBe(p.id);
    expect(ficha.meals).toHaveLength(28);
    expect(await ok(app, cookie, `${M}/pets/${p.id}/archive`, 'POST', {})).toEqual({ ok: true });
    expect((await call(app, cookie, `${M}/pets/${p.id}`)).status).toBe(404);
    expect((await ok(app, cookie, `${M}/state`)).pets).toEqual([]);
  });

  test('validation returns 400s', async () => {
    const { app, cookie } = setup();
    const bad = async (path: string, method: string, body: unknown) =>
      expect((await call(app, cookie, path, method, body)).status, `${method} ${path} ${JSON.stringify(body)}`).toBe(400);
    await bad(`${M}/pets`, 'POST', {});
    await bad(`${M}/pets`, 'POST', { name: '', species: 'perro' });
    await bad(`${M}/pets`, 'POST', { name: 'Linea\nDos', species: 'perro' });
    await bad(`${M}/pets`, 'POST', { name: 'X'.repeat(81), species: 'perro' });
    await bad(`${M}/pets`, 'POST', { name: 'Firulais', species: 'dragon' });
    await bad(`${M}/pets`, 'POST', { name: 'Firulais', species: 'perro', walks_per_day: 3 });
    await bad(`${M}/pets`, 'POST', { name: 'Firulais', species: 'perro', walker_id: 'nobody' });
    await bad(`${M}/pets`, 'POST', { name: 'Firulais', species: 'perro', birthday: '2020-13' });
    await bad(`${M}/pets`, 'POST', [1]);
    const p = await pet(app, cookie, { name: 'Michi', species: 'gato', walks_per_day: 1 });
    await bad(`${M}/walks`, 'POST', { pet_id: p.id, slot: 'noche' });
    await bad(`${M}/walks`, 'POST', { pet_id: p.id, slot: 'manana', day: '2026-02-30' });
    expect((await call(app, cookie, `${M}/walks`, 'POST', { pet_id: 'nope', slot: 'manana' })).status).toBe(404);
    await bad(`${M}/meds`, 'POST', { pet_id: p.id, name: 'Gotas', every: 'diaria', times: ['25:00'] });
    await bad(`${M}/meds`, 'POST', { pet_id: p.id, name: 'Gotas', every: 'cada rato' });
    await bad(`${M}/meds`, 'POST', { pet_id: p.id, name: 'Gotas', every: 'diaria', start_day: '2026-05-05', end_day: '2026-05-01' });
    await bad(`${M}/care`, 'POST', { pet_id: p.id, kind: 'vacuna', name: 'Triple', given_day: 'ayer' });
    await bad(`${M}/appts`, 'POST', { pet_id: p.id, kind: 'vet', day: TODAY(), time: '9am' });
    await bad(`${M}/meals`, 'POST', { species: 'perro', slot: 'manana' });
    await bad(`${M}/meals`, 'POST', { species: 'gato', slot: 'manana', skipped: ['nope'] });
    expect((await call(app, cookie, `${M}/meds/nope/stop`, 'POST', {})).status).toBe(404);
  });

  test('walks: mark, idempotent, undo', async () => {
    const { app, cookie } = setup();
    const p = await pet(app, cookie, { name: 'Firulais', species: 'perro', walks_per_day: 2 });
    const first = await ok(app, cookie, `${M}/walks`, 'POST', { pet_id: p.id, slot: 'manana' });
    expect(first.done.by_name).toBe('Alex');
    const other = sessionFor(app, userId('Sam'));
    const again = await ok(app, other, `${M}/walks`, 'POST', { pet_id: p.id, slot: 'manana' });
    expect(again.done).toEqual(first.done);
    let state = await ok(app, cookie, `${M}/state`);
    expect(state.walks.map((w: J) => [w.slot, !!w.done])).toEqual([['manana', true], ['noche', false]]);
    const undone = await ok(app, cookie, `${M}/walks/undo`, 'POST', { pet_id: p.id, slot: 'manana' });
    expect(undone.done).toBeNull();
    state = await ok(app, cookie, `${M}/state`);
    expect(state.walks.every((w: J) => w.done === null)).toBe(true);
    const audits = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'mascotas.walk.%'").get()!.n;
    expect(audits).toBe(3);
  });

  test('meals: blocks, labels, skips replace, alert after two skips, undo', async () => {
    const { app, cookie } = setup();
    const a = await pet(app, cookie, { name: 'Firulais', species: 'gato' });
    const state0 = await ok(app, cookie, `${M}/state`);
    expect(state0.meals.map((m: J) => [m.species, m.slot, m.label])).toEqual([['gato', 'manana', 'Firulais'], ['gato', 'noche', 'Firulais']]);
    const b = await pet(app, cookie, { name: 'Michi', species: 'gato' });
    const dog = await pet(app, cookie, { name: 'Firulais', species: 'perro' });
    const state1 = await ok(app, cookie, `${M}/state`);
    expect(state1.meals.map((m: J) => m.label)).toEqual(['Firulais', 'Firulais', 'Gatos (2)', 'Gatos (2)']);
    expect(dog.id).toBeTruthy();

    const yesterday = shiftDay(TODAY(), -1);
    const m1 = await ok(app, cookie, `${M}/meals`, 'POST', { species: 'gato', slot: 'noche', day: yesterday, skipped: [a.id] });
    expect(m1.skipped).toEqual([{ id: a.id, name: 'Firulais' }]);
    expect(m1.done.by_name).toBe('Alex');
    let st = await ok(app, cookie, `${M}/state`);
    expect(st.pets.find((x: J) => x.id === a.id).alert).toBeNull();
    await ok(app, cookie, `${M}/meals`, 'POST', { species: 'gato', slot: 'manana', skipped: [a.id, b.id] });
    st = await ok(app, cookie, `${M}/state`);
    expect(st.pets.find((x: J) => x.id === a.id).alert).toContain('Firulais');
    expect(st.pets.find((x: J) => x.id === b.id).alert).toBeNull();
    const ficha = await ok(app, cookie, `${M}/pets/${a.id}`);
    expect(ficha.pet.alert).not.toBeNull();
    expect(ficha.meals.find((m: J) => m.day === TODAY() && m.slot === 'manana')).toEqual({ day: TODAY(), slot: 'manana', done: true, skipped: true });
    expect(ficha.events.some((e: J) => e.kind === 'meal_skip')).toBe(true);

    // re-posting replaces the skip list and keeps the first marker
    const re = await ok(app, cookie, `${M}/meals`, 'POST', { species: 'gato', slot: 'manana', skipped: [b.id] });
    expect(re.skipped).toEqual([{ id: b.id, name: 'Michi' }]);
    st = await ok(app, cookie, `${M}/state`);
    expect(st.pets.find((x: J) => x.id === a.id).alert).toBeNull();
    const undone = await ok(app, cookie, `${M}/meals/undo`, 'POST', { species: 'gato', slot: 'manana' });
    expect(undone.done).toBeNull();
    expect(undone.skipped).toEqual([]);
  });

  test('meds: due today, dose, idempotent, undo, stop', async () => {
    const { app, cookie } = setup();
    const p = await pet(app, cookie, { name: 'Firulais', species: 'perro' });
    const med = await ok(app, cookie, `${M}/meds`, 'POST', { pet_id: p.id, name: 'Antibiótico', dose: '1 tableta', every: 'diaria', times: ['20:00', '08:00', '08:00'] });
    expect(med).toMatchObject({ times: ['08:00', '20:00'], active: true, last_given: null, start_day: TODAY() });
    let st = await ok(app, cookie, `${M}/state`);
    expect(st.doses.map((d: J) => [d.time, !!d.done, d.pet_name])).toEqual([['08:00', false, 'Firulais'], ['20:00', false, 'Firulais']]);
    expect(st.pets[0].status_line).toContain('2 medicamentos pendientes');
    const given = await ok(app, cookie, `${M}/doses`, 'POST', { med_id: med.id, time: '08:00' });
    expect(given.done.by_name).toBe('Alex');
    const again = await ok(app, sessionFor(app, userId('Sam')), `${M}/doses`, 'POST', { med_id: med.id, time: '08:00' });
    expect(again.done).toEqual(given.done);
    expect((await call(app, cookie, `${M}/doses`, 'POST', { med_id: med.id, time: '09:00' })).status).toBe(400);
    st = await ok(app, cookie, `${M}/state`);
    expect(st.doses.filter((d: J) => d.done)).toHaveLength(1);
    expect((await ok(app, cookie, `${M}/pets/${p.id}`)).meds[0].last_given).not.toBeNull();
    const undone = await ok(app, cookie, `${M}/doses/undo`, 'POST', { med_id: med.id, time: '08:00' });
    expect(undone.done).toBeNull();
    const edited = await ok(app, cookie, `${M}/meds/${med.id}`, 'PATCH', { dose: '2 tabletas', times: [] });
    expect(edited).toMatchObject({ dose: '2 tabletas', times: [] });
    const stopped = await ok(app, cookie, `${M}/meds/${med.id}/stop`, 'POST', {});
    expect(stopped.active).toBe(false);
    st = await ok(app, cookie, `${M}/state`);
    expect(st.doses).toEqual([]);
    // a one-off med that starts tomorrow is not due today
    const later = await ok(app, cookie, `${M}/meds`, 'POST', { pet_id: p.id, name: 'Vitaminas', every: 'unica', start_day: shiftDay(TODAY(), 1) });
    expect((await ok(app, cookie, `${M}/state`)).doses).toEqual([]);
    expect((await ok(app, cookie, `${M}/state?day=${shiftDay(TODAY(), 1)}`)).doses.map((d: J) => d.med_id)).toEqual([later.id]);
  });

  test('care states and next-care ordering', async () => {
    const { app, cookie } = setup();
    const p = await pet(app, cookie, { name: 'Michi', species: 'gato' });
    const t = TODAY();
    const old = await ok(app, cookie, `${M}/care`, 'POST', { pet_id: p.id, kind: 'vacuna', name: 'Triple', given_day: shiftDay(t, -400), next_day: shiftDay(t, -35) });
    expect(old.state).toBe('overdue');
    const soon = await ok(app, cookie, `${M}/care`, 'POST', { pet_id: p.id, kind: 'desparasitacion_interna', name: 'Pastilla', given_day: t, next_day: shiftDay(t, 10) });
    expect(soon.state).toBe('soon');
    const far = await ok(app, cookie, `${M}/care`, 'POST', { pet_id: p.id, kind: 'desparasitacion_externa', name: 'Pipeta', given_day: t, next_day: shiftDay(t, 90) });
    expect(far.state).toBe('ok');
    await ok(app, cookie, `${M}/care`, 'POST', { pet_id: p.id, kind: 'vacuna', name: 'Sin aviso', given_day: t });
    let st = await ok(app, cookie, `${M}/state`);
    expect(st.care.map((c: J) => [c.name, c.state])).toEqual([['Triple', 'overdue'], ['Pastilla', 'soon'], ['Pipeta', 'ok']]);
    // a newer dose of the same vaccine supersedes the old reminder
    const renewed = await ok(app, cookie, `${M}/care`, 'POST', { pet_id: p.id, kind: 'vacuna', name: 'Triple', given_day: t, next_day: shiftDay(t, 365) });
    expect(renewed.state).toBe('ok');
    st = await ok(app, cookie, `${M}/state`);
    expect(st.care.map((c: J) => c.name)).toEqual(['Pastilla', 'Pipeta', 'Triple']);
    const ficha = await ok(app, cookie, `${M}/pets/${p.id}`);
    expect(ficha.care.find((c: J) => c.id === old.id).state).toBeNull();
    const patched = await ok(app, cookie, `${M}/care/${far.id}`, 'PATCH', { next_day: null });
    expect(patched.state).toBeNull();
    expect(await ok(app, cookie, `${M}/care/${far.id}/delete`, 'POST', {})).toEqual({ ok: true });
    expect((await ok(app, cookie, `${M}/pets/${p.id}`)).care.some((c: J) => c.id === far.id)).toBe(false);
  });

  test('appointments: upcoming order, status, widget', async () => {
    const { app, cookie } = setup();
    const p = await pet(app, cookie, { name: 'Firulais', species: 'perro' });
    const t = TODAY();
    const late = await ok(app, cookie, `${M}/appts`, 'POST', { pet_id: p.id, kind: 'groomer', day: shiftDay(t, 9), time: '10:00' });
    const early = await ok(app, cookie, `${M}/appts`, 'POST', { pet_id: p.id, kind: 'vet', day: shiftDay(t, 2), time: '15:30', reason: 'Control', place: 'Clínica' });
    await ok(app, cookie, `${M}/appts`, 'POST', { pet_id: p.id, kind: 'vet', day: shiftDay(t, -3) });
    expect(early).toMatchObject({ pet_name: 'Firulais', status: 'pendiente', in_google: false });
    let st = await ok(app, cookie, `${M}/state`);
    expect(st.appts.map((a: J) => a.id)).toEqual([early.id, late.id]);
    const done = await ok(app, cookie, `${M}/appts/${early.id}`, 'PATCH', { status: 'hecha' });
    expect(done.status).toBe('hecha');
    st = await ok(app, cookie, `${M}/state`);
    expect(st.appts.map((a: J) => a.id)).toEqual([late.id]);
    expect((await ok(app, cookie, `${M}/pets/${p.id}`)).appts).toHaveLength(3);
    const w = mascotas.widget({ db: app.db, userId: userId('Alex'), today: new Date() }) as J;
    expect(w.next_appt).toEqual({ pet_name: 'Firulais', kind: 'groomer', day: shiftDay(t, 9), time: '10:00' });
    expect(w.pending_count).toBe(2);
    expect(w.pending.length).toBeLessThanOrEqual(3);
  });

  test('guests cannot reach pets', async () => {
    const { app } = setup();
    const guest = createUser(app.db, { name: 'Zz Guest', username: 'zz.guest', role: 'guest', auth_kind: 'password', glyph: '🌻', blurb: '', sort: 50 });
    setGrants(app.db, guest.id, ['grocery']);
    const cookie = sessionFor(app, guest.id);
    for (const [path, method, body] of [[`${M}/state`, 'GET'], [`${M}/pets`, 'POST', { name: 'X', species: 'perro' }]] as const) {
      const res = await call(app, cookie, path, method, body);
      expect([403, 404]).toContain(res.status);
    }
    expect(() => setGrants(app.db, guest.id, ['mascotas'])).toThrow();
  });

  test('dailyHabits: ids, done by anyone, streak, and it never writes', async () => {
    const { app, cookie } = setup();
    const nora = userId('Nora');
    const p = await pet(app, cookie, { name: 'Firulais', species: 'perro', emoji: '🐶', walks_per_day: 2, walker_id: nora });
    await pet(app, cookie, { name: 'Michi', species: 'gato', walks_per_day: 1, walker_id: userId('Leo') });
    const t = TODAY();
    const ask = (user: string, day = t) => providedHabits({ db: app.db, userId: user, day, at: Date.now() });
    const habits = ask(nora);
    expect(habits.map((h) => h.id)).toEqual([`provided:mascotas:walk:${p.id}:manana`, `provided:mascotas:walk:${p.id}:noche`]);
    expect(habits[0]).toMatchObject({ name: 'Pasear a Firulais · mañana', picture: '🐶', done: false, streak: 0, href: '/mascotas' });
    expect(habits[1]!.name).toBe('Pasear a Firulais · noche');
    expect(ask(userId('Maya'))).toEqual([]);

    for (const back of [1, 2, 3]) {
      app.db.query("INSERT INTO mascotas_walks (pet_id, day, slot, done_by, done_at) VALUES (?, ?, 'manana', NULL, ?)")
        .run(p.id, shiftDay(t, -back), new Date().toISOString());
    }
    // done by someone else counts
    await ok(app, sessionFor(app, userId('Sam')), `${M}/walks`, 'POST', { pet_id: p.id, slot: 'manana' });
    const snap = () => JSON.stringify([
      app.db.query('SELECT * FROM mascotas_walks ORDER BY day, slot').all(),
      app.db.query('SELECT COUNT(*) AS n FROM audit_log').get(),
    ]);
    const before = snap();
    const after = ask(nora);
    expect(after[0]).toMatchObject({ done: true, streak: 3 });
    expect(after[1]).toMatchObject({ done: false, streak: 0 });
    expect(ask(nora, shiftDay(t, -1))[0]).toMatchObject({ done: true, streak: 2 });
    expect(snap()).toBe(before);
  });
});
