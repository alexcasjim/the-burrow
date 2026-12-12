import type { MascotaSupply, MascotaSupplyInput } from '../api.ts';
import { Icon } from '../icons.tsx';
import { formatDay } from '../mascotas-format.ts';
import {
  SUPPLY_STATE_ICON,
  supplyFine,
  supplyIcon,
  supplyStateText,
  supplyUnitsLine,
} from '../mascotas-numbers.ts';
import { BuyForm, SupplyForm } from './MascotaFormsF2.tsx';
import { Confirm } from './MascotaParts.tsx';

export type InventarioProps = {
  supplies: MascotaSupply[];
  pets: { id: string; name: string }[];
  today: string;
  busy: boolean;
  saving: boolean;
  formOpen: boolean;
  buying: string | null;
  formError: string | null;
  confirming: string | null;
  onOpenForm: (open: boolean) => void;
  onBuy: (id: string | null) => void;
  onSubmit: (input: MascotaSupplyInput) => void;
  onOpenUnit: (id: string) => void;
  onUse: (id: string) => void;
  onBought: (id: string, input: { units: number; price_crc?: number }) => void;
  onAsk: (what: string | null) => void;
  onArchive: (id: string) => void;
};

function SupplyRow({ supply, props }: { supply: MascotaSupply; props: InventarioProps }) {
  const { busy, buying, today } = props;
  const stateText = supplyStateText(supply);
  const noClosed = supply.units_closed < 1;
  return (
    <>
      <div className="mas-row mas-inv-row">
        <div className="mas-lead"><Icon name={supplyIcon(supply.category)} className="mas-ico" /></div>
        <div className="mas-txt">
          <div className="mas-t">{supply.name}</div>
          <div className="mas-m">{supplyUnitsLine(supply)}</div>
          <div className="mas-invbar">
            <div className={`mas-meter mas-${supply.state}`} role="img" aria-label={stateText}>
              <i style={{ width: `${Math.max(0, Math.min(100, supply.percent))}%` }} />
            </div>
            <span className={`mas-state mas-${supply.state}`}><Icon name={SUPPLY_STATE_ICON[supply.state]} className="mas-ico" />{stateText}</span>
          </div>
          <div className="mas-fine">{supplyFine(supply, today, formatDay)}</div>
        </div>
        <div className="mas-aside">
          <div className="mas-acts2">
            {supply.in_grocery ? <span className="mas-badge"><Icon name="basket" className="mas-ico" /> En la lista de compras</span> : null}
            <div className="mas-btns">
              {supply.mode === 'consumible' ? (
                <button className="mas-btn mas-ghost" type="button" disabled={busy || noClosed} onClick={() => props.onOpenUnit(supply.id)}>Abrí una nueva</button>
              ) : (
                <button className="mas-btn mas-ghost" type="button" disabled={busy} onClick={() => props.onUse(supply.id)}>Usé una</button>
              )}
              <button className="mas-btn" type="button" disabled={busy} aria-expanded={buying === supply.id} onClick={() => props.onBuy(buying === supply.id ? null : supply.id)}>Compré</button>
            </div>
            {supply.mode === 'consumible' && noClosed ? <span className="mas-m mas-fine-note">Sin unidades cerradas en casa</span> : null}
            <Confirm
              id={`supply:${supply.id}`}
              confirming={props.confirming}
              busy={busy}
              label="Quitar"
              question={`¿Quitar ${supply.name} del inventario?`}
              onAsk={props.onAsk}
              onConfirm={() => props.onArchive(supply.id)}
            />
          </div>
        </div>
      </div>
      {buying === supply.id ? (
        <BuyForm supply={supply} busy={props.saving} error={props.formError} onSubmit={(input) => props.onBought(supply.id, input)} onCancel={() => props.onBuy(null)} />
      ) : null}
    </>
  );
}

/** The portal's "Inventario": each product with its bar, state (mark + word) and the buttons that keep it true. */
export function Inventario(props: InventarioProps) {
  const { supplies, pets, saving, formOpen, formError, busy } = props;
  const form = formOpen ? (
    <div className="mas-sheet">
      <SupplyForm pets={pets} busy={saving} error={formError} onSubmit={props.onSubmit} onCancel={() => props.onOpenForm(false)} />
    </div>
  ) : null;
  if (supplies.length === 0) {
    return (
      <>
        {form}
        <div className="mas-sheet mas-empty">
          <Icon name="box" className="mas-ico mas-ico-lg" />
          <div>
            Agrega tu primer producto para saber cuándo comprar.
            <div className="mas-after">
              <button className="mas-btn" type="button" disabled={busy} onClick={() => props.onOpenForm(true)}><Icon name="plus" className="mas-ico" /> Producto</button>
            </div>
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      {form}
      <div className="mas-sheet mas-inv">
        {supplies.map((supply) => <SupplyRow supply={supply} props={props} key={supply.id} />)}
        <div className="mas-legend">
          <span>Cómo se lee:</span>
          <span className="mas-state mas-ok"><Icon name="check" className="mas-ico" /> Bien</span>
          <span className="mas-state mas-poco"><Icon name="flag" className="mas-ico" /> Poco</span>
          <span className="mas-state mas-agotado"><Icon name="close" className="mas-ico" /> Agotado</span>
          <span>· Cuando queda poco se agrega solo a la lista de compras.</span>
        </div>
      </div>
    </>
  );
}
