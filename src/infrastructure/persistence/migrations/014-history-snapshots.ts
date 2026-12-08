import type { Migration } from './migration.js';

export const migration014: Migration = {
  version: 14,
  description: 'Add history_snapshots table for version history and rollback',
  up(db) {
    db.exec(`
      CREATE TABLE history_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        action TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'web',
        member_count INTEGER NOT NULL DEFAULT 0,
        schedule_count INTEGER NOT NULL DEFAULT 0,
        assignment_count INTEGER NOT NULL DEFAULT 0,
        snapshot_json TEXT NOT NULL
      )
    `);
    db.exec('CREATE INDEX idx_history_snapshots_created_at ON history_snapshots(created_at DESC)');
  },
  down(db) {
    db.exec('DROP INDEX IF EXISTS idx_history_snapshots_created_at');
    db.exec('DROP TABLE IF EXISTS history_snapshots');
  },
};
