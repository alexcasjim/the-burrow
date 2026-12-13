import { useEffect, useRef, useState } from 'react';
import { api, type MascotasPanelBlock, type MascotasPanelRow, type MascotasPanelWrite } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import {
  PET_COCINA, PET_ERROR, PET_UNDO_MS, canSkip, clampPage, dayLine, doneWords, faceMark, flowStep, footWords, nextPage, paginate,
  pagerWords, pinRows, skippedNames, skippedWords, toggleSkip, writeFor, type PetFlow,
} from './words.ts';
import './mascotas.css';

type Send = (write: MascotasPanelWrite) => Promise<{ block: MascotasPanelBlock }>;
const SEND: Send = (write) => api.panelMascotasWrite(write);

const Tick = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4 10-10" /></svg>
);

/**
 * MASCOTAS in the tasks box (approved mockup var/mockup-mascotas-pared.html):
 * a household with no task lists carries today's walks, meals and doses here.
 * A row's button asks "¿Quién fue?" (a face for each person, Omitir for the
 * kitchen, Cancelar), writes, and swaps the block for the one the server
 * answers with; Deshacer stays ten seconds. The wall's own next read takes the
 * block back over. `send` is the write; a test hands its own.
 */
export function MascotasCard({ block, send = SEND }: { block: MascotasPanelBlock; send?: Send }) {
  const [local, setLocal] = useState<MascotasPanelBlock | null>(null);
  const [flow, setFlow] = useState<PetFlow>({ kind: 'idle' });
  const [skips, setSkips] = useState<Record<string, string[]>>({});
  const [recent, setRecent] = useState<Record<string, number>>({});
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const timers = useRef(new Map<string, number>());
  // The wall's next read is newer than a local answer: it takes the block back.
  useEffect(() => { setLocal(null); }, [block]);
  useEffect(() => () => { for (const t of timers.current.values()) window.clearTimeout(t); }, []);
  useWallHold(flow.kind !== 'idle' || busy, 'mascotas: someone is choosing', flow);

  const shown = local ?? block;
  // A row in its undo window keeps the place it had, so its Deshacer stays on the page the hand is on.
  const rows = pinRows(shown.rows, recent);
  const pages = paginate(rows, new Set(Object.keys(recent)));
  const at = clampPage(page, pages.length);
  const pager = pagerWords(pages, at);
  const foot = footWords(rows);
  const open = flow.kind === 'idle' ? null : rows.find((r) => r.key === flow.key) ?? null;

  const forget = (key: string) => {
    const t = timers.current.get(key);
    if (t !== undefined) window.clearTimeout(t);
    timers.current.delete(key);
    setRecent((now) => { const { [key]: _gone, ...rest } = now; return rest; });
  };
  const run = async (row: MascotasPanelRow, write: MascotasPanelWrite | null, undo: boolean) => {
    if (!write || busy) return;
    setBusy(true);
    setError('');
    const was = rows.findIndex((r) => r.key === row.key);
    try {
      const answer = await send(write);
      setLocal(answer.block);
      if (undo) forget(row.key);
      else {
        setRecent((now) => ({ ...now, [row.key]: Math.max(0, was) }));
        timers.current.set(row.key, window.setTimeout(() => forget(row.key), PET_UNDO_MS));
        setSkips((now) => { const { [row.key]: _gone, ...rest } = now; return rest; });
      }
    } catch {
      setError(PET_ERROR);
    } finally {
      setBusy(false);
      setFlow((f) => flowStep(f, { type: 'close' }));
    }
  };

  const chosen = open ? skips[open.key] ?? [] : [];
  return (
    <section className="wall-card wall-pets" data-wall-card="tasks" data-card-body="mascotas" aria-label="Mascotas">
      <h2 className="wall-label">Mascotas <em>{dayLine(shown.day)}</em></h2>
      <div className="pet-list">
        {(pages[at] ?? []).map((row) => {
          const note = skippedWords(row.done ? row.skipped_names : skippedNames(row, skips[row.key] ?? []));
          return (
            <div className="pet-row" key={row.key} data-pet-row={row.key} data-done={row.done ? 'true' : 'false'}>
              <div className="pet-who">
                <b>{row.icon} {rowName(row)}</b>
                <span>{rowSub(row)}</span>
                {note ? <span><em>{note}</em></span> : null}
              </div>
              {row.done ? (
                <div className="pet-act">
                  <span className="pet-done"><Tick />{doneWords(row)}</span>
                  {row.key in recent
                    ? <button type="button" className="pet-undo" data-pet-undo={row.key} disabled={busy} onClick={() => void run(row, writeFor(row, null, [], true), true)}>Deshacer</button>
                    : null}
                </div>
              ) : (
                <button type="button" className="pet-btn" data-pet-act={row.key} onClick={() => setFlow(flowStep(flow, { type: 'ask', key: row.key }))}>{row.action}</button>
              )}
              {canSkip(row) ? (
                <button type="button" className="pet-btn-sec" data-pet-skip={row.key} onClick={() => setFlow(flowStep(flow, { type: 'open-skip', key: row.key }))}>
                  <span className="q" aria-hidden="true">?</span>¿Alguien no comió?
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? <p className="pet-foot" role="alert" data-pet-error="true">{error}</p> : null}
      {pager ? (
        <button type="button" className="pet-more" data-pet-more="true" onClick={() => setPage(nextPage(at, pages.length))}>
          {pager.more} <small>· {pager.where}</small>
        </button>
      ) : error ? null : <p className="pet-foot" data-empty={foot.kind === 'pending' ? undefined : 'true'} data-pet-foot={foot.kind}>{foot.text}</p>}
      {open && flow.kind === 'skip' ? (
        <div className="pet-sheet" role="dialog" aria-label="¿Quién no comió?" data-pet-sheet="skip">
          <p className="pet-sheet-title">¿Quién no comió?</p>
          <p className="pet-sheet-sub">Toca a los que dejaron su plato</p>
          <div className="pet-chips">
            {(open.skip_pets ?? []).map((pet) => {
              const on = chosen.includes(pet.id);
              return (
                <button type="button" key={pet.id} className="pet-chip" data-pet-chip={pet.id} aria-pressed={on}
                  onClick={() => setSkips((now) => ({ ...now, [open.key]: toggleSkip(now[open.key] ?? [], pet.id) }))}>
                  <span className="row"><span className="e" aria-hidden="true">{on ? '✓' : pet.emoji}</span>{pet.name}</span>
                  <span className="w">no comió</span>
                </button>
              );
            })}
          </div>
          <div className="pet-sheet-foot">
            <button type="button" className="pet-go" data-pet-skip-done="true" onClick={() => setFlow(flowStep(flow, { type: 'close' }))}>Listo</button>
          </div>
        </div>
      ) : null}
      {open && flow.kind === 'who' ? (
        <div className="pet-sheet" role="dialog" aria-label="¿Quién fue?" data-pet-sheet="who">
          <p className="pet-sheet-title">¿Quién fue?</p>
          <p className="pet-sheet-sub">{open.icon} {open.title}</p>
          <div className="pet-faces" data-many={shown.people.length > 2 ? 'true' : undefined}>
            {shown.people.map((person, i) => (
              <button type="button" key={person.id} className="pet-face" data-pet-who={person.id} data-tone={i % 2} disabled={busy}
                onClick={() => void run(open, writeFor(open, person.id, chosen), false)}>
                <span className="pet-face-mark" aria-hidden="true">{faceMark(person)}</span>
                <b>{person.name}</b>
              </button>
            ))}
          </div>
          <div className="pet-sheet-foot">
            <button type="button" className="pet-ghost" data-pet-who="omitir" disabled={busy} onClick={() => void run(open, writeFor(open, null, chosen), false)}>
              Omitir<small>se anota como {PET_COCINA}</small>
            </button>
            <button type="button" className="pet-ghost pet-ghost-quiet" data-pet-cancel="true" onClick={() => setFlow(flowStep(flow, { type: 'close' }))}>Cancelar</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Row title "Firulais · paseo de la noche" splits at the first " · ": name over words. */
function rowName(row: MascotasPanelRow): string {
  const at = row.title.indexOf(' · ');
  return at < 0 ? row.title : row.title.slice(0, at);
}
function rowSub(row: MascotasPanelRow): string {
  const at = row.title.indexOf(' · ');
  return at < 0 ? '' : row.title.slice(at + 3);
}
