import { describe, it, expect, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import type { AppDatabase } from '@infrastructure/persistence/app-database';
import {
  runMigrations,
  rollbackMigrations,
  handleMigrateTarget,
} from '@infrastructure/persistence/migrations/index';

function createTestDb(): AppDatabase {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  return db;
}

function getAppliedVersions(db: AppDatabase): number[] {
  return db
    .prepare('SELECT version FROM schema_migrations ORDER BY version')
    .all()
    .map((row) => (row as { version: number }).version);
}

function getTableNames(db: AppDatabase): string[] {
  return db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => (row as { name: string }).name);
}

function getColumnNames(db: AppDatabase, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
    (row) => row.name,
  );
}

describe('Migration up/down roundtrip', () => {
  let db: AppDatabase;

  afterEach(() => {
    (db as unknown as Database.Database).close();
  });

  it('001: members テーブルを作成・削除・再作成できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getTableNames(db)).toContain('members');

    rollbackMigrations(db, 0);
    expect(getTableNames(db)).not.toContain('members');

    runMigrations(db);
    expect(getTableNames(db)).toContain('members');
  });

  it('002: schedules テーブルを作成・削除・再作成できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getTableNames(db)).toContain('schedules');

    rollbackMigrations(db, 1);
    expect(getTableNames(db)).not.toContain('schedules');

    runMigrations(db);
    expect(getTableNames(db)).toContain('schedules');
  });

  it('003: assignments テーブルを作成・削除・再作成できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getTableNames(db)).toContain('assignments');

    rollbackMigrations(db, 2);
    expect(getTableNames(db)).not.toContain('assignments');

    runMigrations(db);
    expect(getTableNames(db)).toContain('assignments');
  });

  it('004: is_event カラムを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_event');

    rollbackMigrations(db, 3);
    expect(getColumnNames(db, 'schedules')).not.toContain('is_event');

    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_event');
  });

  it('005: is_split_class カラムを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_split_class');

    rollbackMigrations(db, 4);
    expect(getColumnNames(db, 'schedules')).not.toContain('is_split_class');

    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_split_class');
  });
  it('006: grade_group CHECK制約にANYを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);

    // マイグレーション006後は ANY が受け入れられるはず
    db.prepare(
      'INSERT INTO members (id, name, gender, language, grade_group, member_type) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('m-any', 'AnyHelper', 'FEMALE', 'BOTH', 'ANY', 'HELPER');
    const found = db.prepare("SELECT * FROM members WHERE id = 'm-any'").get() as Record<
      string,
      unknown
    >;
    expect(found.grade_group).toBe('ANY');

    // 006をロールバックすると ANY メンバーは削除される
    rollbackMigrations(db, 5);
    expect(() =>
      db
        .prepare(
          'INSERT INTO members (id, name, gender, language, grade_group, member_type) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run('m-any2', 'AnyHelper2', 'FEMALE', 'BOTH', 'ANY', 'HELPER'),
    ).toThrow();

    // 再適用する
    runMigrations(db);
    db.prepare(
      'INSERT INTO members (id, name, gender, language, grade_group, member_type) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('m-any3', 'AnyHelper3', 'FEMALE', 'BOTH', 'ANY', 'HELPER');
    const found2 = db.prepare("SELECT * FROM members WHERE id = 'm-any3'").get() as Record<
      string,
      unknown
    >;
    expect(found2.grade_group).toBe('ANY');
  });

  it('009: is_ebt カラムを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_ebt');

    rollbackMigrations(db, 8);
    expect(getColumnNames(db, 'schedules')).not.toContain('is_ebt');

    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_ebt');
  });

  it('010: event_name_ja/en カラムを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('event_name_ja');
    expect(getColumnNames(db, 'schedules')).toContain('event_name_en');

    rollbackMigrations(db, 9);
    expect(getColumnNames(db, 'schedules')).not.toContain('event_name_ja');
    expect(getColumnNames(db, 'schedules')).not.toContain('event_name_en');

    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('event_name_ja');
    expect(getColumnNames(db, 'schedules')).toContain('event_name_en');
  });

  it('013: leader_count と member_id_4 カラムを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('leader_count');
    expect(getColumnNames(db, 'assignments')).toContain('member_id_4');

    rollbackMigrations(db, 12);
    expect(getColumnNames(db, 'schedules')).not.toContain('leader_count');
    expect(getColumnNames(db, 'assignments')).not.toContain('member_id_4');

    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('leader_count');
    expect(getColumnNames(db, 'assignments')).toContain('member_id_4');
  });

  it('015: exclude_from_auto_assign カラムを追加・除去・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'members')).toContain('exclude_from_auto_assign');

    rollbackMigrations(db, 14);
    expect(getColumnNames(db, 'members')).not.toContain('exclude_from_auto_assign');

    runMigrations(db);
    expect(getColumnNames(db, 'members')).toContain('exclude_from_auto_assign');
  });

  it('004/005: データが入っている状態でもロールバック・復元できる', () => {
    db = createTestDb();
    runMigrations(db);

    // テストデータを挿入する
    db.prepare(
      'INSERT INTO members (id, name, gender, language, grade_group, member_type) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('m1', 'Test', 'MALE', 'JAPANESE', 'UPPER', 'PARENT_SINGLE');
    db.prepare(
      'INSERT INTO schedules (id, date, is_excluded, year, is_event, is_split_class) VALUES (?, ?, ?, ?, ?, ?)',
    ).run('s1', '2026-04-05', 0, 2026, 1, 1);
    db.prepare(
      'INSERT INTO assignments (id, schedule_id, group_number, member_id_1, member_id_2) VALUES (?, ?, ?, ?, ?)',
    ).run('a1', 's1', 1, 'm1', 'm1');

    // 005をロールバックする（is_split_class を削除）
    rollbackMigrations(db, 4);
    expect(getColumnNames(db, 'schedules')).not.toContain('is_split_class');
    const row4 = db.prepare("SELECT * FROM schedules WHERE id = 's1'").get() as Record<
      string,
      unknown
    >;
    expect(row4.is_event).toBe(1);

    // 004をロールバックする（is_event を削除）
    rollbackMigrations(db, 3);
    expect(getColumnNames(db, 'schedules')).not.toContain('is_event');
    const row3 = db.prepare("SELECT * FROM schedules WHERE id = 's1'").get() as Record<
      string,
      unknown
    >;
    expect(row3.date).toBe('2026-04-05');

    // すべて復元する
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('is_event');
    expect(getColumnNames(db, 'schedules')).toContain('is_split_class');
  });
});

