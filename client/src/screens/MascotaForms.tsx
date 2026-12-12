import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type {
  MascotaApptInput,
  MascotaApptKind,
  MascotaCareInput,
  MascotaCareKind,
  MascotaEvery,
  MascotaMedInput,
  MascotaPet,
  MascotaPetInput,
  MascotaSpecies,
} from '../api.ts';
import { APPT_KIND_LABEL, CARE_KIND_LABEL, EVERY_LABEL, SPECIES_LABEL, localDay } from '../mascotas-format.ts';

type PetChoice = { id: string; name: string };

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`mas-field${wide ? ' mas-field-wide' : ''}`}>
      <span>{label}{hint ? <small>{hint}</small> : null}</span>
      {children}
    </label>
  );
}

/** The frame every form wears: a cream card, a title, the server's error, and the two buttons. */
function FormFrame({
  title, busy, error, submitLabel, onCancel, onSubmit, children,
}: {
  title: string; busy: boolean; error: string | null; submitLabel: string;
  onCancel: () => void; onSubmit: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Focusing the first field also brings the form into view on a long page.
    ref.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')?.focus();
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) onSubmit();
  }
  return (
    <form ref={ref} className="mas-sheet mas-form" onSubmit={submit} aria-label={title}>
      <h3 className="mas-form-title">{title}</h3>
      <div className="mas-form-grid">{children}</div>
      {error ? <p className="mas-form-error" role="alert">{error}</p> : null}
      <div className="mas-form-actions">
        <button className="mas-btn" type="submit" disabled={busy}>{busy ? 'Guardando…' : submitLabel}</button>
        <button className="mas-btn mas-ghost" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

function PetSelect({ pets, value, onChange }: { pets: PetChoice[]; value: string; onChange: (id: string) => void }) {
  return (
    <Field label="Mascota">
      <select className="mas-input" value={value} required onChange={(e) => onChange(e.currentTarget.value)}>
        {pets.map((pet) => <option value={pet.id} key={pet.id}>{pet.name}</option>)}
      </select>
    </Field>
  );
}

// ── Mascota ────────────────────────────────────────────────────────────────

/** The text boxes of the pet form turned into the body the server takes. `edit` sends nulls to clear a field. */
export function petBody(
  v: {
    name: string; species: MascotaSpecies; breed: string; emoji: string; birthday: string; sex: string; neutered: string;
    chip: string; allergies: string; vet: string; weight: string; notes: string; walks: string; walker: string;
  },
  edit: boolean,
): MascotaPetInput {
  const body: MascotaPetInput = {
    name: v.name.trim(),
    species: v.species,
    breed: v.breed.trim(),
    emoji: v.emoji.trim(),
    chip: v.chip.trim(),
    allergies: v.allergies.trim(),
    vet: v.vet.trim(),
    notes: v.notes.trim(),
    walks_per_day: Number(v.walks) as 0 | 1 | 2,
  };
  const weight = v.weight.trim().replace(',', '.');
  const optional: Partial<MascotaPetInput> = {
    birthday: v.birthday.trim() || null,
    sex: v.sex === 'macho' || v.sex === 'hembra' ? v.sex : null,
    neutered: v.neutered === 'si' ? true : v.neutered === 'no' ? false : null,
    weight_kg: weight && Number.isFinite(Number(weight)) ? Number(weight) : null,
    walker_id: Number(v.walks) > 0 && v.walker ? v.walker : null,
  };
  for (const [key, value] of Object.entries(optional)) {
    if (edit || value !== null) (body as Record<string, unknown>)[key] = value;
  }
  return body;
}

export function PetForm({
  pet, people, busy, error, onSubmit, onCancel,
}: {
  pet?: MascotaPet;
  people: { id: string; name: string }[];
  busy: boolean;
  error: string | null;
  onSubmit: (input: MascotaPetInput) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(() => ({
    name: pet?.name ?? '',
    species: (pet?.species ?? 'gato') as MascotaSpecies,
    breed: pet?.breed ?? '',
    emoji: pet?.emoji ?? '',
    birthday: pet?.birthday ?? '',
    sex: pet?.sex ?? '',
    neutered: pet?.neutered === true ? 'si' : pet?.neutered === false ? 'no' : '',
    chip: pet?.chip ?? '',
    allergies: pet?.allergies ?? '',
    vet: pet?.vet ?? '',
    weight: pet?.weight_kg === null || pet?.weight_kg === undefined ? '' : String(pet.weight_kg),
    notes: pet?.notes ?? '',
    walks: String(pet?.walks_per_day ?? 0),
    walker: pet?.walker_id ?? '',
  }));
  const set = <K extends keyof typeof v>(key: K, value: (typeof v)[K]) => setV((prev) => ({ ...prev, [key]: value }));
  return (
    <FormFrame
      title={pet ? `Editar ficha de ${pet.name}` : 'Agregar mascota'}
      busy={busy}
      error={error}
      submitLabel={pet ? 'Guardar cambios' : 'Agregar mascota'}
      onCancel={onCancel}
      onSubmit={() => onSubmit(petBody(v, pet !== undefined))}
    >
      <Field label="Nombre">
        <input className="mas-input" type="text" value={v.name} required maxLength={80} autoComplete="off" onChange={(e) => set('name', e.currentTarget.value)} />
      </Field>
      <Field label="Especie">
        <select className="mas-input" value={v.species} onChange={(e) => set('species', e.currentTarget.value as MascotaSpecies)}>
          {(['perro', 'gato', 'otro'] as const).map((s) => <option value={s} key={s}>{SPECIES_LABEL[s]}</option>)}
        </select>
      </Field>
      <Field label="Raza" hint="opcional">
        <input className="mas-input" type="text" value={v.breed} autoComplete="off" onChange={(e) => set('breed', e.currentTarget.value)} />
      </Field>
      <Field label="Emoji" hint="opcional">
        <input className="mas-input" type="text" value={v.emoji} maxLength={8} autoComplete="off" onChange={(e) => set('emoji', e.currentTarget.value)} />
      </Field>
      <Field label="Nacimiento" hint="2020, 2020-05 o 2020-05-14">
        <input className="mas-input" type="text" inputMode="numeric" value={v.birthday} autoComplete="off" onChange={(e) => set('birthday', e.currentTarget.value)} />
      </Field>
      <Field label="Sexo">
        <select className="mas-input" value={v.sex} onChange={(e) => set('sex', e.currentTarget.value)}>
          <option value="">No se sabe</option>
          <option value="macho">Macho</option>
          <option value="hembra">Hembra</option>
        </select>
      </Field>
      <Field label="Castrado">
        <select className="mas-input" value={v.neutered} onChange={(e) => set('neutered', e.currentTarget.value)}>
          <option value="">No se sabe</option>
          <option value="si">Sí</option>
          <option value="no">No</option>
        </select>
      </Field>
      <Field label="Peso (kg)">
        <input className="mas-input" type="text" inputMode="decimal" value={v.weight} autoComplete="off" onChange={(e) => set('weight', e.currentTarget.value)} />
      </Field>
      <Field label="Chip">
        <input className="mas-input" type="text" value={v.chip} autoComplete="off" onChange={(e) => set('chip', e.currentTarget.value)} />
      </Field>
      <Field label="Alergias">
        <input className="mas-input" type="text" value={v.allergies} autoComplete="off" onChange={(e) => set('allergies', e.currentTarget.value)} />
      </Field>
      <Field label="Vet de cabecera" wide>
        <input className="mas-input" type="text" value={v.vet} autoComplete="off" onChange={(e) => set('vet', e.currentTarget.value)} />
      </Field>
      <Field label="Paseos al día">
        <select className="mas-input" value={v.walks} onChange={(e) => set('walks', e.currentTarget.value)}>
          <option value="0">Sin paseos</option>
          <option value="1">Uno (mañana)</option>
          <option value="2">Dos (mañana y noche)</option>
        </select>
      </Field>
      {v.walks !== '0' ? (
        <Field label="Quién lo pasea">
          <select className="mas-input" value={v.walker} onChange={(e) => set('walker', e.currentTarget.value)}>
            <option value="">Nadie en particular</option>
            {people.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}
          </select>
        </Field>
      ) : null}
      <Field label="Notas" hint="opcional" wide>
        <textarea className="mas-input mas-textarea" value={v.notes} rows={3} onChange={(e) => set('notes', e.currentTarget.value)} />
      </Field>
    </FormFrame>
  );
}

// ── Medicamento ────────────────────────────────────────────────────────────

export function MedForm({
  pets, petId, busy, error, onSubmit, onCancel,
}: {
  pets: PetChoice[]; petId?: string; busy: boolean; error: string | null;
  onSubmit: (input: MascotaMedInput) => void; onCancel: () => void;
}) {
  const [pet, setPet] = useState(petId ?? pets[0]?.id ?? '');
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [every, setEvery] = useState<MascotaEvery>('diaria');
  const [times, setTimes] = useState<string[]>(['08:00']);
  const [start, setStart] = useState(() => localDay());
  const [end, setEnd] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <FormFrame
      title="Agregar medicamento"
      busy={busy}
      error={error}
      submitLabel="Agregar medicamento"
      onCancel={onCancel}
      onSubmit={() => onSubmit({
        pet_id: pet,
        name: name.trim(),
        dose: dose.trim(),
        every,
        times: times.filter(Boolean),
        start_day: start || undefined,
        end_day: every === 'unica' || !end ? undefined : end,
        notes: notes.trim(),
      })}
    >
      {petId ? null : <PetSelect pets={pets} value={pet} onChange={setPet} />}
      <Field label="Medicamento">
        <input className="mas-input" type="text" value={name} required maxLength={80} autoComplete="off" onChange={(e) => setName(e.currentTarget.value)} />
      </Field>
      <Field label="Dosis" hint="opcional">
        <input className="mas-input" type="text" value={dose} autoComplete="off" onChange={(e) => setDose(e.currentTarget.value)} />
      </Field>
      <Field label="Frecuencia">
        <select className="mas-input" value={every} onChange={(e) => setEvery(e.currentTarget.value as MascotaEvery)}>
          {(['diaria', 'semanal', 'mensual', 'unica'] as const).map((k) => <option value={k} key={k}>{EVERY_LABEL[k]}</option>)}
        </select>
      </Field>
      <fieldset className="mas-field mas-field-wide mas-times">
        <legend>Horas del día <small>sin hora, se puede dar en cualquier momento</small></legend>
        {times.map((time, index) => (
          <div className="mas-time-row" key={index}>
            <input
              className="mas-input"
              type="time"
              value={time}
              aria-label={`Hora ${index + 1}`}
              onChange={(e) => { const value = e.currentTarget.value; setTimes((prev) => prev.map((t, i) => (i === index ? value : t))); }}
            />
            <button className="mas-btn mas-ghost mas-sm" type="button" onClick={() => setTimes((prev) => prev.filter((_, i) => i !== index))}>
              Quitar
            </button>
          </div>
        ))}
        <button className="mas-btn mas-ghost mas-sm mas-add-time" type="button" onClick={() => setTimes((prev) => [...prev, ''])}>
          + Agregar hora
        </button>
      </fieldset>
      <Field label={every === 'unica' ? 'Día' : 'Empieza'}>
        <input className="mas-input" type="date" value={start} required onChange={(e) => setStart(e.currentTarget.value)} />
      </Field>
      {every === 'unica' ? null : (
        <Field label="Termina" hint="opcional">
          <input className="mas-input" type="date" value={end} min={start} onChange={(e) => setEnd(e.currentTarget.value)} />
        </Field>
      )}
      <Field label="Notas" hint="opcional" wide>
        <input className="mas-input" type="text" value={notes} autoComplete="off" onChange={(e) => setNotes(e.currentTarget.value)} />
      </Field>
    </FormFrame>
  );
}

// ── Vacuna / desparasitación ──────────────────────────────────────────────

export function CareForm({
  pets, petId, busy, error, onSubmit, onCancel,
}: {
  pets: PetChoice[]; petId?: string; busy: boolean; error: string | null;
  onSubmit: (input: MascotaCareInput) => void; onCancel: () => void;
}) {
  const [pet, setPet] = useState(petId ?? pets[0]?.id ?? '');
  const [kind, setKind] = useState<MascotaCareKind>('vacuna');
  const [name, setName] = useState('');
  const [given, setGiven] = useState(() => localDay());
  const [next, setNext] = useState('');
  const [place, setPlace] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <FormFrame
      title="Agregar vacuna o desparasitación"
      busy={busy}
      error={error}
      submitLabel="Guardar"
      onCancel={onCancel}
      onSubmit={() => onSubmit({
        pet_id: pet,
        kind,
        name: name.trim(),
        given_day: given,
        next_day: next || undefined,
        place: place.trim(),
        notes: notes.trim(),
      })}
    >
      {petId ? null : <PetSelect pets={pets} value={pet} onChange={setPet} />}
      <Field label="Tipo">
        <select className="mas-input" value={kind} onChange={(e) => setKind(e.currentTarget.value as MascotaCareKind)}>
          {(['vacuna', 'desparasitacion_interna', 'desparasitacion_externa'] as const).map((k) => <option value={k} key={k}>{CARE_KIND_LABEL[k]}</option>)}
        </select>
      </Field>
      <Field label="Nombre" hint="Antirrábica, Triple felina…">
        <input className="mas-input" type="text" value={name} required maxLength={80} autoComplete="off" onChange={(e) => setName(e.currentTarget.value)} />
      </Field>
      <Field label="Aplicada el">
        <input className="mas-input" type="date" value={given} required onChange={(e) => setGiven(e.currentTarget.value)} />
      </Field>
      <Field label="Próxima dosis" hint="opcional">
        <input className="mas-input" type="date" value={next} min={given} onChange={(e) => setNext(e.currentTarget.value)} />
      </Field>
      <Field label="Dónde" hint="opcional">
        <input className="mas-input" type="text" value={place} autoComplete="off" onChange={(e) => setPlace(e.currentTarget.value)} />
      </Field>
      <Field label="Notas" hint="opcional">
        <input className="mas-input" type="text" value={notes} autoComplete="off" onChange={(e) => setNotes(e.currentTarget.value)} />
      </Field>
    </FormFrame>
  );
}

