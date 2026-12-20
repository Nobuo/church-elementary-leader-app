import type { Migration } from './migration.js';

export const migration013: Migration = {
  version: 13,
  description:
    'Add leader_count to schedules and member_id_4 to assignments for 4-member combined days',
  up(db) {
    db.exec('ALTER TABLE schedules ADD COLUMN leader_count INTEGER NOT NULL DEFAULT 3');
    db.exec('ALTER TABLE assignments ADD COLUMN member_id_4 TEXT DEFAULT NULL');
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
        event_name_en TEXT DEFAULT NULL
      )
    `);
    db.exec(
      'INSERT INTO schedules_old SELECT id, date, is_excluded, year, is_event, is_split_class, split_type, is_ebt, event_name_ja, event_name_en FROM schedules',
    );
    db.exec('DROP TABLE schedules');
    db.exec('ALTER TABLE schedules_old RENAME TO schedules');
    db.exec('CREATE INDEX idx_schedules_year ON schedules(year)');
    db.exec('CREATE INDEX idx_schedules_date ON schedules(date)');

    db.exec(`
      CREATE TABLE assignments_old (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        group_number INTEGER NOT NULL CHECK (group_number IN (1, 2)),
        member_id_1 TEXT,
        member_id_2 TEXT,
        member_id_3 TEXT,
        FOREIGN KEY (schedule_id) REFERENCES schedules(id),
        FOREIGN KEY (member_id_1) REFERENCES members(id),
        FOREIGN KEY (member_id_2) REFERENCES members(id),
        FOREIGN KEY (member_id_3) REFERENCES members(id)
      )
    `);
    db.exec(
      'INSERT INTO assignments_old SELECT id, schedule_id, group_number, member_id_1, member_id_2, member_id_3 FROM assignments',
    );
    db.exec('DROP TABLE assignments');
    db.exec('ALTER TABLE assignments_old RENAME TO assignments');
    db.exec('CREATE INDEX idx_assignments_schedule ON assignments(schedule_id)');
  },
};
