/**
 * The Mascotas card on the kitchen wall (mascotas fase 3, var/plan-mascotas-f3.md section 3):
 * paging, words, what each tap sends, the flow, the card as markup, HomeBoard's choice, and the CSS rules.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MascotasPanelBlock, MascotasPanelRow } from '../client/src/api.ts';
import { MascotasCard } from '../client/src/wall/mascotas/MascotasCard.tsx';
import {
  PET_PAGE_ROWS, canSkip, clampPage, dayLine, doneWords, faceMark, flowStep, footWords, nextPage, paginate, pinRows, pagerWords,
  skippedNames, skippedWords, toggleSkip, writeFor,
} from '../client/src/wall/mascotas/words.ts';

const CSS = readFileSync(join(import.meta.dir, '../client/src/wall/mascotas/mascotas.css'), 'utf8');
const HOME = readFileSync(join(import.meta.dir, '../client/src/wall/home/HomeBoard.tsx'), 'utf8');

const row = (key: string, extra: Partial<MascotasPanelRow> = {}): MascotasPanelRow => ({
  key, kind: 'walk', icon: '🐕', title: 'Firulais · paseo de la noche', action: 'Ya lo saqué',
  pet_id: 'p1', slot: 'noche', done: null, skipped_names: [], ...extra,
});
const cats = row('meal:gato:noche', {
  kind: 'meal', icon: '🐈', title: 'Gatos · cena', action: 'Ya comieron', species: 'gato', pet_id: undefined,
  skip_pets: [{ id: 'c1', name: 'Michi', emoji: '🐈' }, { id: 'c2', name: 'Pelusa', emoji: '🐱' }],
});
const block = (rows: MascotasPanelRow[]): MascotasPanelBlock => ({
  day: '2026-12-12', people: [{ id: 'u1', name: 'Alex', emoji: null }, { id: 'u2', name: 'Nati', emoji: '🌸' }], rows,
});

describe('words', () => {
  test('paging: five rows a page, "+N más · pág. x de y", wraps round', () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(`r${i}`));
    const pages = paginate(rows);
    expect(pages.map((p) => p.length)).toEqual([PET_PAGE_ROWS, 2]);
    expect(pagerWords(pages, 0)).toEqual({ more: '+2 más', where: 'pág. 1 de 2' });
    expect(pagerWords(pages, 1)).toEqual({ more: '+5 más', where: 'pág. 2 de 2' });
    expect(nextPage(1, 2)).toBe(0);
    expect(clampPage(9, 2)).toBe(1);
    expect(pagerWords(paginate(rows.slice(0, 5)), 0)).toBeNull();
  });
  test('paging: tall rows (a skip button) shorten a page so nothing overflows', () => {
    const pages = paginate([cats, { ...cats, key: 'm2' }, { ...cats, key: 'm3' }, { ...cats, key: 'm4' }, row('w')]);
    expect(pages[0]!.length).toBeLessThan(5);
  });
  test('done line: who and when, nobody is Cocina', () => {
    const d = (by: string | null) => row('x', { done: { by_name: by, at: '2026-12-12T20:03:00' } });
    expect(doneWords(d('Nati'))).toBe('Nati · 8:03 p. m.');
    expect(doneWords(d(null))).toBe('Cocina · 8:03 p. m.');
    expect(doneWords(row('x', { done: { by_name: 'Alex', at: '2026-12-12T00:05:00' } }))).toBe('Alex · 12:05 a. m.');
  });
  test('date line, foot, sin comer', () => {
    expect(dayLine('2026-12-12')).toBe('sáb 12 dic');
    expect(footWords([])).toEqual({ kind: 'empty', text: 'Todo listo por hoy 🐾' });
    expect(footWords([row('a', { done: { by_name: null, at: 'x' } })]).kind).toBe('done');
    expect(footWords([row('a'), row('b', { done: { by_name: null, at: 'x' } })]).text).toBe('Faltan 1 de 2 · toca el botón de cada fila');
    expect(skippedWords(['Pelusa', 'Nala'])).toBe('⚠ Sin comer: Pelusa, Nala');
    expect(skippedWords([])).toBe('');
  });
  test('what a tap sends', () => {
    expect(writeFor(row('w'), 'u1')).toEqual({ path: 'walk', body: { pet_id: 'p1', slot: 'noche', by: 'u1' } });
    expect(writeFor(row('w'), null)).toEqual({ path: 'walk', body: { pet_id: 'p1', slot: 'noche', by: null } });
    expect(writeFor(row('w'), null, [], true)).toEqual({ path: 'walk/undo', body: { pet_id: 'p1', slot: 'noche' } });
    expect(writeFor(cats, 'u2', ['c2'])).toEqual({ path: 'meal', body: { species: 'gato', slot: 'noche', by: 'u2', skipped: ['c2'] } });
    expect(writeFor(cats, 'u2')).toEqual({ path: 'meal', body: { species: 'gato', slot: 'noche', by: 'u2' } });
    expect(writeFor(cats, null, [], true)).toEqual({ path: 'meal/undo', body: { species: 'gato', slot: 'noche' } });
    const dose = row('d', { kind: 'dose', med_id: 'm1', time: '20:00', pet_id: undefined, slot: undefined });
    expect(writeFor(dose, 'u1')).toEqual({ path: 'dose', body: { med_id: 'm1', time: '20:00', by: 'u1' } });
    expect(writeFor(dose, null, [], true)).toEqual({ path: 'dose/undo', body: { med_id: 'm1', time: '20:00' } });
    expect(writeFor(row('bad', { pet_id: undefined }), null)).toBeNull();
  });
  test('flow: ask, open the sheet, close; chips toggle', () => {
    let f = flowStep({ kind: 'idle' }, { type: 'ask', key: 'a' });
    expect(f).toEqual({ kind: 'who', key: 'a' });
    f = flowStep(f, { type: 'open-skip', key: 'a' });
    expect(f.kind).toBe('skip');
    expect(flowStep(f, { type: 'close' })).toEqual({ kind: 'idle' });
    expect(toggleSkip(toggleSkip([], 'c1'), 'c2')).toEqual(['c1', 'c2']);
    expect(toggleSkip(['c1'], 'c1')).toEqual([]);
    expect(skippedNames(cats, ['c2'])).toEqual(['Pelusa']);
    expect(canSkip(cats)).toBe(true);
    expect(canSkip({ ...cats, done: { by_name: null, at: 'x' } })).toBe(false);
    expect(faceMark({ id: 'u', name: 'alex', emoji: null })).toBe('A');
    expect(faceMark({ id: 'u', name: 'Nati', emoji: '🌸' })).toBe('🌸');
  });
});

describe('undo window order', () => {
  const keys = (rs: MascotasPanelRow[]) => rs.map((r) => r.key);
  const done = (k: string) => row(k, { done: { by_name: 'Sam', at: '2026-12-12T21:21:00' } });
  test('a just-done row keeps its index while the server sorts it to the end', () => {
    // before: a b c d e f g ; the server answers with b done and moved last
    const server = [row('a'), row('c'), row('d'), row('e'), row('f'), row('g'), done('b')];
    expect(keys(pinRows(server, { b: 1 }))).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(paginate(pinRows(server, { b: 1 }))[0]!.map((r) => r.key)).toContain('b');
    expect(keys(pinRows(server, {}))).toEqual(keys(server));
    expect(keys(pinRows(server, { b: 99 }))).toEqual(['a', 'c', 'd', 'e', 'f', 'g', 'b']);
  });
  test('two pins keep their places; pins of rows that are gone are ignored', () => {
    const server = [row('a'), row('d'), done('b'), done('c')];
    expect(keys(pinRows(server, { c: 2, b: 1, zz: 0 }))).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('card markup', () => {
  const html = (b: MascotasPanelBlock) => renderToStaticMarkup(createElement(MascotasCard, { block: b }));
  test('pending rows: title, date, buttons, the skip button on the cats only', () => {
    const out = html(block([row('w'), cats]));
    expect(out).toContain('Mascotas');
    expect(out).toContain('sáb 12 dic');
    expect(out).toContain('Ya lo saqué');
    expect(out).toContain('¿Alguien no comió?');
    expect(out.match(/data-pet-skip=/g)?.length).toBe(1);
    expect(out).toContain('Faltan 2 de 2');
    expect(out).not.toContain('role="dialog"');
  });
  test('done rows: tick line, the kitchen, Sin comer, foot', () => {
    const out = html(block([row('w', { done: { by_name: null, at: '2026-12-12T20:03:00' } }), { ...cats, done: { by_name: 'Nati', at: '2026-12-12T17:45:00' }, skipped_names: ['Pelusa'] }]));
    expect(out).toContain('Cocina · 8:03 p. m.');
    expect(out).toContain('Nati · 5:45 p. m.');
    expect(out).toContain('⚠ Sin comer: Pelusa');
    expect(out).toContain('Todo listo por hoy 🐾');
    expect(out).not.toContain('data-pet-skip=');
  });
  test('no rows: the foot alone; more than a page: the pager', () => {
    expect(html(block([]))).toContain('Todo listo por hoy 🐾');
    const many = html(block(Array.from({ length: 7 }, (_, i) => row(`r${i}`))));
    expect(many).toContain('+2 más');
    expect(many).toContain('pág. 1 de 2');
  });
});

describe('home board and css', () => {
  test('HomeBoard shows the card only for a tasks board with no lists and a mascotas block', () => {
    expect(HOME).toContain('blocks?.mascotas && blocks.tasks && blocks.tasks.lists.length === 0');
    expect(HOME).toContain('<TasksCard');
  });
  test('geometry: the tasks box, 64 px targets, no text under 20 px, tokens only', () => {
    expect(CSS).toContain('.wall-pets { left: 772px; top: 152px; width: 540px; height: 688px;');
    expect(CSS).not.toMatch(/transition:[^;]*background/);
    expect(CSS).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    for (const m of CSS.matchAll(/font(?:-size)?:\s*(?:\d+\s+)?(\d+)px/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(20);
    for (const sel of ['.pet-btn', '.pet-btn-sec', '.pet-undo', '.pet-more', '.pet-ghost', '.pet-chip']) {
      const at = CSS.indexOf(`${sel} {`);
      expect(at, sel).toBeGreaterThan(-1);
      const body = CSS.slice(at, CSS.indexOf('}', at));
      expect(body, sel).toMatch(/(?:min-)?height: (6[4-9]|[7-9]\d)px/);
    }
  });
  test('the card draws no svg as a hit target', () => {
    const src = readFileSync(join(import.meta.dir, '../client/src/wall/mascotas/MascotasCard.tsx'), 'utf8');
    expect(src).not.toMatch(/<svg[^>]*onClick/);
    expect(src).toContain('aria-hidden="true"><path');
  });
});