// ── Cita ──────────────────────────────────────────────────────────────────

export function ApptForm({
  pets, petId, busy, error, onSubmit, onCancel,
}: {
  pets: PetChoice[]; petId?: string; busy: boolean; error: string | null;
  onSubmit: (input: MascotaApptInput) => void; onCancel: () => void;
}) {
  const [pet, setPet] = useState(petId ?? pets[0]?.id ?? '');
  const [kind, setKind] = useState<MascotaApptKind>('vet');
  const [day, setDay] = useState(() => localDay());
  const [time, setTime] = useState('');
  const [place, setPlace] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <FormFrame
      title="Nueva cita"
      busy={busy}
      error={error}
      submitLabel="Agendar cita"
      onCancel={onCancel}
      onSubmit={() => onSubmit({
        pet_id: pet,
        kind,
        day,
        time: time || undefined,
        place: place.trim(),
        reason: reason.trim(),
        notes: notes.trim(),
      })}
    >
      {petId ? null : <PetSelect pets={pets} value={pet} onChange={setPet} />}
      <Field label="Tipo de cita">
        <select className="mas-input" value={kind} onChange={(e) => setKind(e.currentTarget.value as MascotaApptKind)}>
          {(['vet', 'groomer', 'otro'] as const).map((k) => <option value={k} key={k}>{APPT_KIND_LABEL[k]}</option>)}
        </select>
      </Field>
      <Field label="Día">
        <input className="mas-input" type="date" value={day} required onChange={(e) => setDay(e.currentTarget.value)} />
      </Field>
      <Field label="Hora" hint="opcional">
        <input className="mas-input" type="time" value={time} onChange={(e) => setTime(e.currentTarget.value)} />
      </Field>
      <Field label="Dónde" hint="opcional">
        <input className="mas-input" type="text" value={place} autoComplete="off" onChange={(e) => setPlace(e.currentTarget.value)} />
      </Field>
      <Field label="Motivo" hint="vacunas, baño y corte…" wide>
        <input className="mas-input" type="text" value={reason} autoComplete="off" onChange={(e) => setReason(e.currentTarget.value)} />
      </Field>
      <Field label="Notas" hint="opcional" wide>
        <input className="mas-input" type="text" value={notes} autoComplete="off" onChange={(e) => setNotes(e.currentTarget.value)} />
      </Field>
    </FormFrame>
  );
}
