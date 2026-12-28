import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dbFile = path.resolve(process.env.DATABASE_FILE || "./data/yda4niiik.sqlite");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
export const db = new Database(dbFile);
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS event_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  event_value TEXT NOT NULL DEFAULT '',
  viewer_filter TEXT NOT NULL DEFAULT '',
  action_type TEXT NOT NULL,
  sound_file TEXT NOT NULL DEFAULT '',
  volume REAL NOT NULL DEFAULT 1,
  repeat_count INTEGER NOT NULL DEFAULT 1,
  speak_template TEXT NOT NULL DEFAULT 'chat',
  custom_speak TEXT NOT NULL DEFAULT '',
  game_keys TEXT NOT NULL DEFAULT '',
  game_delay INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sound_mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  gift_key TEXT NOT NULL,
  gift_name TEXT NOT NULL,
  sound_file TEXT NOT NULL,
  volume REAL NOT NULL DEFAULT 1,
  repeat_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, gift_key),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
`);
