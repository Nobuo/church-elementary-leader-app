import type { Migration } from './migration.js';

export const migration018: Migration = {
  version: 18,
  description: 'Add note_ja and note_en columns to schedules for per-date notes',
  up(db) {
    db.exec('ALTER TABLE schedules ADD COLUMN note_ja TEXT DEFAULT NULL');
    db.exec('ALTER TABLE schedules ADD COLUMN note_en TEXT DEFAULT NULL');
  },
  down(db) {
    db.exec(`
      CREATE TABLE schedules_old (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL UNIQUE,
        is_excluded INTEGER NOT NULL DEFAULT 0,
        year INTEGER NOT NULL,
        is_event INTEGER NOT NULL DEFAULT 0,
        is_split_class INTEGER NOT NULL DEFAULT 0,
        split_type TEXT DEFAULT NULL,
        is_ebt INTEGER NOT NULL DEFAULT 0,
        event_name_ja TEXT DEFAULT NULL,
        event_name_en TEXT DEFAULT NULL,
        leader_count INTEGER NOT NULL DEFAULT 3
      )
    `);
    db.exec(
      'INSERT INTO schedules_old SELECT id, date, is_excluded, year, is_event, is_split_class, split_type, is_ebt, event_name_ja, event_name_en, leader_count FROM schedules',
    );
    db.exec('DROP TABLE schedules');
    db.exec('ALTER TABLE schedules_old RENAME TO schedules');
    db.exec('CREATE INDEX idx_schedules_year ON schedules(year)');
    db.exec('CREATE INDEX idx_schedules_date ON schedules(date)');
  },
};
