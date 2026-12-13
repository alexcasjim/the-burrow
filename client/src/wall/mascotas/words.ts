/**
 * The Mascotas card's pure side (run: mascotas fase 3, var/plan-mascotas-f3.md
 * section 3): paging, the done line, the foot, what each tap sends, and the
 * who-was-it / who-did-not-eat flow. No hooks and no DOM, so a test drives it.
 * The words are Spanish, as the card is.
 */
import type { MascotasPanelBlock, MascotasPanelRow, MascotasPanelWrite } from '../../api.ts';

/** Rows on a page, at most. */
export const PET_PAGE_ROWS = 5;
/** How long a row offers Deshacer after it was written. */
export const PET_UNDO_MS = 10_000;
/** What the list may spend in the card's 688 px, with the pager and a line below it. */
export const PET_LIST_BUDGET = 480;
/** Row heights as mascotas.css draws them. */
export const PET_ROW_H = { plain: 84, skip: 154, undo: 126 } as const;
export const PET_ERROR = 'No se pudo anotar. Intenta de nuevo.';
export const PET_COCINA = 'Cocina';

export function rowHeight(row: MascotasPanelRow, undoable: boolean): number {
  if (row.done) return undoable ? PET_ROW_H.undo : PET_ROW_H.plain;
  return row.skip_pets && row.skip_pets.length > 1 ? PET_ROW_H.skip : PET_ROW_H.plain;
}

/** The pages: up to PET_PAGE_ROWS rows each, and never more than the list's height budget. */
export function paginate(rows: readonly MascotasPanelRow[], undoable: ReadonlySet<string> = new Set()): MascotasPanelRow[][] {
  const pages: MascotasPanelRow[][] = [];
  let page: MascotasPanelRow[] = [];
  let used = 0;
  for (const row of rows) {
    const h = rowHeight(row, undoable.has(row.key));
    if (page.length > 0 && (page.length >= PET_PAGE_ROWS || used + h > PET_LIST_BUDGET)) { pages.push(page); page = []; used = 0; }
    page.push(row);
    used += h;
  }
  if (page.length > 0) pages.push(page);
  return pages;
}

/** The pager's next page, wrapping round; a page that no longer exists is the last. */
export function nextPage(page: number, pages: number): number {
  if (pages <= 1) return 0;
  return (Math.min(page, pages - 1) + 1) % pages;
}
export function clampPage(page: number, pages: number): number {
  return Math.max(0, Math.min(page, Math.max(0, pages - 1)));
}

/** "+3 más · pág. 1 de 2": the pager's two parts (what is not on this page, and where we are). */
export function pagerWords(pages: MascotasPanelRow[][], page: number): { more: string; where: string } | null {
  if (pages.length <= 1) return null;
  const at = clampPage(page, pages.length);
  const shown = pages[at]?.length ?? 0;
  const total = pages.reduce((n, p) => n + p.length, 0);
  return { more: `+${total - shown} más`, where: `pág. ${at + 1} de ${pages.length}` };
}

/** "8:03 p. m." from a stamp, in the device's own clock; a stamp that is not a time comes back as it is. */
export function clockWords(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}

/** "Nati · 8:03 p. m." (a tick is drawn before it); no person is the kitchen. */
export function doneWords(row: MascotasPanelRow): string {
  if (!row.done) return '';
  return `${row.done.by_name ?? PET_COCINA} · ${clockWords(row.done.at)}`;
}

