import { useEffect, useRef, useState } from 'react';
import {
  api,
  isRefusal,
  type MascotaApptInput,
  type MascotaApptStatus,
  type MascotaCareInput,
  type MascotaEvent,
  type MascotaExpenseInput,
  type MascotaFichaData,
  type MascotaMedInput,
  type MascotaPetInput,
} from '../api.ts';
import { Icon, type IconName } from '../icons.tsx';
import { kept } from '../kept.ts';
import { placeNotice } from '../notice.ts';
import {
  CARE_KIND_LABEL,
  SLOT_LABEL,
  ageText,
  careBadge,
  formatAt,
  formatDayRelative,
  formatDayYear,
  localDay,
  medSchedule,
  medSpan,
  petEmoji,
  speciesLine,
  walksLabel,
} from '../mascotas-format.ts';
import { apptExpenseCategory, formatKg } from '../mascotas-numbers.ts';
import { ApptForm, CareForm, MedForm, PetForm } from './MascotaForms.tsx';
import { CostPromptCard, PetGastos, type CostPrompt } from './MascotaGastos.tsx';
import { ApptRow, Confirm, Empty, InnerLink, Row, errorMessage } from './MascotaParts.tsx';
import { PesoTab } from './MascotaPeso.tsx';

export type FichaTab = 'resumen' | 'meds' | 'vacunas' | 'citas' | 'comidas' | 'peso' | 'gastos';
export type FichaForm = 'pet' | 'med' | 'care' | 'appt' | 'peso' | 'gasto' | null;

const TABS: readonly [FichaTab, string][] = [
  ['resumen', 'Resumen'],
  ['meds', 'Medicamentos'],
  ['vacunas', 'Vacunas y desparasitación'],
  ['citas', 'Citas'],
  ['comidas', 'Comidas'],
  ['peso', 'Peso'],
  ['gastos', 'Gastos'],
];

const EVENT_ICON: Record<MascotaEvent['kind'], IconName> = {
  walk: 'leash', meal_skip: 'bowl', meal: 'bowl', dose: 'pill', care: 'syringe', appt: 'cal',
};

export type FichaActions = {
  tab: (tab: FichaTab) => void;
  openForm: (form: FichaForm) => void;
  submitPet: (input: MascotaPetInput) => void;
  submitMed: (input: MascotaMedInput) => void;
  submitCare: (input: MascotaCareInput) => void;
  submitAppt: (input: MascotaApptInput) => void;
  apptStatus: (id: string, status: MascotaApptStatus) => void;
  submitWeight: (input: { kg: number; day: string }) => void;
  deleteWeight: (id: string) => void;
  submitExpense: (input: MascotaExpenseInput) => void;
  deleteExpense: (id: string) => void;
  costSave: (amount: number) => void;
  costSkip: () => void;
  confirm: (what: string | null) => void;
  stopMed: (id: string) => void;
  deleteCare: (id: string) => void;
  archive: () => void;
  go: (href: string) => void;
};

export type FichaViewProps = {
  ficha: MascotaFichaData;
  people: { id: string; name: string }[];
  tab: FichaTab;
  form: FichaForm;
  formError: string | null;
  pending: string | null;
  notice: string | null;
  /** The thing the person asked to stop, delete or archive, waiting for a second tap. */
  confirming: string | null;
  costPrompt: CostPrompt | null;
  today: string;
  now: Date;
  actions: FichaActions;
};

