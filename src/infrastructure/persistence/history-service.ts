import type { AppDatabase } from './app-database.js';
import { computeSnapshotDiff, type HistoryDiff } from './history-diff.js';

export type {
  HistoryAssignmentDiff,
  HistoryDiff,
  HistoryFieldChange,
  HistoryMemberDiff,
  HistoryScheduleDiff,
  HistoryUnavailabilityDiff,
} from './history-diff.js';

export type HistorySource = 'web' | 'mcp' | 'system';

export interface HistorySummary {
  members: number;
  schedules: number;
  assignments: number;
}

export interface HistoryEntryDto {
  id: number;
  createdAt: string;
  action: string;
  source: HistorySource;
  summary: HistorySummary;
}

export interface HistoryDetailDto extends HistoryEntryDto {
  comparedTo: 'next_snapshot' | 'current';
  nextSnapshotId: number | null;
  diff: HistoryDiff;
}

export interface SnapshotPayload {
  version: 1;
  members: MemberRow[];
  member_unavailabilities?: MemberUnavailabilityRow[];
  schedules: ScheduleRow[];
  assignments: AssignmentRow[];
}

export interface MemberUnavailabilityRow {
  id: string;
  member_id: string;
  start_date: string;
  end_date: string;
  reason: string;
}

export interface MemberRow {
  id: string;
  name: string;
  gender: string;
  language: string;
  grade_group: string;
  member_type: string;
  same_gender_only: number;
  spouse_id: string | null;
  available_dates: string | null;
  is_active: number;
  notes: string;
  exclude_from_auto_assign?: number;
  unavailable_weeks?: string | null;
}

export interface ScheduleRow {
  id: string;
  date: string;
  is_excluded: number;
  year: number;
  is_event: number;
  is_split_class: number;
  split_type: string | null;
  is_ebt: number;
  event_name_ja: string | null;
  event_name_en: string | null;
  note_ja?: string | null;
  note_en?: string | null;
  leader_count: number;
}

export interface AssignmentRow {
  id: string;
  schedule_id: string;
  group_number: number;
  member_id_1: string | null;
  member_id_2: string | null;
  member_id_3: string | null;
  member_id_4: string | null;
}

interface HistoryRow {
  id: number;
  created_at: string;
  action: string;
  source: string;
  member_count: number;
  schedule_count: number;
  assignment_count: number;
}

export interface RestoreSnapshotResult {
  restoredId: number;
  backupId: number;
  summary: HistorySummary;
}

export const DEFAULT_MAX_SNAPSHOTS = 100;

export class HistoryService {
  constructor(
    private readonly db: AppDatabase,
    private readonly maxSnapshots: number = DEFAULT_MAX_SNAPSHOTS,
  ) {}

  buildSnapshotPayload(): SnapshotPayload {
    const members = this.db.prepare('SELECT * FROM members').all() as MemberRow[];
    const member_unavailabilities = this.db
      .prepare('SELECT * FROM member_unavailabilities')
      .all() as MemberUnavailabilityRow[];
    const schedules = this.db.prepare('SELECT * FROM schedules').all() as ScheduleRow[];
    const assignments = this.db.prepare('SELECT * FROM assignments').all() as AssignmentRow[];
    return {
      version: 1,
      members,
      member_unavailabilities,
      schedules,
      assignments,
    };
  }

