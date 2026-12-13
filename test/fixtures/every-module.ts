import { sha256 } from '../../server/lib/ids.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createUser, setGrants } from '../../server/auth.ts';
import type { DB } from '../../server/db.ts';
import { classifyMedia } from '../../server/media.ts';
import { feedOwl, preenOwl } from '../../server/modules/owlery/care.ts';
import { claimOwl, sendLetter } from '../../server/modules/owlery/index.ts';
import { addMember, saveNote, upsertDeck } from '../../server/modules/scriptorium/index.ts';
import { resolvePassage } from '../../server/modules/scriptorium/esv.ts';
import { generateVerseNote } from '../../server/modules/scriptorium/generate.ts';
import { forgetGuidedPassage } from '../../server/modules/scriptorium/guided/lifecycle.ts';
import { guidedAnswer, guidedStart } from '../../server/modules/scriptorium/guided/store.ts';
import { setPrefs } from '../../server/modules/scriptorium/prefs.ts';
import { ensureStates, gradeCard } from '../../server/modules/scriptorium/queue.ts';
import type { Grade } from '../../server/modules/scriptorium/scheduler.ts';
import { ensureVerseStates, gradeVerse } from '../../server/modules/scriptorium/verse-queue.ts';
import { seedContent, seedUsers, userId } from '../../server/seed.ts';

/**
 * A house with something in every starter module that exports: the seeded family
 * and scripture, one guest, and at least one row in every durable table, plus
 * media the export carries.
 */
export function populateEveryModule(db: DB, exportDir: string): void {
  seedUsers(db);
  seedContent(db);
  populatePeople(db);
  const media = populateMedia(db, exportDir);
  populateScriptorium(db, media.picture, media.plate);
  populateOwlery(db);
  populateGrocery(db);
  populateMascotas(db);
  populateMusic(db);
  populatePensieve(db);
  populateTasks(db);
  populateMap(db);
  populateCalendarWall(db);
}

const AT = '2026-09-01T10:00:00.000Z';

const alex = () => userId('Alex');
const sam = () => userId('Sam');
const maya = () => userId('Maya');
const leo = () => userId('Leo');
const nora = () => userId('Nora');

function populateCalendarWall(db: DB): void {
  db.query("INSERT INTO calendar_wall_events (google_id, added_by, via, state) VALUES (?, ?, 'wall', 'saved')")
    .run(`b0${'7'.repeat(32)}`, nora());
  // A module's add (mascotas appointment): its id is made from the key the appointment carries.
  db.query("INSERT INTO calendar_wall_events (google_id, added_by, via, state) VALUES (?, ?, 'modulo', 'saved')")
    .run(`b0${sha256('mascotas-appt:appt_zz_fixture').slice(0, 32)}`, nora());
}

function populatePensieve(db: DB): void {
  db.query('INSERT INTO pensieve_people (person_id, user_id, immich_name) VALUES (?, ?, ?)')
    .run('0e4d5f8a-1b2c-4d3e-8f90-a1b2c3d4e5f6', nora(), 'Zz Fixture | Nora');
}

function populateMusic(db: DB): void {
  const item = { id: 'spotify:album:1234567890123456789012', type: 'album', title: 'Zz Fixture Music Album', subtitle: 'Zz Fixture Artist', art: null };
  db.query('INSERT INTO music_hearts VALUES(?,?,?,?)').run(nora(), item.id, JSON.stringify(item), '2026-10-11T00:00:00.000Z');
  db.query('INSERT INTO music_home_speakers VALUES(?,?)').run(nora(), 'media_player.starter_kitchen');
}

function populatePeople(db: DB): void {
  const guest = createUser(db, {
    name: 'Zz Fixture Guest', username: 'zz.fixture.guest', role: 'guest', auth_kind: 'password',
    glyph: '🌻', blurb: 'A fixture guest.', sort: 50,
  });
  setGrants(db, guest.id, ['grocery', 'owlery']);
}