describe('rollbackMigrations', () => {
  let db: AppDatabase;

  afterEach(() => {
    (db as unknown as Database.Database).close();
  });

  it('指定バージョンまでロールバックする', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getAppliedVersions(db)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);

    rollbackMigrations(db, 3);
    expect(getAppliedVersions(db)).toEqual([1, 2, 3]);
  });

  it('schema_migrations からロールバック済みバージョンが削除される', () => {
    db = createTestDb();
    runMigrations(db);

    rollbackMigrations(db, 2);
    const versions = getAppliedVersions(db);
    expect(versions).toEqual([1, 2]);
    expect(versions).not.toContain(3);
    expect(versions).not.toContain(4);
    expect(versions).not.toContain(5);
  });

  it('ロールバック後に再度 runMigrations で復元できる', () => {
    db = createTestDb();
    runMigrations(db);

    rollbackMigrations(db, 0);
    expect(getAppliedVersions(db)).toEqual([]);

    runMigrations(db);
    expect(getAppliedVersions(db)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    expect(getTableNames(db)).toContain('members');
    expect(getTableNames(db)).toContain('member_unavailabilities');
    expect(getTableNames(db)).toContain('schedules');
    expect(getTableNames(db)).toContain('assignments');
  });

  it('016: member_unavailabilities テーブルを作成・削除・再作成できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getTableNames(db)).toContain('member_unavailabilities');
    expect(getColumnNames(db, 'member_unavailabilities')).toEqual([
      'id',
      'member_id',
      'start_date',
      'end_date',
      'reason',
    ]);

    rollbackMigrations(db, 15);
    expect(getTableNames(db)).not.toContain('member_unavailabilities');

    runMigrations(db);
    expect(getTableNames(db)).toContain('member_unavailabilities');
  });

  it('017: members.unavailable_weeks カラムを追加・削除・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'members')).toContain('unavailable_weeks');

    rollbackMigrations(db, 16);
    expect(getColumnNames(db, 'members')).not.toContain('unavailable_weeks');

    runMigrations(db);
    expect(getColumnNames(db, 'members')).toContain('unavailable_weeks');
  });

  it('018: schedules.note_ja と note_en カラムを追加・削除・再追加できる', () => {
    db = createTestDb();
    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('note_ja');
    expect(getColumnNames(db, 'schedules')).toContain('note_en');

    rollbackMigrations(db, 17);
    expect(getColumnNames(db, 'schedules')).not.toContain('note_ja');
    expect(getColumnNames(db, 'schedules')).not.toContain('note_en');

    runMigrations(db);
    expect(getColumnNames(db, 'schedules')).toContain('note_ja');
    expect(getColumnNames(db, 'schedules')).toContain('note_en');
  });

  it('現在バージョン以上を指定すると何もしない', () => {
    db = createTestDb();
    runMigrations(db);

    rollbackMigrations(db, 18);
    expect(getAppliedVersions(db)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);

    rollbackMigrations(db, 19);
    expect(getAppliedVersions(db)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
  });
});

describe('handleMigrateTarget', () => {
  let db: AppDatabase;
  const originalEnv = { ...process.env };

  afterEach(() => {
    (db as unknown as Database.Database).close();
    process.env = { ...originalEnv };
  });

  it('DB_MIGRATE_TARGET=3 でバージョン3までロールバック', () => {
    db = createTestDb();
    runMigrations(db);
    process.env.DB_MIGRATE_TARGET = '3';

    handleMigrateTarget(db);
    expect(getAppliedVersions(db)).toEqual([1, 2, 3]);
  });

  it('DB_MIGRATE_TARGET未設定で何もしない', () => {
    db = createTestDb();
    runMigrations(db);
    delete process.env.DB_MIGRATE_TARGET;

    handleMigrateTarget(db);
    expect(getAppliedVersions(db)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
  });

  it('無効な値でエラーをthrow', () => {
    db = createTestDb();
    runMigrations(db);
    process.env.DB_MIGRATE_TARGET = 'abc';

    expect(() => handleMigrateTarget(db)).toThrow('Invalid DB_MIGRATE_TARGET');
  });

  it('負の値でエラーをthrow', () => {
    db = createTestDb();
    runMigrations(db);
    process.env.DB_MIGRATE_TARGET = '-1';

    expect(() => handleMigrateTarget(db)).toThrow('Invalid DB_MIGRATE_TARGET');
  });
});