  saveSnapshot(
    action: string,
    source: HistorySource = 'web',
    payload?: SnapshotPayload,
  ): HistoryEntryDto {
    const data = payload ?? this.buildSnapshotPayload();
    const createdAt = new Date().toISOString();
    const json = JSON.stringify(data);

    const insertResult = this.db
      .prepare(
        `INSERT INTO history_snapshots
          (created_at, action, source, member_count, schedule_count, assignment_count, snapshot_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        createdAt,
        action,
        source,
        data.members.length,
        data.schedules.length,
        data.assignments.length,
        json,
      ) as { lastInsertRowid?: number | bigint };

    this.pruneOldSnapshots();

    const id = Number(insertResult?.lastInsertRowid ?? 0);
    return {
      id,
      createdAt,
      action,
      source,
      summary: {
        members: data.members.length,
        schedules: data.schedules.length,
        assignments: data.assignments.length,
      },
    };
  }

  listSnapshots(limit: number = 50): HistoryEntryDto[] {
    const safeLimit = Math.max(1, Math.min(limit, this.maxSnapshots));
    const rows = this.db
      .prepare(
        `SELECT id, created_at, action, source, member_count, schedule_count, assignment_count
         FROM history_snapshots
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(safeLimit) as HistoryRow[];

    return rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      action: row.action,
      source: (row.source === 'mcp' || row.source === 'system'
        ? row.source
        : 'web') as HistorySource,
      summary: {
        members: row.member_count,
        schedules: row.schedule_count,
        assignments: row.assignment_count,
      },
    }));
  }

  getSnapshotDetail(id: number): HistoryDetailDto | null {
    const row = this.db
      .prepare(
        `SELECT id, created_at, action, source, member_count, schedule_count, assignment_count, snapshot_json
         FROM history_snapshots
         WHERE id = ?`,
      )
      .get(id) as (HistoryRow & { snapshot_json: string }) | undefined;

    if (!row) return null;

    let beforePayload: SnapshotPayload;
    try {
      beforePayload = JSON.parse(row.snapshot_json) as SnapshotPayload;
    } catch {
      throw new Error('Corrupted snapshot data');
    }

    const nextRow = this.db
      .prepare(
        `SELECT id, snapshot_json
         FROM history_snapshots
         WHERE id > ?
         ORDER BY id ASC
         LIMIT 1`,
      )
      .get(id) as { id: number; snapshot_json: string } | undefined;

    let afterPayload: SnapshotPayload;
    let comparedTo: 'next_snapshot' | 'current';
    let nextSnapshotId: number | null;

    if (nextRow) {
      try {
        afterPayload = JSON.parse(nextRow.snapshot_json) as SnapshotPayload;
      } catch {
        throw new Error('Corrupted snapshot data');
      }
      comparedTo = 'next_snapshot';
      nextSnapshotId = nextRow.id;
    } else {
      afterPayload = this.buildSnapshotPayload();
      comparedTo = 'current';
      nextSnapshotId = null;
    }

    const diff = computeSnapshotDiff(beforePayload, afterPayload);

    return {
      id: row.id,
      createdAt: row.created_at,
      action: row.action,
      source: (row.source === 'mcp' || row.source === 'system'
        ? row.source
        : 'web') as HistorySource,
      summary: {
        members: row.member_count,
        schedules: row.schedule_count,
        assignments: row.assignment_count,
      },
      comparedTo,
      nextSnapshotId,
      diff,
    };
  }

  restoreSnapshot(id: number, source: HistorySource = 'web'): RestoreSnapshotResult | null {
    const row = this.db
      .prepare('SELECT id, snapshot_json FROM history_snapshots WHERE id = ?')
      .get(id) as { id: number; snapshot_json: string } | undefined;

    if (!row) return null;

    let payload: SnapshotPayload;
    try {
      payload = JSON.parse(row.snapshot_json) as SnapshotPayload;
    } catch {
      throw new Error('Corrupted snapshot data');
    }

    // 復元直前の状態を自動バックアップ（復元自体もやり直せるようにする）
    const backup = this.saveSnapshot(`restore_backup:#${id}`, source);

    // members.spouse_id の自己参照があるため、復元トランザクション中だけ外部キー制約を一時無効化する
    this.db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.db.transaction(() => {
        this.db.exec(
          'DELETE FROM assignments; DELETE FROM schedules; DELETE FROM member_unavailabilities; DELETE FROM members;',
        );

        const insertMember = this.db.prepare(
          `INSERT INTO members
            (id, name, gender, language, grade_group, member_type, same_gender_only, spouse_id, available_dates, is_active, notes, exclude_from_auto_assign, unavailable_weeks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const m of payload.members) {
          insertMember.run(
            m.id,
            m.name,
            m.gender,
            m.language,
            m.grade_group,
            m.member_type,
            m.same_gender_only,
            m.spouse_id ?? null,
            m.available_dates ?? null,
            m.is_active,
            m.notes ?? '',
            m.exclude_from_auto_assign ?? 0,
            m.unavailable_weeks ?? '[]',
          );
        }

        if (payload.member_unavailabilities && payload.member_unavailabilities.length > 0) {
          const insertUnavail = this.db.prepare(
            `INSERT INTO member_unavailabilities (id, member_id, start_date, end_date, reason)
             VALUES (?, ?, ?, ?, ?)`,
          );
          for (const u of payload.member_unavailabilities) {
            insertUnavail.run(u.id, u.member_id, u.start_date, u.end_date, u.reason ?? '');
          }
        }

        const insertSchedule = this.db.prepare(
          `INSERT INTO schedules
            (id, date, is_excluded, year, is_event, is_split_class, split_type, is_ebt, event_name_ja, event_name_en, note_ja, note_en, leader_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const s of payload.schedules) {
          insertSchedule.run(
            s.id,
            s.date,
            s.is_excluded,
            s.year,
            s.is_event ?? 0,
            s.is_split_class ?? 0,
            s.split_type ?? null,
            s.is_ebt ?? 0,
            s.event_name_ja ?? null,
            s.event_name_en ?? null,
            s.note_ja ?? null,
            s.note_en ?? null,
            s.leader_count ?? 3,
          );
        }

        const insertAssignment = this.db.prepare(
          `INSERT INTO assignments
            (id, schedule_id, group_number, member_id_1, member_id_2, member_id_3, member_id_4)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const a of payload.assignments) {
          insertAssignment.run(
            a.id,
            a.schedule_id,
            a.group_number,
            a.member_id_1 ?? null,
            a.member_id_2 ?? null,
            a.member_id_3 ?? null,
            a.member_id_4 ?? null,
          );
        }
      })();
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON');
    }

    return {
      restoredId: id,
      backupId: backup.id,
      summary: {
        members: payload.members.length,
        schedules: payload.schedules.length,
        assignments: payload.assignments.length,
      },
    };
  }

  private pruneOldSnapshots(): void {
    this.db
      .prepare(
        `DELETE FROM history_snapshots
         WHERE id NOT IN (
           SELECT id FROM history_snapshots ORDER BY id DESC LIMIT ?
         )`,
      )
      .run(this.maxSnapshots);
  }
}
