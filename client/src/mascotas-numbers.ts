import type {
  MascotaExpenseCategory,
  MascotaSupply,
  MascotaSupplyCategory,
} from './api.ts';
import { daysBetween, parseDay } from './mascotas-format.ts';
import type { IconName } from './icons.tsx';

/**
 * MASCOTAS, fase 2 — the pure numbers and words of the supplies, the weights and the money (Spanish, Costa Rica).
 * Money is whole colones: `₡12 500` (a narrow no-break space between the thousands). Weights are kilos with a decimal
 * comma: `4,8 kg`. A day is a local YYYY-MM-DD, never a Date. No React in this file.
 */

const THIN = ' ';
const NBSP = ' ';
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;
const MONTHS_LONG = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const;

// ── money and kilos ─────────────────────────────────────────────────────────

/** 12500 to "₡12 500". */
export function formatCrc(amount: number): string {
  const digits = String(Math.abs(Math.round(amount)));
  return `${amount < 0 ? '−' : ''}₡${digits.replace(/\B(?=(\d{3})+(?!\d))/g, THIN)}`;
}

/** What a person typed ("₡ 12 500", "12.500", "12500") to whole colones; null when it is not a positive amount. */
export function parseCrc(text: string): number | null {
  const digits = text.replace(/\D/g, '');
  if (!digits || digits.length > 9) return null;
  const n = Number(digits);
  return n > 0 && n <= 100_000_000 ? n : null;
}

/** 4.8 to "4,8" (one or two decimals, comma). */
export function formatNumberKg(kg: number): string {
  const text = kg.toFixed(2).replace(/0$/, '');
  return text.replace('.', ',');
}

/** 4.8 to "4,8 kg". */
export function formatKg(kg: number): string {
  return `${formatNumberKg(kg)} kg`;
}

/** What a person typed ("4,8", "4.8") to kilos; null when it is not a weight the server will take. */
export function parseKg(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return null;
  const n = Number(clean);
  return n > 0 && n <= 500 ? n : null;
}

/** "−0,7 kg (−13 %)" for the change between two pesadas; "Igual" when nothing moved. */
export function weightChange(prev: number, last: number): { text: string; pct: number; down: boolean; same: boolean } {
  const diff = Math.round((last - prev) * 100) / 100;
  const pct = prev > 0 ? Math.round((Math.abs(diff) / prev) * 100) : 0;
  if (diff === 0) return { text: 'Igual', pct: 0, down: false, same: true };
  const sign = diff < 0 ? '−' : '+';
  return { text: `${sign}${formatNumberKg(Math.abs(diff))} kg (${sign}${pct}${NBSP}%)`, pct, down: diff < 0, same: false };
}

/** "−0,7 kg" / "+0,2 kg" / "Igual" for one row of the pesadas list. */
export function weightStep(prev: number | null, kg: number): { text: string; down: boolean; same: boolean } | null {
  if (prev === null) return null;
  const diff = Math.round((kg - prev) * 100) / 100;
  if (diff === 0) return { text: 'Igual', down: false, same: true };
  return { text: `${diff < 0 ? '−' : '+'}${formatNumberKg(Math.abs(diff))} kg`, down: diff < 0, same: false };
}

// ── days and months ─────────────────────────────────────────────────────────

/** "2 dic" in the current year, "2 dic 2025" in any other. */
export function formatDayShort(day: string, today: string): string {
  const p = parseDay(day);
  const t = parseDay(today);
  if (!p) return day;
  return `${p.d} ${MONTHS_SHORT[p.m - 1]}${t && t.y === p.y ? '' : ` ${p.y}`}`;
}

