import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { now } from '../../lib/ids.ts';
import { addGroceryItem } from '../grocery/index.ts';
import { supplyView } from './supplies.ts';
import { today, type SupplyRow } from './view.ts';

export type RecordAudit = (action: string, id: string, meta: Record<string, unknown>) => void;

/** The system actor for the hourly lane: the same anonymous "clock" shape the zone clock audits with. */
export const CLOCK_ACTOR: Actor = { kind: 'anon', scopes: [] };
export const clockAudit = (db: DB): RecordAudit => (action, id, meta) => audit(db, CLOCK_ACTOR, action, id, { ...meta, via: 'mascotas.sync' });

export function firstAdmin(db: DB): string | null {
  return db
    // guests: returns no other person's name: only an id for the audit and the grocery requester
    .query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' AND disabled_at IS NULL ORDER BY sort, created_at, id LIMIT 1")
    .get()?.id ?? null;
}

/**
 * Low supplies reach the grocery list once per low spell. A supply with no live
 * grocery link that is poco/agotado gets "<name> (Mascotas)" added; a supply back
 * to ok forgets its link so the next low spell can add again. A link whose item was
 * bought or removed is not re-added while the supply stays low (no spam): `compre`
 * is what resets it. Returns the supply ids it added.
 */
export function syncSupplyAlerts(db: DB, day: string, recordAudit: RecordAudit): string[] {
  const added: string[] = [];
  const rows = db.query<SupplyRow, []>('SELECT * FROM mascotas_supplies WHERE archived_at IS NULL ORDER BY created_at, id').all();
  for (const row of rows) {
    const state = supplyView(row, day).state;
    if (state === 'ok') {
      if (row.grocery_item_id) db.query('UPDATE mascotas_supplies SET grocery_item_id = NULL WHERE id = ?').run(row.id);
      continue;
    }
    if (row.grocery_item_id) continue;
    const userId = row.created_by ?? firstAdmin(db);
    if (!userId) continue;
    db.transaction(() => {
      const item = addGroceryItem(db, userId, { name: `${row.name} (Mascotas)` }, (action, id, meta) => recordAudit(action, id, meta));
      db.query('UPDATE mascotas_supplies SET grocery_item_id = ? WHERE id = ?').run(item.id, row.id);
      recordAudit('mascotas.supply.grocery', row.id, { grocery_item: item.id });
    }).immediate();
    added.push(row.id);
  }
  return added;
}

/** Marks the linked grocery item done (the way grocery's /items/:id/done does) if it is still active. */
export function closeGroceryItem(db: DB, itemId: string | null, userId: string, recordAudit: RecordAudit): void {
  if (!itemId) return;
  const live = db.query("SELECT 1 FROM grocery_items WHERE id = ? AND state = 'active'").get(itemId);
  if (!live) return;
  db.query("UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ?").run(now(), itemId);
  recordAudit('grocery.item.done', itemId, { user: userId });
}

const HOUR = 60 * 60 * 1000;

/** Module start: sync on boot, then hourly. Only `startModules` calls this. */
export function startSupplySync(db: DB): void {
  const run = () => {
    try { syncSupplyAlerts(db, today(), clockAudit(db)); } catch (e) { console.error('mascotas supply sync failed', e); }
  };
  run();
  const timer = setInterval(run, HOUR);
  (timer as { unref?: () => void }).unref?.();
}
