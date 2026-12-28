import type { AppDatabase } from './app-database.js';
import { ScheduleId, asScheduleId } from '@shared/types';
import { Schedule } from '@domain/entities/schedule';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';

interface ScheduleRow {
  id: string;
  date: string;
  is_excluded: number;
  is_event: number;
  is_ebt: number;
  is_split_class: number;
  split_type: string | null;
  event_name_ja: string | null;
  event_name_en: string | null;
  note_ja: string | null;
  note_en: string | null;
  leader_count: number;
  year: number;
}

function rowToSchedule(row: ScheduleRow): Schedule {
  return Schedule.reconstruct({
    id: asScheduleId(row.id),
    date: row.date,
    isExcluded: row.is_excluded === 1,
    isEvent: row.is_event === 1,
    isEbt: row.is_ebt === 1,
    isSplitClass: row.is_split_class === 1,
    splitType: (row.split_type as 'standard' | 'senior_discussion') ?? null,
    eventNameJa: row.event_name_ja,
    eventNameEn: row.event_name_en,
    noteJa: row.note_ja ?? null,
    noteEn: row.note_en ?? null,
    leaderCount: row.leader_count === 4 ? 4 : 3,
    year: row.year,
  });
}

export class SqliteScheduleRepository implements ScheduleRepository {
  constructor(private db: AppDatabase) {}

  save(schedule: Schedule): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO schedules (id, date, is_excluded, is_event, is_ebt, is_split_class, split_type, event_name_ja, event_name_en, note_ja, note_en, leader_count, year)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        schedule.id,
        schedule.date,
        schedule.isExcluded ? 1 : 0,
        schedule.isEvent ? 1 : 0,
        schedule.isEbt ? 1 : 0,
        schedule.isSplitClass ? 1 : 0,
        schedule.splitType,
        schedule.eventNameJa,
        schedule.eventNameEn,
        schedule.noteJa,
        schedule.noteEn,
        schedule.leaderCount,
        schedule.year,
      );
  }

  findById(id: ScheduleId): Schedule | null {
    const row = this.db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as
      | ScheduleRow
      | undefined;
    return row ? rowToSchedule(row) : null;
  }

  findByDate(date: string): Schedule | null {
    const row = this.db.prepare('SELECT * FROM schedules WHERE date = ?').get(date) as
      | ScheduleRow
      | undefined;
    return row ? rowToSchedule(row) : null;
  }

  findByMonth(year: number, month: number): Schedule[] {
    const prefix = `${year}-${String(month).padStart(2, '0')}`;
    const rows = this.db
      .prepare('SELECT * FROM schedules WHERE date LIKE ? ORDER BY date')
      .all(`${prefix}%`) as ScheduleRow[];
    return rows.map(rowToSchedule);
  }

  findByFiscalYear(fiscalYear: number): Schedule[] {
    const rows = this.db
      .prepare('SELECT * FROM schedules WHERE year = ? ORDER BY date')
      .all(fiscalYear) as ScheduleRow[];
    return rows.map(rowToSchedule);
  }

  findFromDate(startDate: string): Schedule[] {
    const rows = this.db
      .prepare('SELECT * FROM schedules WHERE date >= ? ORDER BY date')
      .all(startDate) as ScheduleRow[];
    return rows.map(rowToSchedule);
  }
}
