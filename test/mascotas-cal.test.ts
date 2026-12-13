/**
 * Mascotas appointments on the family Google calendar, through the calendar's
 * own module entry (write/moduleEvents.ts) and the wall's writer. Every
 * request goes to a fake Google; pet names are made up.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { shiftDay } from '../server/modules/calendar/time.ts';
import { wallIdFor } from '../server/modules/calendar/write/ids.ts';
import { addModuleEvent, changeModuleEvent, removeModuleEvent } from '../server/modules/calendar/write/moduleEvents.ts';
import { apptFields, sweepApptCal } from '../server/modules/mascotas/cal.ts';
import { userId } from '../server/seed.ts';
import { EVENTS, cleanupWall, configureWall, dayAhead, removeWallDir, wallHouse } from './fixtures/calendar-wall.ts';

afterEach(cleanupWall);
afterAll(removeWallDir);

type House = ReturnType<typeof wallHouse>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const M = '/api/m/mascotas';

/** A house with the wall's Google account set up and the wall's own switch OFF (the module's path must not need it). */
function house(opts: { configured?: boolean } = {}) {
  const h = wallHouse({ allow: false });
  if (opts.configured !== false) configureWall();
  const cookie = h.cookie('Alex');
  const api = async (path: string, method = 'GET', body?: unknown): Promise<J> => {
    const res = await h.app.fetch(new Request(`http://burrow.local${M}${path}`, {
      method,
      headers: { host: 'burrow.local', cookie, origin: 'http://burrow.local', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    expect(res.status, `${method} ${path}`).toBe(200);
    return res.json();
  };
  return { h, api };
}

const newPet = (api: ReturnType<typeof house>['api'], name = 'Firulais') => api('/pets', 'POST', { name, species: 'perro' });
const calls = (h: House, method: string) => h.google.calls.filter((c) => c.method === method && c.url.includes('/events'));
const stored = (h: House, key: string) => h.google.events.get(wallIdFor(key))!;
const row = (h: House, id: string) => h.app.db.query<{ cal_key: string | null; cal_state: string; status: string }, [string]>('SELECT cal_key, cal_state, status FROM mascotas_appts WHERE id = ?').get(id)!;

describe('create', () => {
  test('a timed appointment adds one event: b0 id from the key, the title, one hour, no place or notes; the wall switch stays off', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const day = dayAhead(3);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day, time: '10:00', reason: 'vacunas', place: 'Clínica Zz', notes: 'llevar carnet' });
    expect(appt).toMatchObject({ in_google: true, cal_state: 'ok' });
    expect(h.google.inserts()).toHaveLength(1);
    const key = `mascotas-appt:${appt.id}`;
    const event = stored(h, key);
    expect(event.id).toBe(wallIdFor(key));
    expect(event.summary).toBe('🐾 Vet — Firulais · vacunas');
    expect(event.start).toMatchObject({ dateTime: `${day}T10:00:00` });
    expect(event.end).toMatchObject({ dateTime: `${day}T11:00:00` });
    expect(JSON.stringify(event)).not.toMatch(/Zz|carnet/);
    expect(h.google.inserts()[0]!.bodyKeys).toEqual(['end', 'id', 'source', 'start', 'summary']);
    expect(row(h, appt.id)).toMatchObject({ cal_key: key, cal_state: 'ok' });
    expect(h.app.db.query('SELECT allow_adds FROM calendar_wall_setting').get()).toEqual({ allow_adds: 0 });
    expect(h.app.db.query('SELECT via, state FROM calendar_wall_events').all()).toEqual([{ via: 'modulo', state: 'saved' }]);
    const state = await api('/state');
    expect(state.appts[0]).toMatchObject({ in_google: true, cal_state: 'ok' });
  });

  test('an appointment with no time is an all-day event; a late time stops at 23:59; the title is capped at 120', async () => {
    const { h, api } = house();
    const pet = await newPet(api, 'Michi');
    const day = dayAhead(2);
    const a = await api('/appts', 'POST', { pet_id: pet.id, kind: 'groomer', day });
    expect(stored(h, `mascotas-appt:${a.id}`)).toMatchObject({ summary: '🐾 Groomer — Michi', start: { date: day }, end: { date: shiftDay(day, 1) } });
    const b = await api('/appts', 'POST', { pet_id: pet.id, kind: 'otro', day, time: '23:30', reason: 'x'.repeat(100) });
    const ev = stored(h, `mascotas-appt:${b.id}`);
    expect(ev.end).toMatchObject({ dateTime: `${day}T23:59:00` });
    expect([...String(ev.summary)].length).toBeLessThanOrEqual(120);
    expect(apptFields({ kind: 'otro', pet_name: 'Pelusa', reason: '', day, time: '23:59' })).toMatchObject({ start: '23:59', end: '23:59' });
    const c = await api('/appts', 'POST', { pet_id: pet.id, kind: 'otro', day, time: '23:59' });
    expect(c.cal_state).toBe('ok');
  });

  test('the audit rows and wall tables hold ids and outcomes, never the title', async () => {
    const { h, api } = house();
    const pet = await newPet(api, 'Garfield');
    await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(), reason: 'muela' });
    const text = JSON.stringify(['audit_log', 'calendar_wall_events', 'calendar_wall_writes'].map((t) => h.app.db.query(`SELECT * FROM ${t}`).all()));
    expect(text).toContain('calendar.module.add');
    expect(text).not.toMatch(/Garfield|muela/);
  });

  test('not configured: no Google call at all, the appointment works, cal_state is none', async () => {
    const { h, api } = house({ configured: false });
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead() });
    expect(appt).toMatchObject({ in_google: false, cal_state: 'no_configurado' });
    await api(`/appts/${appt.id}`, 'PATCH', { time: '09:00' });
    await api(`/appts/${appt.id}`, 'PATCH', { status: 'cancelada' });
    expect(h.google.calls).toEqual([]);
    expect(row(h, appt.id)).toMatchObject({ cal_key: null, cal_state: 'none' });
    expect(await sweepApptCal(h.app.db)).toBe(0);
  });
});

