import { useEffect, useRef, useState } from 'react';
import {
  api,
  isRefusal,
  type MascotaApptInput,
  type MascotaApptStatus,
  type MascotaExpenseInput,
  type MascotaMonth,
  type MascotaPet,
  type MascotaPetInput,
  type MascotaSlot,
  type MascotaSpecies,
  type MascotaSupplyInput,
  type MascotasState,
  type Person,
} from '../api.ts';
import { Icon } from '../icons.tsx';
import { kept } from '../kept.ts';
import { placeNotice } from '../notice.ts';
import {
  SPECIES_LABEL,
  ageText,
  careBadge,
  formatDay,
  petEmoji,
  petsLede,
  speciesLine,
  toggleId,
} from '../mascotas-format.ts';
import { apptExpenseCategory, formatCrc } from '../mascotas-numbers.ts';
import { ApptForm, PetForm } from './MascotaForms.tsx';
import { GastosSection, type CostPrompt } from './MascotaGastos.tsx';
import { Inventario } from './MascotaInventario.tsx';
import { Pendientes } from './MascotaPendientes.tsx';
import { ApptRow, Empty, InnerLink, Row, errorMessage } from './MascotaParts.tsx';

export type PickerState = { open: Record<string, boolean>; skips: Record<string, string[]> };
export type FormKind = 'pet' | 'appt' | 'supply' | 'expense' | null;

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
  submitSupply: (input: MascotaSupplyInput) => void;
  buy: (id: string | null) => void;
  supplyOpen: (id: string) => void;
  supplyUse: (id: string) => void;
  supplyBought: (id: string, input: { units: number; price_crc?: number }) => void;
  archiveSupply: (id: string) => void;
  /** null = the current month. */
  setMonth: (month: string | null) => void;
  submitExpense: (input: MascotaExpenseInput) => void;
  deleteExpense: (id: string) => void;
  confirm: (what: string | null) => void;
  costSave: (amount: number) => void;
  costSkip: () => void;
  go: (href: string) => void;
};

export type MascotasViewProps = {
  state: MascotasState;
  pending: string | null;
  notice: string | null;
  form: FormKind;
  formError: string | null;
  picker: PickerState;
  /** The month of gastos on show (null while it loads), and why it could not be read. */
  month: MascotaMonth | null;
  monthError: string | null;
  /** The product whose "Compré" form is open. */
  buying: string | null;
  confirming: string | null;
  costPrompt: CostPrompt | null;
  actions: MascotasActions;
};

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

