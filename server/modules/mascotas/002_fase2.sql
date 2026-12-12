-- Mascotas phase 2: weights, supplies (inventory) and expenses.

CREATE TABLE mascotas_weights (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL REFERENCES mascotas_pets(id),
  day TEXT NOT NULL,
  kg REAL NOT NULL CHECK (kg > 0 AND kg <= 500),
  by_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE mascotas_supplies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  for_species TEXT CHECK (for_species IN ('perro','gato','otro')),
  for_pet_id TEXT REFERENCES mascotas_pets(id),
  category TEXT NOT NULL CHECK (category IN ('comida','arena','medicamentos','accesorios','otro')),
  mode TEXT NOT NULL CHECK (mode IN ('consumible','periodico')),
  unit_label TEXT NOT NULL DEFAULT 'unidad',
  unit_days REAL NOT NULL CHECK (unit_days > 0),
  units_closed INTEGER NOT NULL DEFAULT 0 CHECK (units_closed >= 0),
  opened_day TEXT,
  last_used_day TEXT,
  warn_days INTEGER NOT NULL DEFAULT 5 CHECK (warn_days BETWEEN 0 AND 60),
  grocery_item_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE mascotas_expenses (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  amount_crc INTEGER NOT NULL CHECK (amount_crc > 0 AND amount_crc <= 100000000),
  category TEXT NOT NULL CHECK (category IN ('vet','groomer','comida','arena','medicamentos','accesorios','otro')),
  pet_id TEXT REFERENCES mascotas_pets(id),
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','cita','compra')),
  source_id TEXT,
  by_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE INDEX mascotas_weights_pet ON mascotas_weights(pet_id, day);
CREATE INDEX mascotas_supplies_pet ON mascotas_supplies(for_pet_id);
CREATE INDEX mascotas_expenses_day ON mascotas_expenses(day);
CREATE INDEX mascotas_expenses_pet ON mascotas_expenses(pet_id);