describe('edit, cancel, done', () => {
  test('an edit is a PATCH with If-Match and only summary, start and end; notes and place send nothing', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const day = dayAhead(3);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day, time: '10:00' });
    await api(`/appts/${appt.id}`, 'PATCH', { notes: 'otra nota', place: 'otro lugar' });
    expect(calls(h, 'PATCH')).toHaveLength(0);
    const edited = await api(`/appts/${appt.id}`, 'PATCH', { time: '15:00', reason: 'control' });
    expect(edited).toMatchObject({ in_google: true });
    expect(calls(h, 'PATCH')).toHaveLength(1);
    expect(calls(h, 'PATCH')[0]!.bodyKeys).toEqual(['end', 'start', 'summary']);
    const event = stored(h, `mascotas-appt:${appt.id}`);
    expect(event.summary).toBe('🐾 Vet — Firulais · control');
    expect(event.start).toMatchObject({ dateTime: `${day}T15:00:00` });
    expect(h.google.inserts()).toHaveLength(1);
  });

  test('cancel is a DELETE; reopening adds a new event under a new key (a removed key is never reused)', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3) });
    const key = `mascotas-appt:${appt.id}`;
    const cancelled = await api(`/appts/${appt.id}`, 'PATCH', { status: 'cancelada' });
    expect(cancelled).toMatchObject({ in_google: false });
    expect(calls(h, 'DELETE')).toHaveLength(1);
    expect(h.google.events.has(wallIdFor(key))).toBe(false);
    expect(row(h, appt.id)).toMatchObject({ cal_key: null, cal_state: 'none' });
    const reopened = await api(`/appts/${appt.id}`, 'PATCH', { status: 'pendiente' });
    expect(reopened).toMatchObject({ in_google: true });
    expect(row(h, appt.id).cal_key).toBe(`${key}-r1`);
    expect([...h.google.events.keys()]).toEqual([wallIdFor(`${key}-r1`)]);
  });

  test('done leaves the event alone', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3) });
    const before = h.google.calls.length;
    const done = await api(`/appts/${appt.id}`, 'PATCH', { status: 'hecha' });
    expect(done).toMatchObject({ in_google: true, status: 'hecha' });
    expect(h.google.calls.length).toBe(before);
    await api(`/appts/${appt.id}`, 'PATCH', { time: '08:00' });
    expect(h.google.calls.length).toBe(before);
  });

  test('moving an appointment out of the window takes its event off; the sweep adds it when its day comes in', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3) });
    const far = dayAhead(90);
    const moved = await api(`/appts/${appt.id}`, 'PATCH', { day: far });
    expect(moved).toMatchObject({ in_google: false, cal_state: 'pendiente' });
    expect(h.google.events.size).toBe(0);
    expect(row(h, appt.id)).toMatchObject({ cal_key: null, cal_state: 'skipped' });
    expect(await sweepApptCal(h.app.db)).toBe(0);
    expect(await sweepApptCal(h.app.db, Date.now() + 40 * 86_400_000)).toBe(1);
    expect(row(h, appt.id).cal_state).toBe('ok');
    expect(h.google.events.size).toBe(1);
  });
});