export function MascotasView({ state, pending, notice, form, formError, picker, month, monthError, buying, confirming, costPrompt, actions }: MascotasViewProps) {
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

      <section className="mas-region" aria-labelledby="mas-inventario">
        <div className="mas-region-head">
          <h2 className="mas-region-title" id="mas-inventario">Inventario</h2>
          <button className="mas-btn mas-onbg mas-sm" type="button" disabled={busy} onClick={() => actions.openForm('supply')}>
            <Icon name="plus" className="mas-ico" /> Producto
          </button>
        </div>
        <Inventario
          supplies={state.supplies}
          pets={state.pets.map((p) => ({ id: p.id, name: p.name }))}
          today={state.day}
          busy={busy}
          saving={saving}
          formOpen={form === 'supply'}
          buying={buying}
          formError={formError}
          confirming={confirming}
          onOpenForm={(open) => actions.openForm(open ? 'supply' : null)}
          onBuy={actions.buy}
          onSubmit={actions.submitSupply}
          onOpenUnit={actions.supplyOpen}
          onUse={actions.supplyUse}
          onBought={actions.supplyBought}
          onAsk={actions.confirm}
          onArchive={actions.archiveSupply}
        />
      </section>

      <section className="mas-region" aria-labelledby="mas-gastos">
        <h2 className="mas-region-title" id="mas-gastos">Gastos</h2>
        <GastosSection
          month={month}
          monthError={monthError}
          currentMonth={state.day.slice(0, 7)}
          today={state.day}
          pets={state.pets}
          busy={busy}
          saving={saving}
          formOpen={form === 'expense'}
          formError={formError}
          confirming={confirming}
          costPrompt={costPrompt}
          onMonth={actions.setMonth}
          onOpenForm={(open) => actions.openForm(open ? 'expense' : null)}
          onSubmit={actions.submitExpense}
          onAsk={actions.confirm}
          onDelete={actions.deleteExpense}
          onCostSave={actions.costSave}
          onCostSkip={actions.costSkip}
        />
      </section>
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
  const [month, setMonthData] = useState<MascotaMonth | null>(null);
  const [monthError, setMonthError] = useState<string | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [costPrompt, setCostPrompt] = useState<CostPrompt | null>(null);
  const mounted = useRef(true);
  const reads = useRef(0);
  const monthWanted = useRef<string | null>(null);
  const monthReads = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /** Reads the month of gastos on show (null = this month). Newest read wins. */
  async function readMonth(): Promise<void> {
    const n = ++monthReads.current;
    try {
      const next = await api.mascotaExpenses(monthWanted.current ?? undefined);
      if (!mounted.current || n !== monthReads.current) return;
      setMonthData(next);
      setMonthError(null);
    } catch (error) {
      if (!mounted.current || n !== monthReads.current) return;
      setMonthError(errorMessage(error));
    }
  }

  /** Reads the page. The newest read wins, so an old answer never lands over a newer one. */
  async function read(): Promise<boolean> {
    const n = ++reads.current;
    void readMonth();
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
    setConfirming(null);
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
    apptStatus: (id, status) => {
      const appt = state?.appts.find((a) => a.id === id);
      void run(`appt:${id}`, () => api.updateMascotaAppt(id, { status })).then((failed) => {
        if (failed === null && status === 'hecha' && appt && mounted.current) {
          setCostPrompt({ apptId: id, petId: appt.pet_id, petName: appt.pet_name, kind: appt.kind, phase: 'ask', amount: null });
        }
      });
    },
    openForm: (next) => { setForm(next); setFormError(null); setBuying(null); },
    togglePicker: (key, initial) => setPicker((p) => ({ open: { ...p.open, [key]: !p.open[key] }, skips: { ...p.skips, [key]: p.skips[key] ?? initial } })),
    toggleSkip: (key, petId, initial) => setPicker((p) => ({ ...p, skips: { ...p.skips, [key]: toggleId(p.skips[key] ?? initial, petId) } })),
    submitPet: (input) => void run('form', () => api.createMascota(input), 'form').then((failed) => {
      if (failed === null) setForm(null);
    }),
    submitAppt: (input) => void run('form', () => api.createMascotaAppt(input), 'form').then((failed) => {
      if (failed === null) setForm(null);
    }),
    submitSupply: (input) => void run('form', () => api.createMascotaSupply(input), 'form').then((failed) => {
      if (failed === null && mounted.current) setForm(null);
    }),
    buy: (id) => { setBuying(id); setFormError(null); setForm(null); },
    supplyOpen: (id) => void run(`supply:${id}`, () => api.openMascotaSupply(id, day)),
    supplyUse: (id) => void run(`supply:${id}`, () => api.useMascotaSupply(id, day)),
    supplyBought: (id, input) => void run('form', async () => {
      const result = await api.boughtMascotaSupply(id, { ...input, day });
      if (mounted.current) {
        setNotice(result.expense ? `Compra anotada. Gasto de ${formatCrc(result.expense.amount_crc)} guardado.` : 'Compra anotada.');
      }
    }, 'form').then((failed) => {
      if (failed === null && mounted.current) setBuying(null);
    }),
    archiveSupply: (id) => void run(`supply:${id}`, () => api.archiveMascotaSupply(id)),
    setMonth: (next) => { monthWanted.current = next; void readMonth(); },
    submitExpense: (input) => void run('form', () => api.createMascotaExpense(input), 'form').then((failed) => {
      if (failed === null && mounted.current) setForm(null);
    }),
    deleteExpense: (id) => void run(`expense:${id}`, () => api.deleteMascotaExpense(id)),
    confirm: setConfirming,
    costSave: (amount) => {
      const prompt = costPrompt;
      if (!prompt) return;
      void run('form', () => api.createMascotaExpense({
        amount_crc: amount, category: apptExpenseCategory(prompt.kind), pet_id: prompt.petId, source: 'cita', source_id: prompt.apptId,
      }), 'form').then((failed) => {
        if (failed === null && mounted.current) setCostPrompt({ ...prompt, phase: 'saved', amount });
      });
    },
    costSkip: () => setCostPrompt((p) => (p ? { ...p, phase: 'skipped' } : p)),
    go,
  };

  if (!state) {
    return <MascotasUnavailable loaded={loaded} notice={notice} onRetry={() => { setLoaded(false); setNotice(null); void read(); }} />;
  }
  return (
    <MascotasView
      state={state}
      pending={pending}
      notice={notice}
      form={form}
      formError={formError}
      picker={picker}
      month={month}
      monthError={monthError}
      buying={buying}
      confirming={confirming}
      costPrompt={costPrompt}
      actions={actions}
    />
  );
}
