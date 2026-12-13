-- A module's own adds (mascotas appointments, through write/moduleEvents.ts).
--
-- SQLite cannot change a CHECK, so both wall tables are rebuilt with `modulo`
-- allowed as a via. Nothing references either table, so a plain copy, drop and
-- rename is safe inside the migration's transaction. Same columns, same checks,
-- same index; only the via lists grow.

CREATE TABLE calendar_wall_events_new (
  google_id TEXT NOT NULL PRIMARY KEY CHECK (typeof(google_id) = 'text'
    AND length(CAST(google_id AS BLOB)) = 34
    AND google_id GLOB 'b0[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'),
  added_by TEXT NOT NULL REFERENCES users(id),
  via TEXT NOT NULL CHECK (via IN ('wall', 'voice', 'modulo')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'saved', 'removed', 'abandoned'))
);
INSERT INTO calendar_wall_events_new (google_id, added_by, via, state) SELECT google_id, added_by, via, state FROM calendar_wall_events;
DROP TABLE calendar_wall_events;
ALTER TABLE calendar_wall_events_new RENAME TO calendar_wall_events;

CREATE TABLE calendar_wall_writes_new (
  seq INTEGER PRIMARY KEY,
  google_id TEXT NOT NULL CHECK (typeof(google_id) = 'text'
    AND length(CAST(google_id AS BLOB)) = 34
    AND google_id GLOB 'b0[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'),
  op TEXT NOT NULL CHECK (op IN ('add', 'change', 'remove')),
  via TEXT NOT NULL CHECK (via IN ('wall', 'voice', 'undo', 'modulo')),
  fingerprint TEXT,
  started_at INTEGER NOT NULL,
  answered_at INTEGER,
  outcome TEXT NOT NULL CHECK (outcome IN ('in_flight', 'done', 'refused', 'not_sure')),
  shown_at INTEGER
);
INSERT INTO calendar_wall_writes_new (seq, google_id, op, via, fingerprint, started_at, answered_at, outcome, shown_at)
  SELECT seq, google_id, op, via, fingerprint, started_at, answered_at, outcome, shown_at FROM calendar_wall_writes;
DROP TABLE calendar_wall_writes;
ALTER TABLE calendar_wall_writes_new RENAME TO calendar_wall_writes;
CREATE INDEX calendar_wall_writes_id ON calendar_wall_writes (google_id, seq);
