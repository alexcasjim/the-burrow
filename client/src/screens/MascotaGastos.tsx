import type { ReactNode } from 'react';
import type { MascotaApptKind, MascotaExpense, MascotaExpenseInput, MascotaMonth, MascotaPet } from '../api.ts';
import { Icon } from '../icons.tsx';
import { APPT_KIND_LABEL } from '../mascotas-format.ts';
import {
  deltaWords,
  expenseCategory,
  formatCrc,
  formatDayShort,
  monthLabel,
  monthName,
  shiftMonth,
} from '../mascotas-numbers.ts';
import { CostForm, ExpenseForm } from './MascotaFormsF2.tsx';
import { Confirm } from './MascotaParts.tsx';

/** The question after a cita is marked Hecha. `ask` shows the form; the other two say what happened. */
export type CostPrompt = {
  apptId: string;
  petId: string;
  petName: string;
  kind: MascotaApptKind;
  phase: 'ask' | 'saved' | 'skipped';
  amount: number | null;
};

export function CostPromptCard({
  prompt, busy, error, onSave, onSkip,
}: { prompt: CostPrompt; busy: boolean; error: string | null; onSave: (amount: number) => void; onSkip: () => void }) {
  const heading = `Cita hecha · ${APPT_KIND_LABEL[prompt.kind]} — ${prompt.petName}.`;
  return (
    <div className="mas-sheet mas-costcard">
      {prompt.phase === 'ask' ? (
        <CostForm heading={heading} busy={busy} error={error} onSubmit={onSave} onCancel={onSkip} />
      ) : prompt.phase === 'saved' ? (
        <div className="mas-okline" role="status"><Icon name="check" className="mas-ico" />Gasto de {formatCrc(prompt.amount ?? 0)} guardado en {APPT_KIND_LABEL[prompt.kind]} — {prompt.petName}.</div>
      ) : (
        <div className="mas-okline" role="status"><Icon name="clock" className="mas-ico" />Sin problema. Lo puedes anotar después con “+ Gasto”.</div>
      )}
    </div>
  );
}