const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** "sáb 12 dic" from a house day (YYYY-MM-DD). */
export function dayLine(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${DAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export type PetFoot =
  | { kind: 'empty'; text: string }
  | { kind: 'done'; text: string }
  | { kind: 'pending'; text: string };
export const PET_ALL_DONE = 'Todo listo por hoy 🐾';
/** The foot's line when the pager is not there to take its place. */
export function footWords(rows: readonly MascotasPanelRow[]): PetFoot {
  if (rows.length === 0) return { kind: 'empty', text: PET_ALL_DONE };
  const pending = rows.filter((r) => !r.done).length;
  if (pending === 0) return { kind: 'done', text: PET_ALL_DONE };
  return { kind: 'pending', text: `Faltan ${pending} de ${rows.length} · toca el botón de cada fila` };
}

/** "⚠ Sin comer: Pelusa, Nala": what was chosen on the sheet, or what the saved meal carries. */
export function skippedWords(names: readonly string[]): string {
  return names.length === 0 ? '' : `⚠ Sin comer: ${names.join(', ')}`;
}

/** A row may offer "¿Alguien no comió?" only while it is a pending meal of a species with several pets. */
export function canSkip(row: MascotasPanelRow): boolean {
  return row.kind === 'meal' && !row.done && (row.skip_pets?.length ?? 0) > 1;
}

/** What a tap on a row POSTs; `by` null is the kitchen. A row that lacks what its kind needs is not sent. */
export function writeFor(row: MascotasPanelRow, by: string | null, skipped: readonly string[] = [], undo = false): MascotasPanelWrite | null {
  const tail = undo ? '/undo' : '';
  if (row.kind === 'walk' && row.pet_id && row.slot) {
    return { path: `walk${tail}` as 'walk', body: undo ? { pet_id: row.pet_id, slot: row.slot } : { pet_id: row.pet_id, slot: row.slot, by } };
  }
  if (row.kind === 'meal' && row.species && row.slot) {
    if (undo) return { path: 'meal/undo', body: { species: row.species, slot: row.slot } };
    return { path: 'meal', body: { species: row.species, slot: row.slot, by, ...(skipped.length ? { skipped: [...skipped] } : {}) } };
  }
  if (row.kind === 'dose' && row.med_id && row.time) {
    return { path: `dose${tail}` as 'dose', body: undo ? { med_id: row.med_id, time: row.time } : { med_id: row.med_id, time: row.time, by } };
  }
  return null;
}

/** The chooser and the sheet: one at a time, over the card's body. */
export type PetFlow =
  | { kind: 'idle' }
  | { kind: 'who'; key: string }
  | { kind: 'skip'; key: string };
export type PetFlowEvent =
  | { type: 'ask'; key: string }
  | { type: 'open-skip'; key: string }
  | { type: 'close' };
export function flowStep(flow: PetFlow, event: PetFlowEvent): PetFlow {
  if (event.type === 'ask') return { kind: 'who', key: event.key };
  if (event.type === 'open-skip') return { kind: 'skip', key: event.key };
  return flow.kind === 'idle' ? flow : { kind: 'idle' };
}

/** Toggle one pet on the "no comió" sheet. */
export function toggleSkip(skipped: readonly string[], id: string): string[] {
  return skipped.includes(id) ? skipped.filter((x) => x !== id) : [...skipped, id];
}

/** The names of the chosen pets, in the row's own order. */
export function skippedNames(row: MascotasPanelRow, skipped: readonly string[]): string[] {
  return (row.skip_pets ?? []).filter((p) => skipped.includes(p.id)).map((p) => p.name);
}

/** The face on a chooser button: the person's emoji, else the first letter of the name. */
export function faceMark(person: MascotasPanelBlock['people'][number]): string {
  return person.emoji?.trim() || Array.from(person.name.trim())[0]?.toUpperCase() || '?';
}

/**
 * While a row is in its undo window it stays where it was before the write: the server sorts done rows to the
 * end, which would carry it to another page and hide its Deshacer. `pins` maps a row key to the index it had.
 * The other rows keep the server's order and fill the places the pins leave.
 */
export function pinRows(rows: readonly MascotasPanelRow[], pins: Readonly<Record<string, number>>): MascotasPanelRow[] {
  const pinned = rows.filter((r) => r.key in pins).sort((a, b) => pins[a.key]! - pins[b.key]!);
  if (pinned.length === 0) return [...rows];
  const out = rows.filter((r) => !(r.key in pins));
  for (const row of pinned) out.splice(Math.min(pins[row.key]!, out.length), 0, row);
  return out;
}
