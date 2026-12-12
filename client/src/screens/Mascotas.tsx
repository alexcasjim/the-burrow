import { useEffect, useRef, useState } from 'react';
import {
  api,
  isRefusal,
  type MascotaApptInput,
  type MascotaApptStatus,
  type MascotaMeal,
  type MascotaPet,
  type MascotaPetInput,
  type MascotaSlot,
  type MascotaSpecies,
  type MascotasState,
  type Person,
} from '../api.ts';
import { Icon } from '../icons.tsx';
import { kept } from '../kept.ts';
import { placeNotice } from '../notice.ts';
import {
  SLOT_LABEL,
  SPECIES_LABEL,
  ageText,
  careBadge,
  formatDay,
  formatTime,
  mealButtonLabel,
  petEmoji,
  petsLede,
  skippedLine,
  speciesLine,
  toggleId,
} from '../mascotas-format.ts';
import { ApptForm, PetForm } from './MascotaForms.tsx';
import { ApptRow, DoneTag, Empty, InnerLink, Row, errorMessage } from './MascotaParts.tsx';

export type PickerState = { open: Record<string, boolean>; skips: Record<string, string[]> };
export type FormKind = 'pet' | 'appt' | null;

export type MascotasActions = {
  walk: (petId: string, slot: MascotaSlot, undo: boolean) => void;
  meal: (species: MascotaSpecies, slot: MascotaSlot, skipped: string[]) => void;
  mealUndo: (species: MascotaSpecies, slot: MascotaSlot) => void;
  dose: (medId: string, time: string, undo: boolean) => void;
  apptStatus: (id: string, status: MascotaApptStatus) => void;
  openForm: (form: FormKind) => void;
  togglePicker: (key: string, initial: string[]) => void;
  toggleSkip: (key: string, petId: string, initial: string[]) => void;
  submitPet: (input: MascotaPetInput) => void;
  submitAppt: (input: MascotaApptInput) => void;
  go: (href: string) => void;
};

export type MascotasViewProps = {
  state: MascotasState;
  pending: string | null;
  notice: string | null;
  form: FormKind;
  formError: string | null;
  picker: PickerState;
  actions: MascotasActions;
};

const mealKey = (meal: Pick<MascotaMeal, 'species' | 'slot'>) => `meal:${meal.species}:${meal.slot}`;

