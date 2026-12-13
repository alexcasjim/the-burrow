/**
 * A MODULE'S EVENTS ON THE FAMILY CALENDAR (mascotas appointments; plan
 * `var/plan-mascotas-cal.md`).
 *
 * The wall's writer is still the only code that writes to Google. This file is
 * a small, explicit door onto the SAME add, change and remove the wall uses
 * (`add.ts`, `change.ts`, `remove.ts`), with `via = 'modulo'`. Everything the
 * wall checks is checked here too: the writer's allowlist and destination
 * (`writer.ts`), `b0` ids derived from a key, the wall's `source` mark proved
 * by the wall's own key before any change or removal, `If-Match` etags, the
 * journal (`calendar_wall_writes`), settling of lost answers, the shared
 * ADDS_PER_HOUR cap, the connected feed and the ready writer, and an audit row
 * for every outcome with no title, day or time in it.
 *
 * What a module's write does NOT go through, and why: (1) the wall's network
 * fence (`fence.ts`) belongs to the wall's HTTP routes and a PIN opened at the
 * wall; a module's caller is a signed-in family member (or the hourly clock) on
 * the portal, already past the portal's own login and scopes. (2) The parents'
 * `allow_adds` switch is the switch for adding AT THE WALL, so it does not
 * govern a module's own add. Nothing else is skipped (`whyNot(..., true)`).
 *
 * A module may change or remove only what a module added: its key must carry
 * one of MODULE_KEY_PREFIXES, and the wall row for the id made from that key
 * must say `via = 'modulo'` (`openEdit`). The wall, in turn, refuses to change
 * or remove a `modulo` row. The key's id is a hash, so a module cannot aim at a
 * phone event or a wall add by choosing a key.
 */

import type { Actor } from '../../../auth.ts';
import { audit } from '../../../audit.ts';
import type { DB } from '../../../db.ts';
import { forbidden } from '../../../lib/http.ts';
import { addEvent, isStandaloneCalendar, readEventFields, type EventFields, type ReplayMatch } from './add.ts';
import { changeEvent } from './change.ts';
import { wallIdFor } from './ids.ts';
import { removeEvent } from './remove.ts';
import { wallRow } from './store.ts';
import { writerStatus } from './writer.ts';

/** The one module that writes today. A new module adds its prefix here, in code review, and nowhere else. */
export const MODULE_KEY_PREFIXES: readonly string[] = ['mascotas-appt:'];
const MODULE_KEY = /^[a-z]+-[a-z]+:[A-Za-z0-9_-]{1,80}$/;

export type ModuleStatus = 'ok' | 'pending' | 'error' | 'not_configured' | 'gone' | 'used';
/**
 * ok: it is on the calendar as asked. pending: not sure yet (settling decides).
 * error: Google or a gate said no this time; try again later. not_configured:
 * no wall key or a standalone house, nothing was sent. gone (change): the event
 * is no longer on Google. used (add): this key's event was removed before, so a
 * module asks again with a new key.
 */
export type ModuleResult = { status: ModuleStatus; replay?: ReplayMatch };

function checkKey(key: string): string {
  if (!MODULE_KEY.test(key) || !MODULE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    throw forbidden('that key is not one a module owns');
  }
  return wallIdFor(key);
}

/** True when the wall's Google account is set up: only then does a module's write go anywhere. */
export function moduleCalendarReady(db: DB): boolean {
  return !isStandaloneCalendar(db) && writerStatus(db).state !== 'not_set_up';
}

/** What the wall's own table says about this key: nothing yet, live, or removed (a removed key cannot be added again). */
export function moduleKeyState(db: DB, key: string): 'free' | 'live' | 'removed' {
  const row = wallRow(db, checkKey(key));
  if (!row) return 'free';
  // An abandoned add counts as used too: a module asks again under a new key rather than wait on a row that may never land.
  return row.state === 'removed' || row.state === 'abandoned' ? 'removed' : 'live';
}

/** The mirror's own checks (day window, one-line title, clock times), whole, before anything else. */
export function moduleFields(fields: EventFields, at: number, existing: boolean): EventFields {
  return readEventFields(
    {
      title: fields.title,
      day: fields.day,
      all_day: fields.allDay,
      ...(fields.allDay ? { days: fields.days } : { start: fields.start, end: fields.end }),
    },
    at,
    { allowPastDay: existing, allowCappedEnd: true },
  );
}

export type ModuleAdd = { key: string; adder: string; actor: Actor; fields: EventFields; at?: number };

export async function addModuleEvent(db: DB, input: ModuleAdd): Promise<ModuleResult> {
  const id = checkKey(input.key);
  if (!moduleCalendarReady(db)) return { status: 'not_configured' };
  const existing = wallRow(db, id);
  const fields = moduleFields(input.fields, input.at ?? Date.now(), existing !== null);
  // A retry of one key may come from another person or the clock; the key is made by the module, never typed by a person.
  const adder = existing?.via === 'modulo' ? existing.added_by : input.adder;
  const answer = await addEvent(db, {
    key: input.key, ...fields, adder, via: 'modulo', actor: input.actor,
    record: (database, eventId, outcome) => audit(database, input.actor, 'calendar.module.add', eventId, { via: 'modulo', outcome }),
  });
  const replay = answer.replay;
  switch (answer.body.state) {
    case 'saved': return { status: 'ok', ...(replay ? { replay } : {}) };
    case 'removed': return { status: 'used' };
    case 'not_sure': return { status: 'pending' };
    default: return { status: 'error' };
  }
}

const editorOf = (actor: Actor) => ({ actor, userId: actor.kind === 'user' ? actor.user.id : '', parent: false, via: 'modulo' as const });

export async function changeModuleEvent(db: DB, key: string, fields: EventFields, actor: Actor, at: number = Date.now()): Promise<ModuleResult> {
  const id = checkKey(key);
  if (!moduleCalendarReady(db)) return { status: 'not_configured' };
  const row = wallRow(db, id);
  if (!row || row.state === 'removed' || row.state === 'abandoned') return { status: 'gone' };
  if (row.state === 'pending') return { status: 'pending' };
  const answer = await changeEvent(db, `family:${id}`, moduleFields(fields, at, true), editorOf(actor));
  switch (answer.body.state) {
    case 'changed': return { status: 'ok' };
    case 'gone': return { status: 'gone' };
    case 'not_sure': return { status: 'pending' };
    default: return { status: 'error' };
  }
}

export async function removeModuleEvent(db: DB, key: string, actor: Actor): Promise<ModuleResult> {
  const id = checkKey(key);
  if (!moduleCalendarReady(db)) return { status: 'not_configured' };
  const row = wallRow(db, id);
  if (!row || row.state === 'removed' || row.state === 'abandoned') return { status: 'ok' };
  if (row.state === 'pending') return { status: 'pending' };
  const answer = await removeEvent(db, `family:${id}`, editorOf(actor));
  switch (answer.body.state) {
    case 'removed': case 'gone': return { status: 'ok' };
    case 'not_sure': return { status: 'pending' };
    default: return { status: 'error' };
  }
}
