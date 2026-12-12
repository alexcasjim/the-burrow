import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type {
  MascotaExpenseCategory,
  MascotaExpenseInput,
  MascotaSpecies,
  MascotaSupply,
  MascotaSupplyCategory,
  MascotaSupplyInput,
  MascotaSupplyMode,
} from '../api.ts';
import { Icon } from '../icons.tsx';
import { localDay } from '../mascotas-format.ts';
import { EXPENSE_CATEGORIES, SUPPLY_CATEGORIES, parseCrc, parseKg, pluralUnit } from '../mascotas-numbers.ts';
import { Field } from './MascotaForms.tsx';

type PetChoice = { id: string; name: string };

/** The frame of an inline form: it sits inside a cream sheet, under the row or the heading it belongs to. */
export function InlineFrame({
  title, busy, error, submitLabel, cancelLabel = 'Cancelar', onCancel, onSubmit, children, flat, label,
}: {
  title?: string; busy: boolean; error: string | null; submitLabel: string; cancelLabel?: string; onCancel: () => void; onSubmit: () => void;
  children: ReactNode; flat?: boolean; label: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([type=checkbox]), select, textarea')?.focus();
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) onSubmit();
  }
  return (
    <form ref={ref} className={`mas-fform${flat ? ' mas-fform-flat' : ''}`} onSubmit={submit} aria-label={label}>
      {title ? <h3 className="mas-ftitle">{title}</h3> : null}
      <div className="mas-fgrid">{children}</div>
      {error ? <p className="mas-form-error" role="alert"><Icon name="flag" className="mas-ico" /> <span>{error}</span></p> : null}
      <div className="mas-form-actions">
        <button className="mas-btn" type="submit" disabled={busy}>{busy ? 'Guardando…' : submitLabel}</button>
        <button className="mas-btn mas-ghost" type="button" disabled={busy} onClick={onCancel}>{cancelLabel}</button>
      </div>
    </form>
  );
}

/** A server error wins over the form's own: a failed save is the newest thing to say. */
function useLocalError(serverError: string | null) {
  const [local, setLocal] = useState<string | null>(null);
  return { shown: serverError ?? local, set: setLocal };
}

// ── peso ────────────────────────────────────────────────────────────────────

export function WeightForm({
  petName, busy, error, onSubmit, onCancel,
}: { petName: string; busy: boolean; error: string | null; onSubmit: (input: { kg: number; day: string }) => void; onCancel: () => void }) {
  const [kg, setKg] = useState('');
  const [day, setDay] = useState(() => localDay());
  const err = useLocalError(error);
  return (
    <InlineFrame
      title="Registrar peso"
      label={`Registrar peso de ${petName}`}
      busy={busy}
      error={err.shown}
      submitLabel="Guardar"
      onCancel={onCancel}
      flat
      onSubmit={() => {
        const value = parseKg(kg);
        if (value === null) { err.set('Escribe el peso en kilos, por ejemplo 4,8.'); return; }
        err.set(null);
        onSubmit({ kg: value, day });
      }}
    >
      <Field label="Peso (kg)"><input className="mas-input" type="text" inputMode="decimal" value={kg} placeholder="4,8" autoComplete="off" onChange={(e) => setKg(e.currentTarget.value)} /></Field>
      <Field label="Fecha"><input className="mas-input" type="date" value={day} max={localDay()} required onChange={(e) => setDay(e.currentTarget.value)} /></Field>
    </InlineFrame>
  );
}

// ── gastos ──────────────────────────────────────────────────────────────────

