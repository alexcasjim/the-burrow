import type { MascotaMeal } from '../api.ts';
import { Icon } from '../icons.tsx';
import { SLOT_LABEL, formatTime, mealButtonLabel, skippedLine } from '../mascotas-format.ts';
import type { MascotasViewProps } from './Mascotas.tsx';
import { DoneTag, Empty, Row } from './MascotaParts.tsx';

const mealKey = (meal: Pick<MascotaMeal, 'species' | 'slot'>) => `meal:${meal.species}:${meal.slot}`;

export function Pendientes({ state, pending, picker, actions }: Pick<MascotasViewProps, 'state' | 'pending' | 'picker' | 'actions'>) {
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
