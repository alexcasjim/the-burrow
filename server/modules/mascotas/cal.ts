/**
 * Mascotas appointments on the family Google calendar.
 *
 * This file never talks to Google. It asks the calendar's own module entry
 * (`calendar/write/moduleEvents.ts`), which runs the wall's writer with all of
 * its checks. The appointment is the source of truth: a Google failure never
 * fails an appointment request; the result is written to `cal_state` and the
 * hourly sweep tries again.
 *
 * Event: `🐾 <Vet|Groomer|Cita> — <pet>[ · <reason>]` (120 characters at most),
 * one hour from the appointment's time (stopping at 23:59), or all day with no
 * time. Place and notes are not sent. Pending appointments from today to 60
 * days ahead are on the calendar; cancelled ones are taken off; done ones stay.
 * Past appointments are never added.
 */

import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { dayOf, shiftDay, tz } from '../calendar/time.ts';
import { ADD_DAYS_AHEAD, type EventFields } from '../calendar/write/add.ts';
import {
  addModuleEvent, changeModuleEvent, moduleCalendarReady, moduleKeyState, removeModuleEvent, type ModuleResult,
} from '../calendar/write/moduleEvents.ts';
import { CLOCK_ACTOR, firstAdmin } from './sync.ts';

type CalState = 'none' | 'ok' | 'pending' | 'error' | 'skipped';
type Row = {
  id: string; pet_id: string; pet_name: string; kind: 'vet' | 'groomer' | 'otro'; day: string; time: string; reason: string;
  status: 'pendiente' | 'hecha' | 'cancelada'; cal_key: string | null; cal_state: CalState;
};

const KIND_WORD = { vet: 'Vet', groomer: 'Groomer', otro: 'Cita' } as const;
const TITLE_MAX = 120;
const BASE = 'mascotas-appt:';

export function apptTitle(row: Pick<Row, 'kind' | 'pet_name' | 'reason'>): string {
  const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  const head = `🐾 ${KIND_WORD[row.kind]} — ${clean(row.pet_name)}`;
  const reason = clean(row.reason);
  return [...(reason ? `${head} · ${reason}` : head)].slice(0, TITLE_MAX).join('').trim();
}

/** One hour from the time, stopping at 23:59 of the same day; no time is an all-day event. */
export function apptFields(row: Pick<Row, 'kind' | 'pet_name' | 'reason' | 'day' | 'time'>): EventFields {
  const title = apptTitle(row);
  if (!row.time) return { title, day: row.day, allDay: true, start: null, end: null, days: 1 };
  const [h, m] = row.time.split(':').map(Number) as [number, number];
  const endMinutes = Math.min(h * 60 + m + 60, 23 * 60 + 59);
  const end = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
  return { title, day: row.day, allDay: false, start: row.time, end, days: 1 };
}

const rowOf = (db: DB, id: string): Row | null =>
  db.query<Row, [string]>(
    `SELECT a.id, a.pet_id, p.name AS pet_name, a.kind, a.day, a.time, a.reason, a.status, a.cal_key, a.cal_state
       FROM mascotas_appts a JOIN mascotas_pets p ON p.id = a.pet_id WHERE a.id = ? AND p.archived_at IS NULL`,
  ).get(id) ?? null;

const setCal = (db: DB, id: string, key: string | null, state: CalState) =>
  db.query('UPDATE mascotas_appts SET cal_key = ?, cal_state = ? WHERE id = ?').run(key, state, id);

const STATE_OF: Record<ModuleResult['status'], CalState> = {
  ok: 'ok', pending: 'pending', error: 'error', not_configured: 'none', gone: 'pending', used: 'pending',
};

/** The key an appointment's event is made from: stable for every retry, new only after its event was removed. */
function freshKey(db: DB, apptId: string): string {
  let key = `${BASE}${apptId}`;
  for (let n = 1; moduleKeyState(db, key) === 'removed'; n += 1) key = `${BASE}${apptId}-r${n}`;
  return key;
}

export type CalOpts = {
  actor: Actor;
  /** A person's id, recorded as who the add belongs to (the first parent for the clock). */
  adder: string;
  /** Something the event shows changed: send a change even when it was ok. */
  force?: boolean;
  /** The day moved in this edit. */
  moved?: boolean;
  /** Tests: the instant to count "today" from. */
  at?: number;
};

const running = new Map<string, Promise<void>>();

/** Brings one appointment's event in line with the appointment. Never throws; one at a time per appointment. */
export function syncApptCal(db: DB, apptId: string, opts: CalOpts): Promise<void> {
  const prior = running.get(apptId) ?? Promise.resolve();
  const next: Promise<void> = prior
    .then(() => reconcile(db, apptId, opts))
    .catch((error) => {
      console.error('mascotas appt calendar sync failed', error instanceof Error ? error.name : 'error');
    })
    .finally(() => {
      if (running.get(apptId) === next) running.delete(apptId);
    });
  running.set(apptId, next);
  return next;
}