function Bars({ rows }: { rows: { key: string; label: ReactNode; total: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <div className="mas-bars">
      {rows.map((row) => (
        <div className="mas-brow" key={row.key}>
          <div className="mas-blbl">{row.label}</div>
          <div className="mas-meter" aria-hidden="true"><i style={{ width: `${row.total ? Math.max(2, (row.total / max) * 100) : 0}%` }} /></div>
          <div className="mas-bamt">{formatCrc(row.total)}</div>
        </div>
      ))}
    </div>
  );
}

function CategoryLabel({ id }: { id: MascotaExpense['category'] }) {
  const c = expenseCategory(id);
  return <span className="mas-catc"><Icon name={c.icon} className="mas-ico" />{c.label}</span>;
}

function PetLabel({ petId, name, pets }: { petId: string | null; name: string; pets: Pick<MascotaPet, 'id' | 'emoji' | 'species'>[] }) {
  if (petId === null) return <span className="mas-catc"><Icon name="home" className="mas-ico" />{name}</span>;
  const emoji = pets.find((p) => p.id === petId)?.emoji.trim();
  return <span className="mas-catc">{emoji ? <span aria-hidden="true">{emoji}</span> : <Icon name="paw" className="mas-ico" />}{name}</span>;
}

/** One list of gastos: a table on the desk, stacked cards on the phone. */
export function ExpenseTable({
  items, withPet, today, pets, busy, confirming, onAsk, onDelete,
}: {
  items: MascotaExpense[]; withPet: boolean; today: string; pets: Pick<MascotaPet, 'id' | 'emoji' | 'species'>[];
  busy: boolean; confirming: string | null; onAsk: (what: string | null) => void; onDelete: (id: string) => void;
}) {
  return (
    <div className="mas-tablewrap">
      <table>
        <thead>
          <tr>
            <th>Fecha</th><th>Categoría</th>{withPet ? <th>Mascota</th> : null}<th>Nota</th><th className="mas-amt">Monto</th>
            <th><span className="mas-vh">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id}>
              <td data-label="Fecha">{formatDayShort(e.day, today)}</td>
              <td data-label="Categoría"><CategoryLabel id={e.category} /></td>
              {withPet ? <td data-label="Mascota"><PetLabel petId={e.pet_id} name={e.pet_name ?? 'De la casa'} pets={pets} /></td> : null}
              <td data-label="Nota">{e.note || '—'}{e.source !== 'manual' ? <small>{e.source === 'cita' ? 'De una cita' : 'De una compra'}</small> : null}</td>
              <td data-label="Monto" className="mas-amt">{formatCrc(e.amount_crc)}</td>
              <td className="mas-td-actions">
                <Confirm
                  id={`expense:${e.id}`}
                  confirming={confirming}
                  busy={busy}
                  label="Eliminar"
                  question={`¿Eliminar el gasto de ${formatCrc(e.amount_crc)}?`}
                  onAsk={onAsk}
                  onConfirm={() => onDelete(e.id)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type GastosSectionProps = {
  month: MascotaMonth | null;
  monthError: string | null;
  currentMonth: string;
  today: string;
  pets: MascotaPet[];
  busy: boolean;
  saving: boolean;
  formOpen: boolean;
  formError: string | null;
  confirming: string | null;
  costPrompt: CostPrompt | null;
  onMonth: (month: string | null) => void;
  onOpenForm: (open: boolean) => void;
  onSubmit: (input: MascotaExpenseInput) => void;
  onAsk: (what: string | null) => void;
  onDelete: (id: string) => void;
  onCostSave: (amount: number) => void;
  onCostSkip: () => void;
};

/** The portal's "Gastos": month nav and total, the two bar charts, and the month's list. */
export function GastosSection(props: GastosSectionProps) {
  const { month, monthError, currentMonth, today, pets, busy, saving, formOpen, formError } = props;
  const prompt = props.costPrompt ? (
    <CostPromptCard prompt={props.costPrompt} busy={saving} error={formError} onSave={props.onCostSave} onSkip={props.onCostSkip} />
  ) : null;
  if (!month) {
    return (
      <>
        {prompt}
        {monthError ? (
          <div className="mas-sheet mas-status-card" role="alert">
            <p>{monthError}</p>
            <button className="mas-btn" type="button" onClick={() => props.onMonth(null)}>Intentar de nuevo</button>
          </div>
        ) : (
          <p className="mas-loading" role="status">Buscando los gastos…</p>
        )}
      </>
    );
  }
  const delta = deltaWords(month.delta_pct);
  const isCurrent = month.month >= currentMonth;
  const compare = month.prev_total <= 0 || delta === null
    ? <span className="mas-cmp"><Icon name="clock" className="mas-ico" />Sin datos de {monthName(month.prev_month)} para comparar</span>
    : (
      <span className="mas-cmp">
        <Icon name={(month.delta_pct ?? 0) <= 0 ? 'down' : 'up'} className="mas-ico" />
        vs {monthName(month.prev_month)}: {formatCrc(month.prev_total)} ({delta})
      </span>
    );
  return (
    <>
      {prompt}
      <div className="mas-sheet">
        <div className="mas-mhead">
          <button className="mas-iconbtn" type="button" aria-label="Mes anterior" onClick={() => props.onMonth(shiftMonth(month.month, -1))}><Icon name="chevl" className="mas-ico" /></button>
          <h3>{monthLabel(month.month)}</h3>
          <button
            className="mas-iconbtn"
            type="button"
            disabled={isCurrent}
            aria-label={isCurrent ? 'Mes siguiente (este es el mes actual)' : 'Mes siguiente'}
            onClick={() => props.onMonth(shiftMonth(month.month, 1) === currentMonth ? null : shiftMonth(month.month, 1))}
          ><Icon name="chev" className="mas-ico" /></button>
        </div>
        <div className="mas-total"><span className="mas-big">{formatCrc(month.total)}</span>{compare}</div>
      </div>
      {month.items.length > 0 ? (
        <div className="mas-two mas-bars-two">
          <div className="mas-sheet">
            <div className="mas-sub">Por categoría</div>
            <Bars rows={month.by_category.map((c) => ({ key: c.category, total: c.total, label: <CategoryLabel id={c.category} /> }))} />
          </div>
          <div className="mas-sheet">
            <div className="mas-sub">Por mascota</div>
            <Bars rows={month.by_pet.map((p) => ({ key: p.pet_id ?? 'casa', total: p.total, label: <PetLabel petId={p.pet_id} name={p.name} pets={pets} /> }))} />
          </div>
        </div>
      ) : null}
      <div className="mas-sheet">
        <div className="mas-lhead">
          <span>Gastos de {monthName(month.month)}</span>
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => props.onOpenForm(true)}><Icon name="plus" className="mas-ico" /> Gasto</button>
        </div>
        {formOpen ? <ExpenseForm pets={pets} petId={null} busy={saving} error={formError} onSubmit={props.onSubmit} onCancel={() => props.onOpenForm(false)} /> : null}
        {month.items.length === 0 ? (
          <div className="mas-empty"><Icon name="wallet" className="mas-ico mas-ico-lg" /><div>Sin gastos este mes. Usa “+ Gasto” para anotar el primero.</div></div>
        ) : (
          <ExpenseTable items={month.items} withPet today={today} pets={pets} busy={busy} confirming={props.confirming} onAsk={props.onAsk} onDelete={props.onDelete} />
        )}
      </div>
    </>
  );
}

/** The ficha's "Gastos" tab: this year, this month, and this mascota's own list. */
export function PetGastos({
  petName, petId, expenses, totals, today, busy, saving, formOpen, formError, confirming, onOpenForm, onSubmit, onAsk, onDelete,
}: {
  petName: string; petId: string; expenses: MascotaExpense[]; totals: { month: number; year: number }; today: string;
  busy: boolean; saving: boolean; formOpen: boolean; formError: string | null; confirming: string | null;
  onOpenForm: (open: boolean) => void; onSubmit: (input: MascotaExpenseInput) => void; onAsk: (what: string | null) => void; onDelete: (id: string) => void;
}) {
  const year = today.slice(0, 4);
  return (
    <>
      <div className="mas-sheet">
        <div className="mas-tiles">
          <div className="mas-tile"><b>Este año · {year}</b><div className="mas-big">{formatCrc(totals.year)}</div></div>
          <div className="mas-tile"><b>Este mes · {monthName(today.slice(0, 7))}</b><div className="mas-big">{formatCrc(totals.month)}</div></div>
        </div>
      </div>
      <div className="mas-sheet">
        <div className="mas-lhead">
          <span>Gastos de {petName}</span>
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => onOpenForm(true)}><Icon name="plus" className="mas-ico" /> Gasto</button>
        </div>
        {formOpen ? <ExpenseForm pets={[{ id: petId, name: petName }]} petId={petId} busy={saving} error={formError} onSubmit={onSubmit} onCancel={() => onOpenForm(false)} /> : null}
        {expenses.length === 0 ? (
          <div className="mas-empty"><Icon name="wallet" className="mas-ico mas-ico-lg" /><div>Sin gastos todavía. Usa “+ Gasto” para anotar el primero de {petName}.</div></div>
        ) : (
          <ExpenseTable items={expenses} withPet={false} today={today} pets={[]} busy={busy} confirming={confirming} onAsk={onAsk} onDelete={onDelete} />
        )}
      </div>
    </>
  );
}
