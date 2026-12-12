-- Mascotas: the house's pets, their walks, meals, medicines, vaccines and appointments.

CREATE TABLE mascotas_pets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  species TEXT NOT NULL CHECK (species IN ('perro','gato','otro')),
  breed TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '',
  birthday TEXT,
  sex TEXT CHECK (sex IN ('macho','hembra')),
  neutered INTEGER CHECK (neutered IN (0,1)),
  chip TEXT NOT NULL DEFAULT '',
  allergies TEXT NOT NULL DEFAULT '',
  vet TEXT NOT NULL DEFAULT '',
  weight_kg REAL,
  notes TEXT NOT NULL DEFAULT '',
  walks_per_day INTEGER NOT NULL DEFAULT 0 CHECK (walks_per_day IN (0,1,2)),
  walker_id TEXT REFERENCES users(id),
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE mascotas_walks (
  pet_id TEXT NOT NULL REFERENCES mascotas_pets(id),
  day TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('manana','noche')),
  done_by TEXT REFERENCES users(id),
  done_at TEXT NOT NULL,
  PRIMARY KEY (pet_id, day, slot)
);

CREATE TABLE mascotas_meals (
  day TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('manana','noche')),
  species TEXT NOT NULL CHECK (species IN ('perro','gato','otro')),
  done_by TEXT REFERENCES users(id),
  done_at TEXT NOT NULL,
  PRIMARY KEY (day, slot, species)
);

CREATE TABLE mascotas_meal_skips (
  day TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('manana','noche')),
  pet_id TEXT NOT NULL REFERENCES mascotas_pets(id),
  PRIMARY KEY (day, slot, pet_id)
);

CREATE TABLE mascotas_meds (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL REFERENCES mascotas_pets(id),
  name TEXT NOT NULL,
  dose TEXT NOT NULL DEFAULT '',
  every TEXT NOT NULL CHECK (every IN ('diaria','semanal','mensual','unica')),
  times TEXT NOT NULL DEFAULT '',
  start_day TEXT NOT NULL,
  end_day TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  stopped_at TEXT
);

CREATE TABLE mascotas_doses (
  med_id TEXT NOT NULL REFERENCES mascotas_meds(id),
  day TEXT NOT NULL,
  time TEXT NOT NULL DEFAULT '',
  given_by TEXT REFERENCES users(id),
  given_at TEXT NOT NULL,
  PRIMARY KEY (med_id, day, time)
);

CREATE TABLE mascotas_care (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL REFERENCES mascotas_pets(id),
  kind TEXT NOT NULL CHECK (kind IN ('vacuna','desparasitacion_interna','desparasitacion_externa')),
  name TEXT NOT NULL,
  given_day TEXT NOT NULL,
  next_day TEXT,
  place TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE mascotas_appts (
  id TEXT PRIMARY KEY,
  pet_id TEXT NOT NULL REFERENCES mascotas_pets(id),
  kind TEXT NOT NULL CHECK (kind IN ('vet','groomer','otro')),
  day TEXT NOT NULL,
  time TEXT NOT NULL DEFAULT '',
  place TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','hecha','cancelada')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX mascotas_walks_day ON mascotas_walks(day);
CREATE INDEX mascotas_meal_skips_pet ON mascotas_meal_skips(pet_id);
CREATE INDEX mascotas_meds_pet ON mascotas_meds(pet_id);
CREATE INDEX mascotas_doses_day ON mascotas_doses(day);
CREATE INDEX mascotas_care_pet ON mascotas_care(pet_id);
CREATE INDEX mascotas_appts_pet ON mascotas_appts(pet_id);
CREATE INDEX mascotas_appts_day ON mascotas_appts(day);