/** "2026-12" to "Diciembre 2026". */
export function monthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const name = MONTHS_LONG[Number(match[2]) - 1] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${match[1]}`;
}

/** "2026-12" to "diciembre". */
export function monthName(month: string): string {
  return MONTHS_LONG[Number(month.slice(5, 7)) - 1] ?? '';
}

/** The month a number of months away: shiftMonth('2026-01', -1) is '2025-12'. */
export function shiftMonth(month: string, by: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const index = y * 12 + (m - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

// ── expenses ────────────────────────────────────────────────────────────────

export const EXPENSE_CATEGORIES: readonly { id: MascotaExpenseCategory; label: string; icon: IconName }[] = [
  { id: 'vet', label: 'Vet', icon: 'syringe' },
  { id: 'comida', label: 'Comida', icon: 'bowl' },
  { id: 'arena', label: 'Arena', icon: 'box' },
  { id: 'groomer', label: 'Groomer', icon: 'scissors' },
  { id: 'medicamentos', label: 'Medicamentos', icon: 'pill' },
  { id: 'accesorios', label: 'Accesorios', icon: 'bag' },
  { id: 'otro', label: 'Otro', icon: 'dots' },
];

export const expenseCategory = (id: MascotaExpenseCategory) => EXPENSE_CATEGORIES.find((c) => c.id === id) ?? EXPENSE_CATEGORIES[6]!;

/** The gasto a finished cita becomes: vet and groomer keep their name, anything else is "otro". */
export function apptExpenseCategory(kind: 'vet' | 'groomer' | 'otro'): MascotaExpenseCategory {
  return kind === 'vet' || kind === 'groomer' ? kind : 'otro';
}

/** "+12 %" / "−8 %" for the month against the last one, or null without a number to compare. */
export function deltaWords(pct: number | null): string | null {
  if (pct === null) return null;
  const rounded = Math.round(pct);
  return `${rounded < 0 ? '−' : '+'}${Math.abs(rounded)}${NBSP}%`;
}

// ── supplies ────────────────────────────────────────────────────────────────

export const SUPPLY_CATEGORIES: readonly { id: MascotaSupplyCategory; label: string; icon: IconName }[] = [
  { id: 'comida', label: 'Comida', icon: 'bowl' },
  { id: 'arena', label: 'Arena', icon: 'box' },
  { id: 'medicamentos', label: 'Medicamentos', icon: 'pill' },
  { id: 'accesorios', label: 'Accesorios', icon: 'bag' },
  { id: 'otro', label: 'Otro', icon: 'dots' },
];

export const supplyIcon = (category: MascotaSupplyCategory): IconName => SUPPLY_CATEGORIES.find((c) => c.id === category)?.icon ?? 'box';

/** "bolsa" to "bolsas", "unidad" to "unidades". */
export function pluralUnit(label: string, n: number): string {
  const word = label.trim() || 'unidad';
  if (n === 1) return word;
  return /[aeiouáéíóú]$/i.test(word) ? `${word}s` : `${word}es`;
}

const feminine = (label: string) => /as?$/i.test(label.trim());

/** "Bien · 12 días" / "Poco · 1 día" / "Agotado": the state is always a word, beside a mark. */
export function supplyStateText(supply: Pick<MascotaSupply, 'state' | 'days_left'>): string {
  const d = supply.days_left;
  if (supply.state === 'agotado') return 'Agotado';
  const days = `${d} ${d === 1 ? 'día' : 'días'}`;
  return supply.state === 'poco' ? `Poco · ${days}` : `Bien · ${days}`;
}

export const SUPPLY_STATE_ICON: Record<MascotaSupply['state'], IconName> = { ok: 'check', poco: 'flag', agotado: 'close' };

/** "para: Gatos · 1 bolsa en casa + 1 abierta". */
export function supplyUnitsLine(supply: MascotaSupply): string {
  const closed = `${supply.units_closed} ${pluralUnit(supply.unit_label, supply.units_closed)} en casa`;
  const open = supply.mode === 'consumible' && supply.opened_day ? ` + 1 ${feminine(supply.unit_label) ? 'abierta' : 'abierto'}` : '';
  return `para: ${supply.for_label} · ${closed}${open}`;
}

/** The fine print: how long the open one has lasted, or when the periodic one was last used. */
export function supplyFine(supply: MascotaSupply, today: string, dayWord: (day: string) => string): string {
  if (supply.mode === 'consumible') {
    if (!supply.opened_day) return `Sin ${supply.unit_label} ${feminine(supply.unit_label) ? 'abierta' : 'abierto'}`;
    const used = Math.max(0, daysBetween(supply.opened_day, today) ?? 0);
    return `${feminine(supply.unit_label) ? 'Abierta' : 'Abierto'} hace ${used} de ≈${Math.round(supply.unit_days)} días`;
  }
  const every = `Se usa 1 cada ${Math.round(supply.unit_days)} días`;
  return supply.last_used_day ? `${every} · última: ${dayWord(supply.last_used_day)}` : `${every} · sin usos anotados`;
}

/** "croquetas de gato (2 días)" for the home card; "agotado" when none is left. */
export function lowSupplyWords(item: { name: string; days_left: number }): string {
  if (item.days_left <= 0) return `${item.name} (agotado)`;
  return `${item.name} (${item.days_left} ${item.days_left === 1 ? 'día' : 'días'})`;
}

// ── the weight chart ────────────────────────────────────────────────────────

export type ChartLabel = { x: number; y: number; text: string };
export type ChartPoint = { id: string; x: number; y: number; last: boolean; label: ChartLabel | null };
export type ChartModel = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  yTicks: { y: number; text: string }[];
  xTicks: { x: number; text: string; year: string | null }[];
  path: string;
  points: ChartPoint[];
};

const dayTime = (day: string): number => {
  const p = parseDay(day);
  return p ? Date.UTC(p.y, p.m - 1, p.d) : NaN;
};

/**
 * Where everything in the weight chart goes, for a chart drawn `width` pixels wide. The x axis is time (a window of
 * 6 to 12 months ending with the month of the newest pesada); every value label is placed in clear space: above or
 * below its dot, never over the line, another dot or another label. A label that finds no clear space is left off
 * (the pesadas list under the chart has every number).
 */
export function chartModel(weights: readonly { id: string; day: string; kg: number }[], width: number): ChartModel | null {
  const sorted = weights.filter((w) => Number.isFinite(dayTime(w.day))).sort((a, b) => dayTime(a.day) - dayTime(b.day));
  const newest = sorted.at(-1);
  if (!newest) return null;
  const W = Math.max(280, Math.round(width));
  const narrow = W < 520;
  const L = narrow ? 38 : 46;
  const R = narrow ? 16 : 28;
  const T = 30;
  const B = 46;
  const H = narrow ? 260 : Math.min(320, Math.max(240, Math.round(W * 0.38)));

  const newestParts = parseDay(newest.day)!;
  const monthIndex = (day: string) => {
    const p = parseDay(day)!;
    return p.y * 12 + (p.m - 1);
  };
  const endIdx = newestParts.y * 12 + (newestParts.m - 1);
  const firstIdx = monthIndex(sorted[0]!.day);
  const months = Math.min(12, Math.max(6, endIdx - firstIdx + 1));
  const startIdx = endIdx - months + 1;
  const t0 = Date.UTC(Math.floor(startIdx / 12), startIdx % 12, 1);
  const t1 = Date.UTC(Math.floor((endIdx + 1) / 12), (endIdx + 1) % 12, 1);
  const span = W - L - R;
  const X = (t: number) => L + ((t - t0) / (t1 - t0)) * span;

  const inWindow = sorted.filter((w) => dayTime(w.day) >= t0);
  const ks = inWindow.map((w) => w.kg);
  const min = Math.min(...ks);
  const max = Math.max(...ks);
  const pad = Math.max(0.2, (max - min) * 0.1);
  let step = 0.5;
  let lo = 0;
  let hi = 1;
  for (const candidate of [0.5, 1, 2, 5, 10, 20, 50, 100]) {
    step = candidate;
    lo = Math.max(0, Math.floor((min - pad) / step) * step);
    hi = Math.ceil((max + pad) / step) * step;
    if ((hi - lo) / step <= 5) break;
  }
  if (hi <= lo) hi = lo + step;
  const Y = (kg: number) => T + ((hi - kg) / (hi - lo)) * (H - T - B);

  const yTicks: ChartModel['yTicks'] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const value = Math.round(v * 100) / 100;
    yTicks.push({ y: Y(value), text: step < 1 ? value.toFixed(1).replace('.', ',') : String(value).replace('.', ',') });
  }

  const everyOther = span / months < 34;
  const xTicks: ChartModel['xTicks'] = [];
  for (let i = 0; i < months; i += 1) {
    const idx = startIdx + i;
    const m = ((idx % 12) + 12) % 12;
    const y = Math.floor(idx / 12);
    if (everyOther && i % 2 === 1) continue;
    xTicks.push({ x: X(Date.UTC(y, m, 15)), text: MONTHS_SHORT[m]!, year: i === 0 || m === 0 ? String(y) : null });
  }

  const dots = inWindow.map((w, i) => {
    const last = i === inWindow.length - 1;
    return { id: w.id, kg: w.kg, x: X(dayTime(w.day)), y: Y(w.kg), last, r: last ? 7 : 4.5 };
  });

  // Label placement: the newest first, then the rest, each in the first clear spot (above, then below).
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const placed: Box[] = [];
  const labels = new Map<string, ChartLabel | null>();
  const hit = (b: Box, x: number, y: number, slack: number) => x >= b.x0 - slack && x <= b.x1 + slack && y >= b.y0 - slack && y <= b.y1 + slack;
  const order = [...dots.filter((d) => d.last), ...dots.filter((d) => !d.last)];
  for (const d of order) {
    const text = formatNumberKg(d.kg);
    const w = text.length * (d.last ? 9 : 7.2) + 6;
    const fontH = d.last ? 16 : 13;
    const cx = Math.min(W - w / 2 - 2, Math.max(w / 2 + 2, d.x));
    let chosen: ChartLabel | null = null;
    for (const side of ['above', 'below'] as const) {
      const baseline = side === 'above' ? d.y - d.r - 6 : d.y + d.r + fontH + 2;
      const box: Box = { x0: cx - w / 2, x1: cx + w / 2, y0: baseline - fontH, y1: baseline + 3 };
      if (box.y0 < 2 || box.y1 > H - B + 4) continue;
      let clear = placed.every((p) => box.x1 < p.x0 || box.x0 > p.x1 || box.y1 < p.y0 || box.y0 > p.y1);
      for (const other of dots) {
        if (!clear) break;
        if (hit(box, other.x, other.y, other.r + 1)) clear = false;
      }
      for (let i = 1; clear && i < dots.length; i += 1) {
        const a = dots[i - 1]!;
        const b = dots[i]!;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const samples = Math.max(2, Math.ceil(length / 3));
        for (let s = 0; s <= samples; s += 1) {
          const t = s / samples;
          if (hit(box, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 3)) { clear = false; break; }
        }
      }
      if (clear) {
        placed.push(box);
        chosen = { x: cx, y: baseline, text };
        break;
      }
    }
    labels.set(d.id, chosen);
  }

  return {
    width: W,
    height: H,
    left: L,
    right: W - R,
    top: T,
    bottom: H - B,
    yTicks,
    xTicks,
    path: dots.map((d, i) => `${i ? 'L' : 'M'}${d.x.toFixed(1)} ${d.y.toFixed(1)}`).join(' '),
    points: dots.map((d) => ({ id: d.id, x: d.x, y: d.y, last: d.last, label: labels.get(d.id) ?? null })),
  };
}