function addMedia(db: DB, exportDir: string, bytes: Uint8Array, uploadedBy: string): string {
  const type = classifyMedia(bytes);
  if (!type) throw new Error('fixture media must be a recognised picture or sound');
  const id = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  db.query(
    `INSERT INTO media (id, kind, mime, ext, bytes, original, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, type.kind, type.mime, type.ext, bytes.byteLength, `fixture.${type.ext}`, uploadedBy, AT);
  mkdirSync(join(exportDir, 'media'), { recursive: true });
  writeFileSync(join(exportDir, 'media', `${id}.${type.ext}`), bytes);
  return id;
}

function populateMedia(db: DB, exportDir: string): { picture: string; plate: string } {
  const png = (tail: string) =>
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.from(tail)]);
  return {
    picture: addMedia(db, exportDir, png('every-module verse picture'), alex()),
    plate: addMedia(db, exportDir, png('every-module illuminator plate'), alex()),
  };
}

function populateScriptorium(db: DB, picture: string, plate: string): void {
  const at = new Date();
  const deck = upsertDeck(db, 'Every Module Verses', 'Verses the round trip carries.', alex());
  saveNote(db, deck, {
    kind: 'verse', reference: 'Psalm 23:1', text: 'The LORD is my shepherd; I shall not want.',
    media: { front: { image: picture } }, sort: 0,
  }, { createdBy: alex() });
  saveNote(db, deck, { kind: 'basic', prompt: 'Zz fixture question?', text: 'Zz fixture answer.', sort: 1 });
  for (const person of [alex(), sam(), nora()]) {
    addMember(db, deck, person);
    ensureStates(db, person, at);
    ensureVerseStates(db, person, at);
  }

  const card = db
    .query<{ card_id: string }, [string]>('SELECT card_id FROM review_state WHERE user_id = ? ORDER BY card_id LIMIT 1')
    .get(alex())!;
  gradeCard(db, alex(), card.card_id, 3 as Grade, 4200, at);
  const verse = db
    .query<{ note_id: string }, [string]>('SELECT note_id FROM verse_state WHERE user_id = ? AND level = 0 ORDER BY note_id LIMIT 1')
    .get(alex())!;
  gradeVerse(db, alex(), verse.note_id, 0, 9000, at);

  setPrefs(db, sam(), { desired_retention: 0.88 });

  const passage = resolvePassage('Psalm 23:1');
  if (passage.kind !== 'ok') throw new Error('the starter corpus has no Psalm 23:1');
  const payload = {
    version: 1,
    passage: { canonical: passage.canonical, verses: passage.verses },
    verse: generateVerseNote(passage, false),
    components: [],
    learners: [{ id: nora(), name: 'Nora', glyph: '🦉', member: true, checked: true }],
    question_status: 'unavailable',
    art_status: 'ok',
    illustration_media_id: plate,
    image_model: 'nano-banana-2',
  };
  db.query(
    `INSERT INTO draft_sets (id, reference, payload, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'draft', ?, ?, ?)`,
  ).run('draft_every_module', passage.canonical, JSON.stringify(payload), alex(), AT, AT);

  setPrefs(db, nora(), { guided_learning: true, guided_minutes: 12 });
  const started = guidedStart(db, nora());
  const revision = (started.body as { revision?: unknown }).revision;
  guidedAnswer(db, nora(), { revision, key: 'every-module-first-answer', outcome: 'ready' });
  const forgotten = db
    .query<{ note_id: string; text: string }, [string]>(
      `SELECT g.note_id, n.text FROM guided_passages g JOIN notes n ON n.id = g.note_id
        WHERE g.user_id = ? ORDER BY g.note_id LIMIT 1`,
    )
    .get(nora());
  if (forgotten) forgetGuidedPassage(db, nora(), forgotten.note_id, forgotten.text);
}

function populateOwlery(db: DB): void {
  const sent = new Date('2026-09-01T10:00:00.000Z');
  claimOwl(db, leo(), 2, 'Zz Fixture Owl A', sent);
  claimOwl(db, nora(), 3, 'Zz Fixture Owl B', sent);
  feedOwl(db, leo(), new Date('2026-09-01T09:00:00.000Z'));
  preenOwl(db, leo(), new Date('2026-09-01T09:05:00.000Z'));
  sendLetter(db, leo(), { audience: nora(), body_text: 'Zz fixture letter.' }, sent, 180);
  sendLetter(db, nora(), {
    audience: 'everyone',
    ink_json: JSON.stringify({ strokes: [{ p: [[10, 10], [40, 60], [80, 20]] }] }),
  }, new Date('2026-09-01T11:00:00.000Z'), 300);
}

function populateGrocery(db: DB): void {
  const item = db.query(
    `INSERT INTO grocery_items (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  item.run('item_zz_fixture_a', 'Zz fixture item A', 'zz fixture item a', '2 zz fixture units', 'active', alex(), AT, null);
  item.run('item_zz_fixture_b', 'Zz fixture item B', 'zz fixture item b', null, 'done', sam(), AT, '2026-09-01T12:00:00.000Z');
  db.query('INSERT INTO grocery_item_requests (item_id, user_id, created_at) VALUES (?, ?, ?)')
    .run('item_zz_fixture_a', nora(), '2026-09-01T10:01:00.000Z');
}

function populateMascotas(db: DB): void {
  const pet = db.query(
    `INSERT INTO mascotas_pets (id, name, species, breed, emoji, birthday, sex, neutered, chip, allergies, vet, weight_kg, notes,
       walks_per_day, walker_id, sort, created_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  pet.run('pet_zz_fixture_dog', 'Zz Firulais', 'perro', 'Criollo', '🐶', '2020-05', 'macho', 1, '000111', 'pollo', 'Zz Vet', 12.5, 'Zz line one\nline two', 2, nora(), 1, AT, null);
  pet.run('pet_zz_fixture_cat', 'Zz Michi', 'gato', '', '', null, null, null, '', '', '', null, '', 0, null, 2, AT, null);
  pet.run('pet_zz_fixture_old', 'Zz Viejo', 'otro', '', '🐢', '2010', 'hembra', 0, '', '', '', null, '', 1, sam(), 3, AT, '2026-09-02T10:00:00.000Z');
  db.query("INSERT INTO mascotas_walks (pet_id, day, slot, done_by, done_at) VALUES (?, '2026-09-01', 'manana', ?, ?)").run('pet_zz_fixture_dog', nora(), AT);
  db.query("INSERT INTO mascotas_walks (pet_id, day, slot, done_by, done_at) VALUES (?, '2026-09-01', 'noche', NULL, ?)").run('pet_zz_fixture_dog', AT);
  db.query("INSERT INTO mascotas_meals (day, slot, species, done_by, done_at) VALUES ('2026-09-01', 'manana', 'gato', ?, ?)").run(alex(), AT);
  db.query("INSERT INTO mascotas_meal_skips (day, slot, pet_id) VALUES ('2026-09-01', 'manana', ?)").run('pet_zz_fixture_cat');
  db.query(
    `INSERT INTO mascotas_meds (id, pet_id, name, dose, every, times, start_day, end_day, notes, created_at, stopped_at)
     VALUES ('med_zz_fixture', ?, 'Zz Antibiótico', '1 tableta', 'diaria', '08:00,20:00', '2026-08-30', '2026-09-30', 'con comida', ?, NULL)`,
  ).run('pet_zz_fixture_dog', AT);
  db.query("INSERT INTO mascotas_doses (med_id, day, time, given_by, given_at) VALUES ('med_zz_fixture', '2026-09-01', '08:00', ?, ?)").run(sam(), AT);
  db.query(
    `INSERT INTO mascotas_care (id, pet_id, kind, name, given_day, next_day, place, notes, created_at)
     VALUES ('care_zz_fixture', ?, 'vacuna', 'Zz Triple', '2026-08-01', '2027-08-01', 'Zz Clínica', '', ?)`,
  ).run('pet_zz_fixture_dog', AT);
  db.query(
    `INSERT INTO mascotas_appts (id, pet_id, kind, day, time, place, reason, status, notes, created_at, cal_key, cal_state)
     VALUES ('appt_zz_fixture', ?, 'vet', '2026-09-15', '09:30', 'Zz Clínica', 'Control', 'pendiente', '', ?, 'mascotas-appt:appt_zz_fixture', 'ok')`,
  ).run('pet_zz_fixture_cat', AT);
  const wt = db.query('INSERT INTO mascotas_weights (id, pet_id, day, kg, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  wt.run('wt_zz_fixture_a', 'pet_zz_fixture_dog', '2026-08-01', 12.1, nora(), AT);
  wt.run('wt_zz_fixture_b', 'pet_zz_fixture_dog', '2026-09-01', 12.5, null, AT);
  const sup = db.query(
    `INSERT INTO mascotas_supplies (id, name, for_species, for_pet_id, category, mode, unit_label, unit_days, units_closed, opened_day,
       last_used_day, warn_days, grocery_item_id, notes, created_by, created_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  sup.run('sup_zz_fixture_food', 'Zz Croquetas', 'perro', null, 'comida', 'consumible', 'bolsa', 30, 1, '2026-08-20', null, 5, 'item_zz_fixture_a', '', alex(), AT, null);
  sup.run('sup_zz_fixture_pipette', 'Zz Pipeta', null, 'pet_zz_fixture_cat', 'medicamentos', 'periodico', 'pipeta', 30.5, 0, null, '2026-08-15', 3, null, 'mensual', null, AT, null);
  sup.run('sup_zz_fixture_old', 'Zz Cama', null, null, 'accesorios', 'consumible', 'unidad', 365, 0, null, null, 5, null, '', sam(), AT, '2026-09-02T10:00:00.000Z');
  const exp = db.query(
    `INSERT INTO mascotas_expenses (id, day, amount_crc, category, pet_id, note, source, source_id, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  exp.run('exp_zz_fixture_a', '2026-09-01', 12500, 'comida', null, 'Zz Croquetas', 'compra', 'sup_zz_fixture_food', alex(), AT);
  exp.run('exp_zz_fixture_b', '2026-09-15', 30000, 'vet', 'pet_zz_fixture_cat', 'Control', 'cita', 'appt_zz_fixture', null, AT);
}

function populateTasks(db: DB): void {
  const task = 'task_seed_bed';
  const event = db.query(`INSERT INTO tasks_events(task_id,user_id,day,part,kind,step_id,done,note,by_person,actor,at,version_seq)
    VALUES (?,?,?,'morning',?,NULL,?,?,?, ?,?,(SELECT seq FROM tasks_versions WHERE task_id='task_seed_bed' ORDER BY seq DESC LIMIT 1))`);
  event.run(task, nora(), '2026-10-24', 'mark', 1, null, nora(), `user:${nora()}`, '2026-10-24T12:00:00.000Z');
  event.run(task, nora(), '2026-10-24', 'send_back', 0, 'The blanket', alex(), `user:${alex()}`, '2026-10-24T12:01:00.000Z');
  event.run(task, nora(), '2026-10-24', 'mark', 1, null, nora(), `user:${nora()}`, '2026-10-24T12:02:00.000Z');
  db.query('INSERT INTO tasks_pardons(task_id,user_id,day,by_person,at) VALUES (?,?,?,?,?)').run(task, nora(), '2026-10-23', sam(), '2026-10-24T12:03:00.000Z');
  db.query('UPDATE tasks_tasks SET worth=7 WHERE id=?').run(task);
}

function populateMap(db: DB): void {
  db.query(
    `INSERT INTO map_entities
       (entity_id, room, floor, x, y, kind, display_name, hidden, placed_by, updated_at, hero, room_x, room_y)
     VALUES ('light.zz_fixture_light', 'kitchen', 1, 18.25, 24.75, 'light', 'Zz Fixture Light', 0, ?, ?, 1, 73.5, 21.25)`,
  ).run(alex(), AT);
  db.query(
    `INSERT INTO map_spells (entity_id, display_name, glyph, sort, cast_by) VALUES (?, ?, ?, ?, ?)`,
  ).run('scene.zz_fixture_spell', 'Zz Fixture Spell', '✦', 0, 'all');
  db.query('INSERT INTO map_dog_sightings (room, at) VALUES (?, ?)').run('kitchen', '2026-08-03T18:30:00.000Z');
}
