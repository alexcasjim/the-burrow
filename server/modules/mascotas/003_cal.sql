-- Mascotas appointments on the family Google calendar (through the calendar's own writer, never directly).
-- cal_key: the stable key the event's id is made from (`mascotas-appt:<appt id>`); null until one is added.
-- cal_state: none (not sent, or not configured) | ok | pending (not sure yet) | error (try again) | skipped (outside the 60-day window).
ALTER TABLE mascotas_appts ADD COLUMN cal_key TEXT;
ALTER TABLE mascotas_appts ADD COLUMN cal_state TEXT NOT NULL DEFAULT 'none' CHECK (cal_state IN ('none', 'ok', 'pending', 'error', 'skipped'));
