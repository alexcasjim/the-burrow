import type { MouseEvent, ReactNode } from 'react';
import type { MascotaAppt, MascotaApptStatus, MascotaDone } from '../api.ts';
import { Icon, type IconName } from '../icons.tsx';
import { APPT_KIND_LABEL, doneLine, formatWhen } from '../mascotas-format.ts';

/** A link that stays inside the app on a plain click and still opens in a new tab on a modified one. */
export function InnerLink({
  href, go, className, children, label,
}: { href: string; go: (href: string) => void; className?: string; children: ReactNode; label?: string }) {
  function click(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(href);
  }
  return <a href={href} className={className} aria-label={label} onClick={click}>{children}</a>;
}

export function Empty({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <div className="mas-sheet mas-empty">
      <Icon name={icon} className="mas-ico mas-ico-lg" />
      <div>{children}</div>
    </div>
  );
}

/** The gold seal, a name and a time: who did it, and when. Never colour alone. */
export function DoneTag({ done }: { done: MascotaDone }) {
  return (
    <span className="mas-donetag">
      <span className="mas-seal"><Icon name="check" className="mas-ico" /></span>
      <span>{doneLine(done) || 'Hecho'}</span>
    </span>
  );
}

export function Row({
  icon, title, meta, note, done, aside, extra,
}: {
  icon: IconName; title: ReactNode; meta?: ReactNode; note?: ReactNode; done?: boolean; aside?: ReactNode; extra?: ReactNode;
}) {
  return (
    <>
      <div className={`mas-row${done ? ' mas-row-done' : ''}`}>
        <div className="mas-lead"><Icon name={icon} className="mas-ico" /></div>
        <div className="mas-txt">
          <div className="mas-t">{title}</div>
          {meta ? <div className="mas-m">{meta}</div> : null}
          {note ? <div className="mas-note"><Icon name="flag" className="mas-ico" />{note}</div> : null}
        </div>
        {aside ? <div className="mas-aside">{aside}</div> : null}
      </div>
      {extra}
    </>
  );
}

const APPT_ICON: Record<MascotaAppt['kind'], IconName> = { vet: 'syringe', groomer: 'scissors', otro: 'cal' };

/** One cita: "Vet — Firulais, vacunas", when and where, its Google Calendar tag (only when the house is connected) and its status buttons. */
export function ApptRow({
  appt, busy, onStatus, withPet = true,
}: { appt: MascotaAppt; busy: boolean; onStatus: (id: string, status: MascotaApptStatus) => void; withPet?: boolean }) {
  const kind = APPT_KIND_LABEL[appt.kind];
  const head = withPet ? `${kind} — ${appt.pet_name}${appt.reason ? `, ${appt.reason}` : ''}` : `${kind}${appt.reason ? ` — ${appt.reason}` : ''}`;
  const when = [formatWhen(appt.day, appt.time), appt.place].filter(Boolean).join(' · ');
  const settled = appt.status !== 'pendiente';
  return (
    <Row
      icon={APPT_ICON[appt.kind]}
      done={settled}
      title={head}
      meta={when}
      aside={(
        <span className="mas-aside-group">
          {settled ? <span className="mas-badge">{appt.status === 'hecha' ? 'Hecha' : 'Cancelada'}</span> : null}
          {appt.in_google ? <span className="mas-badge mas-badge-local">En Google Calendar</span> : null}
          {!appt.in_google && appt.status === 'pendiente' && (appt.cal_state === 'pendiente' || appt.cal_state === 'error')
            ? <span className="mas-badge mas-badge-local">Pendiente de subir a Google</span> : null}
          {appt.status === 'pendiente' ? (
            <>
              <button className="mas-btn mas-ghost mas-sm" type="button" disabled={busy} onClick={() => onStatus(appt.id, 'hecha')}>Hecha</button>
              <button className="mas-btn mas-ghost mas-sm" type="button" disabled={busy} onClick={() => onStatus(appt.id, 'cancelada')}>Cancelar cita</button>
            </>
          ) : (
            <button className="mas-btn mas-ghost mas-sm" type="button" disabled={busy} onClick={() => onStatus(appt.id, 'pendiente')}>Reabrir</button>
          )}
        </span>
      )}
    />
  );
}

/** A destructive button that asks once more, in words, before it acts. */
export function Confirm({
  id, confirming, busy, label, question, onConfirm, onAsk,
}: {
  id: string; confirming: string | null; busy: boolean; label: string; question: string;
  onConfirm: () => void; onAsk: (what: string | null) => void;
}) {
  if (confirming !== id) {
    return <button className="mas-btn mas-ghost mas-sm" type="button" disabled={busy} onClick={() => onAsk(id)}>{label}</button>;
  }
  return (
    <span className="mas-confirm" role="group" aria-label={question}>
      <span className="mas-m">{question}</span>
      <button className="mas-btn mas-sm" type="button" disabled={busy} onClick={onConfirm}>Sí, {label.toLowerCase()}</button>
      <button className="mas-btn mas-ghost mas-sm" type="button" disabled={busy} onClick={() => onAsk(null)}>No</button>
    </span>
  );
}

/** The answer a failed save gives, in plain words. */
export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Mascotas no respondió. Intenta de nuevo.';
}