describe('the window, retries and failures', () => {
  test('more than 60 days out is skipped (no Google call); past days are never added', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const far = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(75) });
    const past = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(-5) });
    expect(h.google.calls).toEqual([]);
    expect(far).toMatchObject({ in_google: false, cal_state: 'pendiente' });
    expect(past.in_google).toBe(false);
    expect(row(h, far.id).cal_state).toBe('skipped');
    expect(row(h, past.id).cal_state).toBe('skipped');
    expect(await sweepApptCal(h.app.db, Date.now() + 20 * 86_400_000)).toBe(1);
    expect(h.google.inserts()).toHaveLength(1);
    expect(row(h, far.id).cal_state).toBe('ok');
    expect(row(h, past.id).cal_state).toBe('skipped');
  });

  test('Google says no: the appointment is saved, cal_state is error, and the sweep retries with the same key', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    h.google.answer = (call) => (call.method === 'POST' && call.url === EVENTS ? Response.json({}, { status: 403 }) : undefined);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3) });
    expect(appt).toMatchObject({ in_google: false, cal_state: 'error' });
    const key = `mascotas-appt:${appt.id}`;
    expect(row(h, appt.id)).toMatchObject({ cal_key: key, cal_state: 'error', status: 'pendiente' });
    h.google.answer = () => undefined;
    expect(await sweepApptCal(h.app.db)).toBe(1);
    expect(row(h, appt.id)).toMatchObject({ cal_key: key, cal_state: 'ok' });
    expect([...h.google.events.keys()]).toEqual([wallIdFor(key)]);
    // Nothing left to do: a second sweep sends nothing.
    const before = h.google.calls.length;
    expect(await sweepApptCal(h.app.db)).toBe(0);
    expect(h.google.calls.length).toBe(before);
  });

  test('a retry after a crash (key written, no answer recorded) asks for the same id and makes no second event', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3), time: '09:00' });
    // The event is on Google; the appointment forgot (lost update).
    h.app.db.query("UPDATE mascotas_appts SET cal_state = 'error' WHERE id = ?").run(appt.id);
    await sweepApptCal(h.app.db);
    expect(h.google.inserts()).toHaveLength(1);
    expect(h.google.events.size).toBe(1);
    expect(row(h, appt.id).cal_state).toBe('ok');
    // And with no wall row at all, only the key: the same id is asked for.
    h.app.db.query("UPDATE mascotas_appts SET cal_state = 'pending' WHERE id = ?").run(appt.id);
    h.google.events.clear();
    h.app.db.query('DELETE FROM calendar_wall_events').run();
    h.app.db.query('DELETE FROM calendar_wall_writes').run();
    await sweepApptCal(h.app.db);
    expect([...h.google.events.keys()]).toEqual([wallIdFor(`mascotas-appt:${appt.id}`)]);
  });

  test('the wall cap is shared: the eleventh add in an hour is an error, nothing is sent, the appointment stands', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const made: J[] = [];
    for (let i = 0; i < 11; i += 1) made.push(await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(2 + i) }));
    expect(made.slice(0, 10).every((a) => a.in_google)).toBe(true);
    expect(made[10]).toMatchObject({ in_google: false, cal_state: 'error' });
    expect(h.google.inserts()).toHaveLength(10);
  });
});