function Pendientes({ state, pending, picker, actions }: Pick<MascotasViewProps, 'state' | 'pending' | 'picker' | 'actions'>) {
  const busy = pending !== null;
  const { walks, meals, doses, pets } = state;
  if (pets.length === 0) {
    return (
      <Empty icon="paw">
        Todavía no hay mascotas en The Burrow. Cuando agreguen a la primera, aquí van a ver los paseos, las comidas y las medicinas del día.
      </Empty>
    );
  }
  if (walks.length + meals.length + doses.length === 0) {
    return <Empty icon="check">Hoy no hay paseos, comidas ni medicinas por anotar.</Empty>;
  }
  return (
    <div className="mas-sheet">
      {walks.length > 0 ? (
        <>
          <div className="mas-sub"><Icon name="leash" className="mas-ico" /> Paseos</div>
          {walks.map((walk) => (
            <Row
              key={`${walk.pet_id}:${walk.slot}`}
              icon="leash"
              done={walk.done !== null}
              title={`Paseo de ${walk.pet_name} · ${SLOT_LABEL[walk.slot]}`}
              meta={walk.done ? 'Hecho' : `Pendiente${walk.walker_name ? ` · asignado a ${walk.walker_name}` : ''}`}
              aside={walk.done ? (
                <span className="mas-aside-group">
                  <DoneTag done={walk.done} />
                  <button className="mas-link" type="button" disabled={busy} onClick={() => actions.walk(walk.pet_id, walk.slot, true)}>Deshacer</button>
                </span>
              ) : (
                <button className="mas-btn" type="button" disabled={busy} onClick={() => actions.walk(walk.pet_id, walk.slot, false)}>Ya lo saqué</button>
              )}
            />
          ))}
        </>
      ) : null}
      {meals.length > 0 ? (
        <>
          <div className="mas-sub"><Icon name="bowl" className="mas-ico" /> Comidas</div>
          {meals.map((meal) => {
            const key = mealKey(meal);
            const initial = meal.skipped.map((s) => s.id);
            const marked = picker.skips[key] ?? initial;
            const open = picker.open[key] === true;
            const many = meal.pets.length > 1;
            const names = (meal.done ? meal.skipped.map((s) => s.name) : marked.map((id) => meal.pets.find((p) => p.id === id)?.name ?? '')).filter(Boolean);
            const changed = marked.length !== initial.length || marked.some((id) => !initial.includes(id));
            return (
              <Row
                key={key}
                icon="bowl"
                done={meal.done !== null}
                title={`${meal.label} · ${SLOT_LABEL[meal.slot]}`}
                meta={meal.done ? undefined : 'Pendiente'}
                note={meal.done && names.length > 0 ? skippedLine(names) : undefined}
                aside={meal.done ? (
                  <span className="mas-aside-group">
                    <DoneTag done={meal.done} />
                    <button className="mas-link" type="button" disabled={busy} onClick={() => actions.mealUndo(meal.species, meal.slot)}>Deshacer</button>
                  </span>
                ) : (
                  <button className="mas-btn" type="button" disabled={busy} onClick={() => actions.meal(meal.species, meal.slot, many ? marked : [])}>
                    {mealButtonLabel(meal.pets.length, many ? marked.length : 0)}
                  </button>
                )}
                extra={many ? (
                  <>
                    <div className="mas-picker-toggle">
                      <button className="mas-link" type="button" aria-expanded={open} aria-controls={`${key}:picker`} onClick={() => actions.togglePicker(key, initial)}>
                        {open ? 'Ocultar' : meal.done ? 'Cambiar quién no comió' : '¿Alguien no comió?'}
                      </button>
                    </div>
                    {open ? (
                      <div className="mas-picker" id={`${key}:picker`}>
                        <p>¿Quién no comió? Toca a cada uno; se anota en su ficha.</p>
                        <div className="mas-chips">
                          {meal.pets.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className="mas-chip"
                              aria-pressed={marked.includes(p.id)}
                              disabled={busy}
                              onClick={() => actions.toggleSkip(key, p.id, initial)}
                            >
                              {p.emoji ? `${p.emoji} ` : ''}{p.name}
                            </button>
                          ))}
                        </div>
                        {meal.done ? (
                          <button className="mas-btn mas-sm mas-save" type="button" disabled={busy || !changed} onClick={() => actions.meal(meal.species, meal.slot, marked)}>
                            Guardar
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : null}
              />
            );
          })}
        </>
      ) : null}
      {doses.length > 0 ? (
        <>
          <div className="mas-sub"><Icon name="pill" className="mas-ico" /> Medicamentos de hoy</div>
          {doses.map((dose) => (
            <Row
              key={`${dose.med_id}:${dose.time}`}
              icon="pill"
              done={dose.done !== null}
              title={`${dose.pet_name} — ${[dose.name, dose.dose].filter(Boolean).join(' ')}${dose.time ? ` · ${formatTime(dose.time)}` : ''}`}
              meta={dose.done ? 'Dado' : 'Pendiente'}
              aside={dose.done ? (
                <span className="mas-aside-group">
                  <DoneTag done={dose.done} />
                  <button className="mas-link" type="button" disabled={busy} onClick={() => actions.dose(dose.med_id, dose.time, true)}>Deshacer</button>
                </span>
              ) : (
                <button className="mas-btn" type="button" disabled={busy} onClick={() => actions.dose(dose.med_id, dose.time, false)}>Dado</button>
              )}
            />
          ))}
        </>
      ) : null}
    </div>
  );
}

function PetCard({ pet, today, go }: { pet: MascotaPet; today: string; go: (href: string) => void }) {
  const age = ageText(pet.birthday, today);
  return (
    <InnerLink href={`/mascotas/${encodeURIComponent(pet.id)}`} go={go} className="mas-sheet mas-pet" label={`Abrir la ficha de ${pet.name}`}>
      <span className="mas-pet-top">
        <span className="mas-avatar" aria-hidden="true">{petEmoji(pet)}</span>
        <span>
          <h3>{pet.name}</h3>
          <span className="mas-m">{speciesLine(pet) || SPECIES_LABEL[pet.species]}</span>
          {age ? <span className="mas-m">{age}</span> : null}
        </span>
      </span>
      {pet.alert ? (
        <span className="mas-status"><span className="mas-alertline"><Icon name="flag" className="mas-ico" />{pet.alert}</span></span>
      ) : pet.status_line ? (
        <span className="mas-status"><span className="mas-donetag"><Icon name="check" className="mas-ico" />{pet.status_line}</span></span>
      ) : null}
    </InnerLink>
  );
}

export function MascotasView({ state, pending, notice, form, formError, picker, actions }: MascotasViewProps) {
  const busy = pending !== null;
  const saving = pending === 'form';
  const hasPets = state.pets.length > 0;
  return (
    <main className="mas-page">
      <div className="mas-head">
        <div>
          <h1>Mascotas</h1>
          <p>{petsLede(state.day, state.pets)}</p>
        </div>
        <button className="mas-btn mas-onbg" type="button" disabled={busy} onClick={() => actions.openForm('pet')}>
          <Icon name="plus" className="mas-ico" /> Agregar mascota
        </button>
      </div>
      {notice ? <p ref={(el) => placeNotice(el)} className="mas-notice page-notice" role="status">{notice}</p> : null}

      {form === 'pet' ? (
        <section className="mas-region">
          <PetForm people={state.people} busy={saving} error={formError} onSubmit={actions.submitPet} onCancel={() => actions.openForm(null)} />
        </section>
      ) : null}

      <section className="mas-region" aria-labelledby="mas-pendientes">
        <h2 className="mas-region-title" id="mas-pendientes">Pendientes de hoy</h2>
        <Pendientes state={state} pending={pending} picker={picker} actions={actions} />
      </section>

      <section className="mas-region" aria-labelledby="mas-nuestras">
        <h2 className="mas-region-title" id="mas-nuestras">Nuestras mascotas</h2>
        {hasPets ? (
          <div className="mas-grid">
            {state.pets.map((pet) => <PetCard pet={pet} today={state.day} go={actions.go} key={pet.id} />)}
            <div className="mas-sheet mas-pet mas-add">
              <button className="mas-btn mas-ghost" type="button" disabled={busy} onClick={() => actions.openForm('pet')}>
                <Icon name="plus" className="mas-ico" /> Agregar mascota
              </button>
            </div>
          </div>
        ) : (
          <div className="mas-sheet mas-pet mas-add mas-add-empty">
            <div>
              <Icon name="paw" className="mas-ico mas-ico-lg" />
              <p>Aquí aparecerán sus mascotas. Empiecen con la primera.</p>
              <button className="mas-btn" type="button" disabled={busy} onClick={() => actions.openForm('pet')}>
                <Icon name="plus" className="mas-ico" /> Agregar mascota
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="mas-two mas-region">
        <section aria-labelledby="mas-citas">
          <h2 className="mas-region-title" id="mas-citas">Próximas citas</h2>
          {form === 'appt' ? (
            <ApptForm pets={state.pets} busy={saving} error={formError} onSubmit={actions.submitAppt} onCancel={() => actions.openForm(null)} />
          ) : null}
          {state.appts.length === 0 ? (
            <Empty icon="cal">No hay citas a la vista. Cuando programen una visita al vet o al groomer, aparece aquí.</Empty>
          ) : (
            <div className="mas-sheet">
              {state.appts.map((appt) => <ApptRow appt={appt} busy={busy} onStatus={actions.apptStatus} key={appt.id} />)}
            </div>
          )}
          {hasPets && form !== 'appt' ? (
            <div className="mas-after">
              <button className="mas-btn mas-ghost" type="button" disabled={busy} onClick={() => actions.openForm('appt')}>
                <Icon name="plus" className="mas-ico" /> Nueva cita
              </button>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="mas-salud">
          <h2 className="mas-region-title" id="mas-salud">Salud próxima</h2>
          {state.care.length === 0 ? (
            <Empty icon="syringe">Sin vacunas ni desparasitaciones registradas. Se llenará con las fichas de cada mascota.</Empty>
          ) : (
            <div className="mas-sheet">
              {state.care.map((care) => {
                const badge = careBadge(care.state, state.day, care.next_day);
                return (
                  <Row
                    key={care.id}
                    icon={care.kind === 'vacuna' ? 'syringe' : 'pill'}
                    title={`${care.pet_name} — ${care.name}`}
                    meta={care.next_day ? `Próxima dosis: ${formatDay(care.next_day)}` : undefined}
                    aside={care.state === 'overdue'
                      ? <span className="mas-badge mas-badge-alert"><Icon name="flag" className="mas-ico" /> {badge}</span>
                      : <span className="mas-m">{badge}</span>}
                  />
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export function MascotasUnavailable({ loaded, notice, onRetry }: { loaded: boolean; notice: string | null; onRetry: () => void }) {
  return (
    <main className="mas-page">
      <div className="mas-head"><div><h1>Mascotas</h1></div></div>
      {loaded ? (
        <section className="mas-sheet mas-status-card" role="alert">
          <p>{notice ?? 'No se pudo abrir Mascotas.'}</p>
          <button className="mas-btn" type="button" onClick={onRetry}>Intentar de nuevo</button>
        </section>
      ) : (
        <p className="mas-loading" role="status">Buscando a las mascotas…</p>
      )}
    </main>
  );
}

export function Mascotas({ me: _me, go }: { me: Person; go: (href: string) => void }) {
  const [state, setState] = useState<MascotasState | null>(() => kept(() => api.mascotasState()) ?? null);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<FormKind>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerState>({ open: {}, skips: {} });
  const mounted = useRef(true);
  const reads = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /** Reads the page. The newest read wins, so an old answer never lands over a newer one. */
  async function read(): Promise<boolean> {
    const n = ++reads.current;
    try {
      const next = await api.mascotasState();
      if (!mounted.current || n !== reads.current) return true;
      setState(next);
      return true;
    } catch (error) {
      if (!mounted.current || n !== reads.current) return false;
      if (isRefusal(error)) setState(null);
      setNotice(errorMessage(error));
      return false;
    } finally {
      if (mounted.current) setLoaded(true);
    }
  }

  useEffect(() => { void read(); }, []);

  /** One save at a time. A failure says so in plain words; a save is followed by a fresh read. Returns the error text or null. */
  async function run(key: string, action: () => Promise<unknown>, report: 'notice' | 'form' = 'notice'): Promise<string | null> {
    if (pending !== null) return 'ocupado';
    setPending(key);
    setNotice(null);
    setFormError(null);
    try {
      await action();
    } catch (error) {
      const message = errorMessage(error);
      if (mounted.current) {
        if (report === 'form') setFormError(message); else setNotice(message);
        setPending(null);
      }
      return message;
    }
    await read();
    if (mounted.current) setPending(null);
    return null;
  }

  const day = state?.day;
  const actions: MascotasActions = {
    walk: (petId, slot, undo) => void run(`walk:${petId}:${slot}`, () => (undo ? api.mascotaWalkUndo(petId, slot, day) : api.mascotaWalk(petId, slot, day))),
    meal: (species, slot, skipped) => void run(`meal:${species}:${slot}`, () => api.mascotaMeal(species, slot, skipped, day)).then((failed) => {
      if (failed === null) setPicker((p) => ({ open: { ...p.open, [`meal:${species}:${slot}`]: false }, skips: { ...p.skips, [`meal:${species}:${slot}`]: [] } }));
    }),
    mealUndo: (species, slot) => void run(`meal:${species}:${slot}`, () => api.mascotaMealUndo(species, slot, day)),
    dose: (medId, time, undo) => void run(`dose:${medId}:${time}`, () => (undo ? api.mascotaDoseUndo(medId, time, day) : api.mascotaDose(medId, time, day))),
    apptStatus: (id, status) => void run(`appt:${id}`, () => api.updateMascotaAppt(id, { status })),
    openForm: (next) => { setForm(next); setFormError(null); },
    togglePicker: (key, initial) => setPicker((p) => ({ open: { ...p.open, [key]: !p.open[key] }, skips: { ...p.skips, [key]: p.skips[key] ?? initial } })),
    toggleSkip: (key, petId, initial) => setPicker((p) => ({ ...p, skips: { ...p.skips, [key]: toggleId(p.skips[key] ?? initial, petId) } })),
    submitPet: (input) => void run('form', () => api.createMascota(input), 'form').then((failed) => {
      if (failed === null) setForm(null);
    }),
    submitAppt: (input) => void run('form', () => api.createMascotaAppt(input), 'form').then((failed) => {
      if (failed === null) setForm(null);
    }),
    go,
  };

  if (!state) {
    return <MascotasUnavailable loaded={loaded} notice={notice} onRetry={() => { setLoaded(false); setNotice(null); void read(); }} />;
  }
  return <MascotasView state={state} pending={pending} notice={notice} form={form} formError={formError} picker={picker} actions={actions} />;
}
