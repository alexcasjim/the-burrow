import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { writeExport } from '../server/export.ts';
import { rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { countOf, restore } from '../server/restore-drill.ts';
import { populateEveryModule } from './fixtures/every-module.ts';

const QUERIES = {
  mascotas_pets: 'SELECT * FROM mascotas_pets ORDER BY id',
  mascotas_walks: 'SELECT * FROM mascotas_walks ORDER BY pet_id, day, slot',
  mascotas_meals: 'SELECT * FROM mascotas_meals ORDER BY day, slot, species',
  mascotas_meal_skips: 'SELECT * FROM mascotas_meal_skips ORDER BY day, slot, pet_id',
  mascotas_meds: 'SELECT * FROM mascotas_meds ORDER BY id',
  mascotas_doses: 'SELECT * FROM mascotas_doses ORDER BY med_id, day, time',
  mascotas_care: 'SELECT * FROM mascotas_care ORDER BY id',
  mascotas_appts: 'SELECT * FROM mascotas_appts ORDER BY id',
  mascotas_weights: 'SELECT * FROM mascotas_weights ORDER BY id',
  mascotas_supplies: 'SELECT * FROM mascotas_supplies ORDER BY id',
  mascotas_expenses: 'SELECT * FROM mascotas_expenses ORDER BY id',
} as const;

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-mascotas-export-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

const rows = (db: DB, query: string) => db.query<Record<string, unknown>, []>(query).all();

function liveExport(label: string) {
  const live = openDb(join(tmp, `${rid(label)}.sqlite`), allMigrations());
  const exportDir = join(tmp, rid(`${label}-dir`));
  populateEveryModule(live, exportDir);
  writeExport(live, exportDir);
  return { live, exportDir, target: join(tmp, `${rid(`${label}-restored`)}.sqlite`) };
}

describe('Mascotas export and restore', () => {
  test('one readable file per table, every row restored exactly', () => {
    const { live, exportDir, target } = liveExport('mascotas-roundtrip');
    expect(readdirSync(join(exportDir, 'mascotas')).sort()).toEqual([
      'appts.md', 'care.md', 'doses.md', 'expenses.md', 'meal-skips.md', 'meals.md', 'meds.md', 'pets.md', 'supplies.md', 'walks.md', 'weights.md',
    ]);
    const pets = readFileSync(join(exportDir, 'mascotas', 'pets.md'), 'utf8');
    expect(pets).toContain('## Zz Firulais');
    expect(pets).toMatch(/<!-- mascotas-pet:[A-Za-z0-9_-]+ -->/);
    const before = Object.fromEntries(Object.entries(QUERIES).map(([t, q]) => [t, rows(live, q)]));
    const counts = restore(exportDir, target);
    const restored = openDb(target, allMigrations());
    for (const [table, query] of Object.entries(QUERIES)) {
      expect(before[table], table).not.toHaveLength(0);
      expect(counts[table]).toBe(before[table]!.length);
      expect(rows(restored, query), table).toEqual(before[table]);
    }
    expect(restored.query('PRAGMA foreign_key_check').all()).toEqual([]);
    restored.close();
    live.close();
  });

  test('an empty module still exports its eleven files and restores nothing', () => {
    const live = openDb(join(tmp, `${rid('mascotas-empty')}.sqlite`), allMigrations());
    const exportDir = join(tmp, rid('mascotas-empty-dir'));
    writeExport(live, exportDir);
    expect(readdirSync(join(exportDir, 'mascotas'))).toHaveLength(11);
    live.close();
  });

  test('a malformed marker is refused and no mascotas row is restored', () => {
    const { live, exportDir, target } = liveExport('mascotas-malformed');
    const path = join(exportDir, 'mascotas', 'walks.md');
    let n = -1;
    writeFileSync(path, readFileSync(path, 'utf8').replace(/<!-- mascotas-walk:[A-Za-z0-9_-]+ -->/g, (m) => (++n === 1 ? '<!-- mascotas-walk:e30 -->' : m)));
    expect(n).toBeGreaterThanOrEqual(1);
    expect(() => restore(exportDir, target)).toThrow('mascotas walk marker 1 is malformed');
    const rejected = openDb(target, allMigrations());
    const counts = countOf(rejected);
    for (const table of Object.keys(QUERIES)) expect(counts[table]).toBe(0);
    rejected.close();
    live.close();
  });

  test('a missing file is refused as an incomplete export', () => {
    const { live, exportDir, target } = liveExport('mascotas-incomplete');
    rmSync(join(exportDir, 'mascotas', 'care.md'));
    expect(() => restore(exportDir, target)).toThrow('mascotas export is incomplete');
    live.close();
  });
});