export function ExpenseForm({
  pets, petId, busy, error, onSubmit, onCancel,
}: {
  pets: PetChoice[]; petId: string | null; busy: boolean; error: string | null;
  onSubmit: (input: MascotaExpenseInput) => void; onCancel: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(() => localDay());
  const [category, setCategory] = useState<MascotaExpenseCategory>('vet');
  const [pet, setPet] = useState(petId ?? '');
  const [note, setNote] = useState('');
  const err = useLocalError(error);
  return (
    <InlineFrame
      title="Nuevo gasto"
      label="Nuevo gasto"
      busy={busy}
      error={err.shown}
      submitLabel="Guardar"
      onCancel={onCancel}
      flat
      onSubmit={() => {
        const value = parseCrc(amount);
        if (value === null) { err.set('Escribe cuánto costó, en colones, por ejemplo 12 500.'); return; }
        err.set(null);
        onSubmit({ amount_crc: value, day, category, pet_id: pet || null, note: note.trim(), source: 'manual' });
      }}
    >
      <Field label="Monto (₡)"><input className="mas-input" type="text" inputMode="numeric" value={amount} placeholder="₡ 12 500" autoComplete="off" onChange={(e) => setAmount(e.currentTarget.value)} /></Field>
      <Field label="Fecha"><input className="mas-input" type="date" value={day} max={localDay()} required onChange={(e) => setDay(e.currentTarget.value)} /></Field>
      <Field label="Categoría">
        <select className="mas-input" value={category} onChange={(e) => setCategory(e.currentTarget.value as MascotaExpenseCategory)}>
          {EXPENSE_CATEGORIES.map((c) => <option value={c.id} key={c.id}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="Mascota">
        <select className="mas-input" value={pet} onChange={(e) => setPet(e.currentTarget.value)}>
          {petId === null ? <option value="">De la casa</option> : null}
          {pets.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Nota" hint="opcional" wide><input className="mas-input" type="text" value={note} maxLength={200} placeholder="Ej. Consulta, revisión de oído" autoComplete="off" onChange={(e) => setNote(e.currentTarget.value)} /></Field>
    </InlineFrame>
  );
}

/** "¿Cuánto costó?" after a cita is marked Hecha. */
export function CostForm({
  heading, busy, error, onSubmit, onCancel,
}: { heading: string; busy: boolean; error: string | null; onSubmit: (amount: number) => void; onCancel: () => void }) {
  const [amount, setAmount] = useState('');
  const err = useLocalError(error);
  return (
    <InlineFrame
      label="¿Cuánto costó la cita?"
      busy={busy}
      error={err.shown}
      submitLabel="Guardar gasto"
      cancelLabel="Ahora no"
      onCancel={onCancel}
      flat
      onSubmit={() => {
        const value = parseCrc(amount);
        if (value === null) { err.set('Escribe cuánto costó, en colones, por ejemplo 12 500.'); return; }
        err.set(null);
        onSubmit(value);
      }}
    >
      <p className="mas-ptxt mas-field-wide"><b>{heading}</b> ¿Cuánto costó?</p>
      <Field label="Monto (₡)"><input className="mas-input" type="text" inputMode="numeric" value={amount} placeholder="₡ 0" autoComplete="off" onChange={(e) => setAmount(e.currentTarget.value)} /></Field>
    </InlineFrame>
  );
}

// ── inventario ──────────────────────────────────────────────────────────────

export function SupplyForm({
  pets, busy, error, onSubmit, onCancel,
}: { pets: PetChoice[]; busy: boolean; error: string | null; onSubmit: (input: MascotaSupplyInput) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [para, setPara] = useState('casa');
  const [category, setCategory] = useState<MascotaSupplyCategory>('comida');
  const [mode, setMode] = useState<MascotaSupplyMode>('consumible');
  const [unit, setUnit] = useState('');
  const [days, setDays] = useState('30');
  const [closed, setClosed] = useState('1');
  const [warn, setWarn] = useState('5');
  const [isOpen, setIsOpen] = useState(false);
  const [last, setLast] = useState('');
  const err = useLocalError(error);
  function submit() {
    const unitDays = Number(days.replace(',', '.'));
    const units = Number(closed);
    const warnDays = Number(warn);
    const trimmed = name.trim();
    if (!trimmed) { err.set('Ponle un nombre al producto.'); return; }
    if (!Number.isFinite(unitDays) || unitDays <= 0) { err.set(mode === 'consumible' ? 'Escribe cuántos días dura una unidad.' : 'Escribe cada cuántos días se usa.'); return; }
    if (!Number.isInteger(units) || units < 0) { err.set('Las unidades en casa son un número entero, desde 0.'); return; }
    if (!Number.isInteger(warnDays) || warnDays < 0 || warnDays > 60) { err.set('El aviso va entre 0 y 60 días.'); return; }
    err.set(null);
    const input: MascotaSupplyInput = {
      name: trimmed, category, mode, unit_label: unit.trim() || 'unidad', unit_days: unitDays, units_closed: units, warn_days: warnDays,
    };
    if (para.startsWith('sp:')) input.for_species = para.slice(3) as MascotaSpecies;
    if (para.startsWith('pet:')) input.for_pet_id = para.slice(4);
    if (mode === 'consumible' && isOpen) input.opened_day = localDay();
    if (mode === 'periodico' && last) input.last_used_day = last;
    onSubmit(input);
  }
  const closedLabel = pluralUnit(unit.trim() || 'unidad', 2);
  return (
    <InlineFrame title="Nuevo producto" label="Nuevo producto" busy={busy} error={err.shown} submitLabel="Guardar" onCancel={onCancel} flat onSubmit={submit}>
      <Field label="Nombre" wide><input className="mas-input" type="text" value={name} maxLength={80} placeholder="Ej. Collar antipulgas gatos" autoComplete="off" onChange={(e) => setName(e.currentTarget.value)} /></Field>
      <Field label="Para">
        <select className="mas-input" value={para} onChange={(e) => setPara(e.currentTarget.value)}>
          <option value="casa">Casa (todas)</option>
          <option value="sp:gato">Gatos</option>
          <option value="sp:perro">Perros</option>
          {pets.map((p) => <option value={`pet:${p.id}`} key={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Categoría">
        <select className="mas-input" value={category} onChange={(e) => setCategory(e.currentTarget.value as MascotaSupplyCategory)}>
          {SUPPLY_CATEGORIES.map((c) => <option value={c.id} key={c.id}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="Cómo se gasta">
        <select className="mas-input" value={mode} onChange={(e) => setMode(e.currentTarget.value as MascotaSupplyMode)}>
          <option value="consumible">Se va gastando (croquetas, arena)</option>
          <option value="periodico">Se usa cada cierto tiempo (pipeta)</option>
        </select>
      </Field>
      <Field label="Cómo se llama una unidad" hint="bolsa, frasco, pipeta"><input className="mas-input" type="text" value={unit} maxLength={30} placeholder="unidad" autoComplete="off" onChange={(e) => setUnit(e.currentTarget.value)} /></Field>
      <Field label={mode === 'consumible' ? 'Días que dura una unidad' : 'Días entre un uso y el siguiente'}><input className="mas-input" type="text" inputMode="decimal" value={days} autoComplete="off" onChange={(e) => setDays(e.currentTarget.value)} /></Field>
      <Field label={`${closedLabel.charAt(0).toUpperCase()}${closedLabel.slice(1)} cerradas en casa`}><input className="mas-input" type="number" min={0} step={1} value={closed} inputMode="numeric" onChange={(e) => setClosed(e.currentTarget.value)} /></Field>
      <Field label="Avisar cuando queden (días)"><input className="mas-input" type="number" min={0} max={60} step={1} value={warn} inputMode="numeric" onChange={(e) => setWarn(e.currentTarget.value)} /></Field>
      {mode === 'consumible' ? (
        <label className="mas-check mas-field-wide">
          <input type="checkbox" checked={isOpen} onChange={(e) => setIsOpen(e.currentTarget.checked)} /> Ya hay una abierta, la empecé hoy
        </label>
      ) : (
        <Field label="Último uso" hint="opcional"><input className="mas-input" type="date" value={last} max={localDay()} onChange={(e) => setLast(e.currentTarget.value)} /></Field>
      )}
    </InlineFrame>
  );
}

export function BuyForm({
  supply, busy, error, onSubmit, onCancel,
}: { supply: MascotaSupply; busy: boolean; error: string | null; onSubmit: (input: { units: number; price_crc?: number }) => void; onCancel: () => void }) {
  const [units, setUnits] = useState('1');
  const [price, setPrice] = useState('');
  const err = useLocalError(error);
  return (
    <InlineFrame
      title={`Compré · ${supply.name}`}
      label={`Registrar compra de ${supply.name}`}
      busy={busy}
      error={err.shown}
      submitLabel="Guardar"
      onCancel={onCancel}
      onSubmit={() => {
        const n = Number(units);
        if (!Number.isInteger(n) || n < 1) { err.set('Escribe cuántas unidades compraste, desde 1.'); return; }
        const body: { units: number; price_crc?: number } = { units: n };
        if (price.trim()) {
          const value = parseCrc(price);
          if (value === null) { err.set('El precio va en colones, por ejemplo 19 500. Déjalo vacío si no lo quieres anotar.'); return; }
          body.price_crc = value;
        }
        err.set(null);
        onSubmit(body);
      }}
    >
      <Field label="Unidades"><input className="mas-input" type="number" min={1} step={1} value={units} inputMode="numeric" onChange={(e) => setUnits(e.currentTarget.value)} /></Field>
      <Field label="Precio total (opcional, ₡)"><input className="mas-input" type="text" inputMode="numeric" value={price} placeholder="₡ 19 500" autoComplete="off" onChange={(e) => setPrice(e.currentTarget.value)} /></Field>
    </InlineFrame>
  );
}
