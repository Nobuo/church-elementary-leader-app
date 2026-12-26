import type { Migration } from './migration.js';

/**
 * メンバーの不可期間（単発日・月単位・期間指定のブラックリスト）を保持するテーブルを追加する。
 * 既存の available_dates（ホワイトリスト）とは独立して評価される。
 */
export const migration016: Migration = {
  version: 16,
  description: 'Create member_unavailabilities table',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS member_unavailabilities (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_member_unavailabilities_member_id
        ON member_unavailabilities(member_id);
    `);
  },
  down(db) {
    db.exec('DROP TABLE IF EXISTS member_unavailabilities');
  },
};