async function reconcile(db: DB, apptId: string, opts: CalOpts): Promise<void> {
  const row = rowOf(db, apptId);
  if (!row) return;
  // Not configured: no Google call, and nothing is recorded but the plain state.
  if (!moduleCalendarReady(db)) {
    if (row.cal_state !== 'ok' && row.cal_state !== 'none') setCal(db, row.id, row.cal_key, 'none');
    return;
  }
  const at = opts.at ?? Date.now();
  const today = dayOf(at, tz());
  const inWindow = row.day >= today && row.day <= shiftDay(today, ADD_DAYS_AHEAD);
  if (row.status === 'hecha') return;
  if (row.status === 'cancelada') {
    if (!row.cal_key) {
      if (row.cal_state !== 'none') setCal(db, row.id, null, 'none');
      return;
    }
    const done = await removeModuleEvent(db, row.cal_key, opts.actor);
    if (done.status === 'ok') setCal(db, row.id, null, 'none');
    else setCal(db, row.id, row.cal_key, STATE_OF[done.status]);
    return;
  }
  if (!inWindow) {
    if (row.cal_key && opts.moved) {
      // Moved out of the window: the old event comes off; the sweep adds it again when its day comes in.
      const done = await removeModuleEvent(db, row.cal_key, opts.actor);
      if (done.status === 'ok') setCal(db, row.id, null, 'skipped');
      else setCal(db, row.id, row.cal_key, STATE_OF[done.status]);
    } else if (!row.cal_key) {
      setCal(db, row.id, null, 'skipped');
    }
    return;
  }
  const fields = apptFields(row);
  if (row.cal_key) {
    if (row.cal_state === 'ok' && !opts.force) return;
    const done = await changeModuleEvent(db, row.cal_key, fields, opts.actor, at);
    if (done.status !== 'gone') {
      setCal(db, row.id, row.cal_key, STATE_OF[done.status]);
      return;
    }
    // Gone from Google: the appointment still stands, so it is added again under a new key.
  }
  let key = freshKey(db, row.id);
  // The key is written down first, so a crash or a lost answer retries the same event, never a second one.
  setCal(db, row.id, key, 'pending');
  let done = await addModuleEvent(db, { key, adder: opts.adder, actor: opts.actor, fields, at });
  if (done.status === 'used') {
    key = freshKey(db, row.id);
    setCal(db, row.id, key, 'pending');
    done = await addModuleEvent(db, { key, adder: opts.adder, actor: opts.actor, fields, at });
  }
  if (done.status === 'not_configured') {
    setCal(db, row.id, null, 'none');
    return;
  }
  setCal(db, row.id, key, STATE_OF[done.status]);
  // A retry that found its event already there: make sure it says what the appointment says now.
  if (done.status === 'ok' && done.replay !== undefined && done.replay !== 'same') {
    const again = await changeModuleEvent(db, key, fields, opts.actor, at);
    if (again.status !== 'gone') setCal(db, row.id, key, STATE_OF[again.status]);
  }
}

const PER_RUN = 10;
const HOUR = 60 * 60 * 1000;

/**
 * Adds the pending appointments that came into the 60-day window, retries the
 * ones that failed or were not sure, and takes off cancelled ones still on the
 * calendar. At most PER_RUN a run (the wall's hourly cap is shared).
 */
export async function sweepApptCal(db: DB, at: number = Date.now()): Promise<number> {
  if (!moduleCalendarReady(db)) return 0;
  const adder = firstAdmin(db);
  if (!adder) return 0;
  const today = dayOf(at, tz());
  const ids = db.query<{ id: string }, [string, string, number]>(
    `SELECT a.id FROM mascotas_appts a JOIN mascotas_pets p ON p.id = a.pet_id
      WHERE p.archived_at IS NULL AND (
        (a.status = 'pendiente' AND a.day BETWEEN ? AND ? AND (a.cal_key IS NULL OR a.cal_state <> 'ok'))
        OR (a.status = 'cancelada' AND a.cal_key IS NOT NULL))
      ORDER BY (a.cal_key IS NOT NULL), a.day, a.id LIMIT ?`,
  ).all(today, shiftDay(today, ADD_DAYS_AHEAD), PER_RUN);
  for (const { id } of ids) await syncApptCal(db, id, { actor: CLOCK_ACTOR, adder, at });
  return ids.length;
}

/** Module start: a sweep on boot, then hourly. Only `startModules` calls this. */
export function startApptCalSweep(db: DB): void {
  const run = () => { sweepApptCal(db).catch(() => console.error('mascotas appt calendar sweep failed')); };
  run();
  const timer = setInterval(run, HOUR);
  (timer as { unref?: () => void }).unref?.();
}