describe('ownership: a module touches only what a module added', () => {
  const actor = (h: House) => ({ kind: 'user' as const, user: h.app.db.query<{ id: string }, [string]>('SELECT * FROM users WHERE id = ?').get(userId('Alex'))! } as never);

  test('keys outside the module prefix are refused before anything is sent', async () => {
    const { h } = house();
    const fields = { title: 'x', day: dayAhead(), allDay: true, start: null, end: null, days: 1 };
    for (const key of ['other-thing:abc', 'mascotas-appt:', 'mascotas-appt:a b', 'sheet-key-00000001', 'mascotas-appt:../x']) {
      await expect(addModuleEvent(h.app.db, { key, adder: userId('Alex'), actor: actor(h), fields })).rejects.toThrow();
      await expect(changeModuleEvent(h.app.db, key, fields, actor(h))).rejects.toThrow();
      await expect(removeModuleEvent(h.app.db, key, actor(h))).rejects.toThrow();
    }
    expect(h.google.calls).toEqual([]);
  });

  test('a module key whose id is a wall add, or a phone event, is never changed or removed', async () => {
    const { h } = house();
    const key = 'mascotas-appt:appt_zzfake';
    const id = wallIdFor(key);
    h.app.db.query("INSERT INTO calendar_wall_events (google_id, added_by, via, state) VALUES (?, ?, 'wall', 'saved')").run(id, userId('Nora'));
    h.google.events.set(id, { id, summary: 'Library day', etag: '"1"', status: 'confirmed' });
    const fields = { title: 'x', day: dayAhead(), allDay: true, start: null, end: null, days: 1 };
    await expect(changeModuleEvent(h.app.db, key, fields, actor(h))).rejects.toThrow();
    await expect(removeModuleEvent(h.app.db, key, actor(h))).rejects.toThrow();
    expect(calls(h, 'PATCH')).toHaveLength(0);
    expect(calls(h, 'DELETE')).toHaveLength(0);
    expect(h.google.events.has(id)).toBe(true);
    // Nothing recorded for it at all: change and remove of an unknown key send nothing.
    expect((await changeModuleEvent(h.app.db, 'mascotas-appt:appt_nobody', fields, actor(h))).status).toBe('gone');
    expect((await removeModuleEvent(h.app.db, 'mascotas-appt:appt_nobody', actor(h))).status).toBe('ok');
    expect(h.google.calls.filter((c) => c.method !== 'GET' && c.method !== 'POST')).toEqual([]);
  });

  test('the wall cannot change or remove a module event, even with a parent PIN', async () => {
    const { h, api } = house();
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3), time: '10:00' });
    const path = `/wall/events/${encodeURIComponent(`family:${wallIdFor(`mascotas-appt:${appt.id}`)}`)}`;
    const session = h.pin('Alex', true);
    const body = { title: 'Hacked', day: dayAhead(3), all_day: true };
    expect((await h.wall('PATCH', path, { session, body })).status).toBe(403);
    expect((await h.wall('DELETE', path, { session })).status).toBe(403);
    expect(calls(h, 'PATCH')).toHaveLength(0);
    expect(calls(h, 'DELETE')).toHaveLength(0);
    // And the wall's own list does not offer it.
    const list = await (await h.wall('GET', '/wall/events', { session })).json();
    expect(list.events).toEqual([]);
  });

  test('the wall add still needs the wall switch and the fence (the module path changed neither)', async () => {
    const { h } = house();
    const added = await h.add({ key: 'sheet-key-00000001', title: 'Pancake picnic', day: dayAhead(), all_day: true }, { session: h.pin('Nora') });
    expect((await added.json()).state).toBe('not_saved');
    expect((await h.add({ key: 'sheet-key-00000002', title: 'Pancake picnic', day: dayAhead(), all_day: true }, { session: h.pin('Nora'), ip: '203.0.113.9' })).status).toBe(404);
    expect(h.google.inserts()).toHaveLength(0);
  });

  test('a module add still needs a connected feed and a ready writer', async () => {
    const { h, api } = house();
    h.app.db.query("UPDATE calendar_feeds SET state = 'disconnected' WHERE id = 'family'").run();
    const pet = await newPet(api);
    const appt = await api('/appts', 'POST', { pet_id: pet.id, kind: 'vet', day: dayAhead(3) });
    expect(appt).toMatchObject({ in_google: false, cal_state: 'error' });
    expect(h.google.inserts()).toHaveLength(0);
  });
});
