import { useEffect, useRef, useState } from 'react';
import type { MascotaWeight } from '../api.ts';
import { Icon } from '../icons.tsx';
import { formatDayYear } from '../mascotas-format.ts';
import { chartModel, formatDayShort, formatKg, formatNumberKg, weightChange, weightStep } from '../mascotas-numbers.ts';
import { WeightForm } from './MascotaFormsF2.tsx';
import { Confirm } from './MascotaParts.tsx';

const INITIAL_WIDTH = 720;
const SHOWN = 6;

/**
 * The weight line chart, drawn at the width its box really has: a named ResizeObserver re-reads clientWidth, so the
 * text is never scaled up or down with the picture. The svg is only a picture (pointer-events: none); the numbers
 * are all in the pesadas list under it.
 */
export function WeightChart({ weights, petName }: { weights: MascotaWeight[]; petName: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(INITIAL_WIDTH);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const weightChartObserver = new ResizeObserver(measure);
    weightChartObserver.observe(el);
    return () => weightChartObserver.disconnect();
  }, []);
  const model = chartModel(weights, width);
  const newest = weights.at(-1);
  return (
    <div className="mas-chart-wrap" ref={box}>
      {model && newest ? (
        <svg
          className="mas-chart-svg"
          width={model.width}
          height={model.height}
          viewBox={`0 0 ${model.width} ${model.height}`}
          role="img"
          aria-label={`Peso de ${petName} en kilos: ${weights.length} ${weights.length === 1 ? 'pesada' : 'pesadas'}, la última ${formatKg(newest.kg)}`}
        >
          {model.yTicks.map((t) => (
            <g key={`y${t.y}`}>
              <line className="mas-gl" x1={model.left} x2={model.right} y1={t.y} y2={t.y} />
              <text x={model.left - 8} y={t.y + 4} textAnchor="end">{t.text}</text>
            </g>
          ))}
          <text className="mas-unit" x={model.left - 8} y={model.top - 14} textAnchor="end">kg</text>
          <line className="mas-ax" x1={model.left} x2={model.right} y1={model.bottom} y2={model.bottom} />
          {model.xTicks.map((t) => (
            <g key={`x${t.x}`}>
              <text x={t.x} y={model.bottom + 16} textAnchor="middle">{t.text}</text>
              {t.year ? <text className="mas-yr" x={t.x} y={model.bottom + 31} textAnchor="middle">{t.year}</text> : null}
            </g>
          ))}
          <path className="mas-ln" d={model.path} />
          {model.points.map((p) => (
            <g key={p.id}>
              <circle className={`mas-pt${p.last ? ' mas-last' : ''}`} cx={p.x} cy={p.y} r={p.last ? 7 : 4.5} />
              {p.label ? <text className={`mas-val${p.last ? ' mas-last' : ''}`} x={p.label.x} y={p.label.y} textAnchor="middle">{p.label.text}</text> : null}
            </g>
          ))}
        </svg>
      ) : null}
    </div>
  );
}

export function PesoTab({
  petName, weights, alert, today, busy, saving, formOpen, formError, confirming, onOpenForm, onSubmit, onAsk, onDelete,
}: {
  petName: string; weights: MascotaWeight[]; alert: string | null; today: string;
  busy: boolean; saving: boolean; formOpen: boolean; formError: string | null; confirming: string | null;
  onOpenForm: (open: boolean) => void; onSubmit: (input: { kg: number; day: string }) => void;
  onAsk: (what: string | null) => void; onDelete: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const sorted = [...weights].sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? -1 : 1));
  const form = formOpen ? <WeightForm petName={petName} busy={saving} error={formError} onSubmit={onSubmit} onCancel={() => onOpenForm(false)} /> : null;
  if (sorted.length === 0) {
    return (
      <div className="mas-sheet">
        <div className="mas-pesohead">
          <span className="mas-when">Peso de {petName}</span>
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => onOpenForm(true)}><Icon name="plus" className="mas-ico" /> Registrar peso</button>
        </div>
        {form}
        <div className="mas-empty"><Icon name="scale" className="mas-ico mas-ico-lg" /><div>Sin pesadas todavía. Registren la primera para ver cómo va {petName} mes a mes.</div></div>
      </div>
    );
  }
  const last = sorted.at(-1)!;
  const prev = sorted.at(-2);
  const change = prev ? weightChange(prev.kg, last.kg) : null;
  const rows = [...sorted].reverse();
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <>
      {alert ? (
        <div className="mas-sheet mas-banner-wrap"><div className="mas-banner" role="status"><Icon name="flag" className="mas-ico" /> {alert}</div></div>
      ) : null}
      <div className="mas-sheet">
        <div className="mas-pesohead">
          <span className="mas-big">{formatKg(last.kg)}</span>
          <span className="mas-when">· {formatDayShort(last.day, today)}</span>
          {change ? (
            <span className={`mas-badge${alert && change.down ? ' mas-badge-alert' : ' mas-badge-up'}`}>
              {change.same ? null : <Icon name={change.down ? 'down' : 'up'} className="mas-ico" />}{change.text}
            </span>
          ) : null}
          <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={() => onOpenForm(true)}><Icon name="plus" className="mas-ico" /> Registrar peso</button>
        </div>
        <WeightChart weights={sorted} petName={petName} />
        {form}
      </div>
      <h2 className="mas-region-title mas-after-title">Pesadas</h2>
      <div className="mas-sheet">
        <div className="mas-tablewrap">
          <table>
            <thead><tr><th>Fecha</th><th>Peso</th><th>Cambio</th><th>Pesó</th><th><span className="mas-vh">Acciones</span></th></tr></thead>
            <tbody>
              {shown.map((w) => {
                const before = sorted[sorted.indexOf(w) - 1];
                const step = weightStep(before ? before.kg : null, w.kg);
                return (
                  <tr key={w.id}>
                    <td data-label="Fecha">{formatDayYear(w.day)}</td>
                    <td data-label="Peso">{formatKg(w.kg)}</td>
                    <td data-label="Cambio">
                      {step === null ? '—' : step.same ? 'Igual' : <span className="mas-catc"><Icon name={step.down ? 'down' : 'up'} className="mas-ico" />{step.text}</span>}
                    </td>
                    <td data-label="Pesó">{w.by_name ?? '—'}</td>
                    <td className="mas-td-actions">
                      <Confirm
                        id={`weight:${w.id}`}
                        confirming={confirming}
                        busy={busy}
                        label="Eliminar"
                        question={`¿Eliminar la pesada de ${formatNumberKg(w.kg)} kg?`}
                        onAsk={onAsk}
                        onConfirm={() => onDelete(w.id)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > SHOWN ? (
          <div className="mas-okline"><button className="mas-link" type="button" onClick={() => setAll(!all)}>{all ? `Ver solo las últimas ${SHOWN}` : `Ver las ${rows.length} pesadas`}</button></div>
        ) : null}
      </div>
    </>
  );
}
