-- =====================================================================
--  00 · SCHEMA · โครงสร้างฐานข้อมูล Castle Above Clouds (Phase 1 Online)
--  ทุกอย่างในฉาก 3D คือแถวในตารางเหล่านี้ ทั้งจาก Click-to-Build และ SQL Mode
-- =====================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS world_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS islands (
  id        INTEGER PRIMARY KEY,
  name      TEXT    NOT NULL,
  altitude  INTEGER NOT NULL DEFAULT 1200,
  district  TEXT    NOT NULL DEFAULT 'Keep',
  radius    REAL    NOT NULL DEFAULT 5.2 CHECK (radius BETWEEN 2.0 AND 12.0),
  x         REAL,
  z         REAL,
  seed      INTEGER NOT NULL DEFAULT 101
);

CREATE TABLE IF NOT EXISTS buildings (
  id         INTEGER PRIMARY KEY,
  island_id  INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
  name       TEXT    NOT NULL,
  type       TEXT    NOT NULL,
  roof_color TEXT    NOT NULL DEFAULT 'red',
  occupied   INTEGER NOT NULL DEFAULT 1 CHECK (occupied IN (0, 1)),
  x          REAL,
  z          REAL,
  rot_y      REAL    NOT NULL DEFAULT 0,
  scale      REAL    NOT NULL DEFAULT 1.0 CHECK (scale BETWEEN 0.5 AND 2.0)
);

CREATE TABLE IF NOT EXISTS decorations (
  id         INTEGER PRIMARY KEY,
  island_id  INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL,
  color      TEXT    NOT NULL DEFAULT 'default',
  x          REAL,
  z          REAL,
  y_offset   REAL    NOT NULL DEFAULT 0,
  rot_y      REAL    NOT NULL DEFAULT 0,
  scale      REAL    NOT NULL DEFAULT 1.0 CHECK (scale BETWEEN 0.4 AND 2.5)
);

CREATE TABLE IF NOT EXISTS residents (
  id          INTEGER PRIMARY KEY,
  building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  occupation  TEXT    NOT NULL,
  age         INTEGER NOT NULL CHECK (age >= 0)
);

CREATE TABLE IF NOT EXISTS lanterns (
  id          INTEGER PRIMARY KEY,
  building_id INTEGER REFERENCES buildings(id) ON DELETE CASCADE,
  island_id   INTEGER REFERENCES islands(id)   ON DELETE CASCADE,
  brightness  REAL    NOT NULL DEFAULT 0.8 CHECK (brightness BETWEEN 0 AND 1),
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  color       TEXT    NOT NULL DEFAULT 'warm',
  x           REAL,
  z           REAL
);

CREATE TABLE IF NOT EXISTS routes (
  id             INTEGER PRIMARY KEY,
  from_island_id INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
  to_island_id   INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
  route_type     TEXT    NOT NULL DEFAULT 'lantern path'
);

CREATE TABLE IF NOT EXISTS world_triggers (
  id             INTEGER PRIMARY KEY,
  name           TEXT    NOT NULL,
  event_type     TEXT    NOT NULL,
  condition_json TEXT    NOT NULL DEFAULT '{}',
  sql_action     TEXT    NOT NULL,
  enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  cooldown_sec   INTEGER NOT NULL DEFAULT 5 CHECK (cooldown_sec BETWEEN 3 AND 300)
);

CREATE TABLE IF NOT EXISTS world_pins (
  id          INTEGER PRIMARY KEY,
  building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
  label       TEXT    NOT NULL,
  url         TEXT    NOT NULL,
  icon        TEXT    NOT NULL DEFAULT 'link'
);

CREATE TABLE IF NOT EXISTS action_log (
  seq      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts       INTEGER NOT NULL,
  source   TEXT    NOT NULL DEFAULT 'ui',
  summary  TEXT    NOT NULL,
  sql_text TEXT    NOT NULL
);