function Banner({ text }: { text: string }) {
  return (
    <div className="mas-sheet mas-banner-wrap">
      <div className="mas-banner" role="status"><Icon name="flag" className="mas-ico" /> {text}</div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div><b>{label}</b><span>{value}</span></div>;
}

function Resumen({ ficha, now }: Pick<FichaViewProps, 'ficha' | 'now'>) {
  const { pet, events } = ficha;
  const nothing = events.length === 0 && ficha.meds.length === 0 && ficha.care.length === 0 && ficha.appts.length === 0;
  return (
    <>
      {pet.alert ? <Banner text={pet.alert} /> : null}
      {nothing ? (
        <Empty icon="paw">Todavía no hay nada registrado para {pet.name}. Empiecen con una vacuna, un medicamento o una cita.</Empty>
      ) : (
        <>
          <h2 className="mas-region-title">Últimos eventos</h2>
          {events.length === 0 ? (
            <Empty icon="clock">Aún no hay eventos recientes de {pet.name}.</Empty>
          ) : (
            <div className="mas-sheet">
              {events.map((event, index) => (
                <Row
                  key={`${event.at}:${index}`}
                  icon={EVENT_ICON[event.kind]}
                  title={event.text}
                  meta={[formatAt(event.at, now), event.by_name ? `por ${event.by_name}` : ''].filter(Boolean).join(' · ')}
                />
              ))}
            </div>
          )}
        </>
      )}
      {pet.notes ? <p className="mas-pet-notes"><b>Notas</b> {pet.notes}</p> : null}
    </>
  );
}

function Medicamentos({ ficha, busy, confirming, now, actions }: Pick<FichaViewProps, 'ficha' | 'confirming' | 'now' | 'actions'> & { busy: boolean }) {
  const { pet, meds } = ficha;
  if (meds.length === 0) return <Empty icon="pill">{pet.name} no tiene medicamentos activos. Usa “+ Medicamento” para agregar el primero.</Empty>;
  return (
    <div className="mas-sheet mas-tablewrap">
      <table>
        <thead><tr><th>Medicamento</th><th>Dosis</th><th>Frecuencia</th><th>Última toma</th><th><span className="mas-vh">Acciones</span></th></tr></thead>
        <tbody>
          {meds.map((med) => (
            <tr key={med.id} className={med.active ? undefined : 'mas-row-done'}>
              <td data-label="Medicamento">{med.name}<small>{medSpan(med)}</small></td>
              <td data-label="Dosis">{med.dose || '—'}</td>
              <td data-label="Frecuencia">{medSchedule(med)}</td>
              <td data-label="Última toma">{med.last_given ? (med.last_given.by_name ?? 'Alguien') : '—'}{med.last_given ? <small>{formatAt(med.last_given.at, now)}</small> : null}</td>
              <td className="mas-td-actions">
                {med.active ? (
                  <Confirm id={`stop:${med.id}`} confirming={confirming} busy={busy} label="Detener" question={`¿Detener ${med.name}?`} onAsk={actions.confirm} onConfirm={() => actions.stopMed(med.id)} />
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Vacunas({ ficha, busy, confirming, today, actions }: Pick<FichaViewProps, 'ficha' | 'confirming' | 'today' | 'actions'> & { busy: boolean }) {
  const { pet, care } = ficha;
  if (care.length === 0) return <Empty icon="syringe">Aún no hay vacunas ni desparasitaciones. Usa “+ Vacuna” para registrarlas.</Empty>;
  return (
    <div className="mas-sheet mas-tablewrap">
      <table>
        <thead><tr><th>Tipo</th><th>Aplicada</th><th>Próxima dosis</th><th>Dónde</th><th><span className="mas-vh">Acciones</span></th></tr></thead>
        <tbody>
          {care.map((c) => {
            const badge = careBadge(c.state, today, c.next_day);
            return (
              <tr key={c.id}>
                <td data-label="Tipo">{c.name}<small>{CARE_KIND_LABEL[c.kind]}</small></td>
                <td data-label="Aplicada">{formatDayYear(c.given_day)}</td>
                <td data-label="Próxima dosis" className={c.state === 'overdue' ? 'mas-alert' : undefined}>
                  {c.next_day ? formatDayYear(c.next_day) : '—'}
                  {badge ? <small>{c.state === 'overdue' ? <Icon name="flag" className="mas-ico" /> : null} {badge}</small> : null}
                </td>
                <td data-label="Dónde">{c.place || '—'}</td>
                <td className="mas-td-actions">
                  <Confirm id={`care:${c.id}`} confirming={confirming} busy={busy} label="Eliminar" question={`¿Eliminar ${c.name} de ${pet.name}?`} onAsk={actions.confirm} onConfirm={() => actions.deleteCare(c.id)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Citas({ ficha, busy, actions }: Pick<FichaViewProps, 'ficha' | 'actions'> & { busy: boolean }) {
  if (ficha.appts.length === 0) return <Empty icon="cal">Sin citas todavía. Usa “+ Cita” para agendar el vet o el groomer.</Empty>;
  return (
    <div className="mas-sheet">
      {ficha.appts.map((appt) => <ApptRow appt={appt} busy={busy} onStatus={actions.apptStatus} withPet={false} key={appt.id} />)}
    </div>
  );
}

function Comidas({ ficha, today }: Pick<FichaViewProps, 'ficha' | 'today'>) {
  const { pet, meals } = ficha;
  if (meals.length === 0) return <Empty icon="bowl">Cuando alguien marque una comida, el historial de {pet.name} aparece aquí.</Empty>;
  return (
    <>
      {pet.alert ? <Banner text={pet.alert} /> : null}
      <div className="mas-sheet mas-tablewrap">
        <table>
          <thead><tr><th>Cuándo</th><th>Comida</th><th>Resultado</th></tr></thead>
          <tbody>
            {meals.map((meal) => (
              <tr key={`${meal.day}:${meal.slot}`}>
                <td data-label="Cuándo">{formatDayRelative(meal.day, today)}</td>
                <td data-label="Comida">{SLOT_LABEL[meal.slot]}</td>
                <td data-label="Resultado" className={meal.skipped ? 'mas-alert' : undefined}>
                  {meal.skipped ? <><Icon name="flag" className="mas-ico" /> No comió</> : meal.done ? 'Comió' : 'Sin anotar'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function FichaView({
  ficha, people, tab, form, formError, pending, notice, confirming, costPrompt, today, now, actions,
}: FichaViewProps) {
  const { pet } = ficha;
  const busy = pending !== null;
  const saving = pending === 'form';
  const age = ageText(pet.birthday, today);
  const pets = [{ id: pet.id, name: pet.name }];
  const facts: [string, string][] = [
    ['Castrado', pet.neutered === null ? '' : pet.neutered ? 'Sí' : 'No'],
    ['Sexo', pet.sex ? (pet.sex === 'macho' ? 'Macho' : 'Hembra') : ''],
    ['Chip', pet.chip],
    ['Alergias', pet.allergies],
    ['Vet de cabecera', pet.vet],
    ['Peso', pet.weight_kg === null ? '' : formatKg(pet.weight_kg)],
    ['Paseos', pet.walks_per_day > 0 ? `${walksLabel(pet.walks_per_day)}${pet.walker_name ? ` · ${pet.walker_name}` : ''}` : ''],
  ];
  return (
    <main className="mas-page">
      <InnerLink href="/mascotas" go={actions.go} className="mas-crumb"><Icon name="arrowLeft" className="mas-ico" /> Mascotas</InnerLink>
      {notice ? <p ref={(el) => placeNotice(el)} className="mas-notice page-notice" role="status">{notice}</p> : null}
      <div className="mas-sheet mas-hero">
        <div className="mas-avatar mas-avatar-lg" aria-hidden="true">{petEmoji(pet)}</div>
        <div className="mas-hero-body">
          <h1>{pet.name}</h1>
          <div className="mas-hero-line">{[speciesLine(pet), age].filter(Boolean).join(' · ')}</div>
          <div className="mas-facts">
            {facts.filter(([, value]) => value).map(([label, value]) => <Fact label={label} value={value} key={label} />)}
          </div>
        </div>
        <div className="mas-acts">
          <button className="mas-btn mas-ghost mas-sm" type="button" disabled={busy} onClick={() => actions.openForm('pet')}>Editar ficha</button>
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => actions.openForm('med')}><Icon name="plus" className="mas-ico" /> Medicamento</button>
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => actions.openForm('care')}><Icon name="plus" className="mas-ico" /> Vacuna</button>
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => actions.openForm('appt')}><Icon name="plus" className="mas-ico" /> Cita</button>
        </div>
      </div>

      {form === 'pet' ? <PetForm pet={pet} people={people} busy={saving} error={formError} onSubmit={actions.submitPet} onCancel={() => actions.openForm(null)} /> : null}
      {form === 'med' ? <MedForm pets={pets} petId={pet.id} busy={saving} error={formError} onSubmit={actions.submitMed} onCancel={() => actions.openForm(null)} /> : null}
      {form === 'care' ? <CareForm pets={pets} petId={pet.id} busy={saving} error={formError} onSubmit={actions.submitCare} onCancel={() => actions.openForm(null)} /> : null}
      {form === 'appt' ? <ApptForm pets={pets} petId={pet.id} busy={saving} error={formError} onSubmit={actions.submitAppt} onCancel={() => actions.openForm(null)} /> : null}

      {costPrompt ? (
        <CostPromptCard prompt={costPrompt} busy={saving} error={formError} onSave={actions.costSave} onSkip={actions.costSkip} />
      ) : null}

      <div className="mas-tabs" role="tablist" aria-label={`Ficha de ${pet.name}`}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`mas-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="mas-panel"
            onClick={() => actions.tab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="mas-panel" role="tabpanel" aria-labelledby={`mas-tab-${tab}`}>
        {tab === 'resumen' ? <Resumen ficha={ficha} now={now} /> : null}
        {tab === 'meds' ? <Medicamentos ficha={ficha} busy={busy} confirming={confirming} now={now} actions={actions} /> : null}
        {tab === 'vacunas' ? <Vacunas ficha={ficha} busy={busy} confirming={confirming} today={today} actions={actions} /> : null}
        {tab === 'citas' ? <Citas ficha={ficha} busy={busy} actions={actions} /> : null}
        {tab === 'comidas' ? <Comidas ficha={ficha} today={today} /> : null}
        {tab === 'peso' ? (
          <PesoTab
            petName={pet.name}
            weights={ficha.weights}
            alert={ficha.weight_alert}
            today={today}
            busy={busy}
            saving={saving}
            formOpen={form === 'peso'}
            formError={formError}
            confirming={confirming}
            onOpenForm={(open) => actions.openForm(open ? 'peso' : null)}
            onSubmit={actions.submitWeight}
            onAsk={actions.confirm}
            onDelete={actions.deleteWeight}
          />
        ) : null}
        {tab === 'gastos' ? (
          <PetGastos
            petName={pet.name}
            petId={pet.id}
            expenses={ficha.expenses}
            totals={ficha.expense_totals}
            today={today}
            busy={busy}
            saving={saving}
            formOpen={form === 'gasto'}
            formError={formError}
            confirming={confirming}
            onOpenForm={(open) => actions.openForm(open ? 'gasto' : null)}
            onSubmit={actions.submitExpense}
            onAsk={actions.confirm}
            onDelete={actions.deleteExpense}
          />
        ) : null}
      </div>

      <div className="mas-foot">
        <Confirm id="archive" confirming={confirming} busy={busy} label="Archivar" question={`¿Archivar a ${pet.name}? Deja de aparecer en la lista.`} onAsk={actions.confirm} onConfirm={actions.archive} />
      </div>
    </main>
  );
}

export function MascotaFicha({ id, go }: { id: string; go: (href: string) => void }) {
  const [ficha, setFicha] = useState<MascotaFichaData | null>(() => kept(() => api.mascotaFicha(id)) ?? null);
  const [loaded, setLoaded] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [tab, setTab] = useState<FichaTab>('resumen');
  const [form, setForm] = useState<FichaForm>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [costPrompt, setCostPrompt] = useState<CostPrompt | null>(null);
  const mounted = useRef(true);
  const reads = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function read(): Promise<void> {
    const n = ++reads.current;
    try {
      const next = await api.mascotaFicha(id);
      if (mounted.current && n === reads.current) setFicha(next);
    } catch (error) {
      if (!mounted.current || n !== reads.current) return;
      if (isRefusal(error)) setFicha(null);
      setNotice(errorMessage(error));
    } finally {
      if (mounted.current) setLoaded(true);
    }
  }
  useEffect(() => { void read(); }, [id]);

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

  const saveForm = (action: () => Promise<unknown>) => void run('form', action, 'form').then((failed) => {
    if (failed === null && mounted.current) setForm(null);
  });

  const actions: FichaActions = {
    tab: (next) => {
      setTab(next);
      setForm((f) => (f === 'peso' || f === 'gasto' ? null : f));
      setFormError(null);
    },
    openForm: (next) => {
      setForm(next);
      setFormError(null);
      if (next === 'pet' && people.length === 0) void api.mascotasState().then((s) => { if (mounted.current) setPeople(s.people); }, () => undefined);
    },
    submitPet: (input) => saveForm(() => api.updateMascota(id, input)),
    submitMed: (input) => saveForm(() => api.createMascotaMed(input)),
    submitCare: (input) => saveForm(() => api.createMascotaCare(input)),
    submitAppt: (input) => saveForm(() => api.createMascotaAppt(input)),
    apptStatus: (apptId, status) => {
      const appt = ficha?.appts.find((a) => a.id === apptId);
      void run(`appt:${apptId}`, () => api.updateMascotaAppt(apptId, { status })).then((failed) => {
        if (failed === null && status === 'hecha' && appt && mounted.current) {
          setCostPrompt({ apptId, petId: appt.pet_id, petName: appt.pet_name, kind: appt.kind, phase: 'ask', amount: null });
        }
      });
    },
    submitWeight: (input) => saveForm(() => api.addMascotaWeight(id, input)),
    deleteWeight: (weightId) => void run(`weight:${weightId}`, () => api.deleteMascotaWeight(weightId)),
    submitExpense: (input) => saveForm(() => api.createMascotaExpense(input)),
    deleteExpense: (expenseId) => void run(`expense:${expenseId}`, () => api.deleteMascotaExpense(expenseId)),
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
    confirm: setConfirming,
    stopMed: (medId) => void run(`stop:${medId}`, () => api.stopMascotaMed(medId)),
    deleteCare: (careId) => void run(`care:${careId}`, () => api.deleteMascotaCare(careId)),
    archive: () => void run('archive', () => api.archiveMascota(id)).then((failed) => { if (failed === null) go('/mascotas'); }),
    go,
  };

  if (!ficha) {
    return (
      <main className="mas-page">
        <InnerLink href="/mascotas" go={go} className="mas-crumb"><Icon name="arrowLeft" className="mas-ico" /> Mascotas</InnerLink>
        {loaded ? (
          <section className="mas-sheet mas-status-card" role="alert">
            <p>{notice ?? 'No encontramos a esa mascota.'}</p>
            <button className="mas-btn" type="button" onClick={() => { setLoaded(false); setNotice(null); void read(); }}>Intentar de nuevo</button>
          </section>
        ) : (
          <p className="mas-loading" role="status">Buscando la ficha…</p>
        )}
      </main>
    );
  }
  return (
    <FichaView
      ficha={ficha}
      people={people}
      tab={tab}
      form={form}
      formError={formError}
      pending={pending}
      notice={notice}
      confirming={confirming}
      costPrompt={costPrompt}
      today={localDay()}
      now={new Date()}
      actions={actions}
    />
  );
}
