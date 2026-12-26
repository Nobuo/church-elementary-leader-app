import type { AppDatabase } from './app-database.js';
import { MemberId, asMemberId } from '@shared/types';
import { Member, MemberUnavailability } from '@domain/entities/member';
import { MemberRepository } from '@domain/repositories/member-repository';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';

interface MemberRow {
  id: string;
  name: string;
  notes: string | null;
  gender: string;
  language: string;
  grade_group: string;
  member_type: string;
  same_gender_only: number;
  spouse_id: string | null;
  available_dates: string | null;
  is_active: number;
  exclude_from_auto_assign?: number;
  unavailable_weeks?: string | null;
}

interface MemberUnavailabilityRow {
  id: string;
  member_id: string;
  start_date: string;
  end_date: string;
  reason: string;
}

function parseAvailableDates(json: string | null, memberId: string): string[] | null {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    console.warn(`Invalid JSON in available_dates for member ${memberId}`);
    return null;
  }
}

function parseUnavailableWeeks(json: string | null | undefined, memberId: string): number[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5)
      .sort((a, b) => a - b);
  } catch {
    console.warn(`Invalid JSON in unavailable_weeks for member ${memberId}`);
    return [];
  }
}

function rowToMember(row: MemberRow, unavailablePeriods: MemberUnavailability[]): Member {
  return Member.reconstruct({
    id: asMemberId(row.id),
    name: row.name,
    notes: row.notes ?? '',
    gender: row.gender as Gender,
    language: row.language as Language,
    gradeGroup: row.grade_group as GradeGroup,
    memberType: row.member_type as MemberType,
    sameGenderOnly: row.same_gender_only === 1,
    spouseId: row.spouse_id ? asMemberId(row.spouse_id) : null,
    availableDates: parseAvailableDates(row.available_dates, row.id),
    unavailablePeriods,
    unavailableWeeks: parseUnavailableWeeks(row.unavailable_weeks, row.id),
    isActive: row.is_active === 1,
    excludeFromAutoAssign: row.exclude_from_auto_assign === 1,
  });
}

export class SqliteMemberRepository implements MemberRepository {
  constructor(private db: AppDatabase) {}

  private loadUnavailabilitiesForMember(memberId: string): MemberUnavailability[] {
    const rows = this.db
      .prepare(
        `SELECT id, member_id, start_date, end_date, reason
         FROM member_unavailabilities
         WHERE member_id = ?
         ORDER BY start_date ASC, end_date ASC, id ASC`,
      )
      .all(memberId) as MemberUnavailabilityRow[];

    return rows.map((r) => ({
      id: r.id,
      startDate: r.start_date,
      endDate: r.end_date,
      reason: r.reason ?? '',
    }));
  }

  private loadAllUnavailabilitiesByMember(): Map<string, MemberUnavailability[]> {
    const rows = this.db
      .prepare(
        `SELECT id, member_id, start_date, end_date, reason
         FROM member_unavailabilities
         ORDER BY start_date ASC, end_date ASC, id ASC`,
      )
      .all() as MemberUnavailabilityRow[];

    const byMember = new Map<string, MemberUnavailability[]>();
    for (const r of rows) {
      const list = byMember.get(r.member_id) ?? [];
      list.push({
        id: r.id,
        startDate: r.start_date,
        endDate: r.end_date,
        reason: r.reason ?? '',
      });
      byMember.set(r.member_id, list);
    }
    return byMember;
  }

  save(member: Member): void {
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO members (id, name, notes, gender, language, grade_group, member_type, same_gender_only, spouse_id, available_dates, is_active, exclude_from_auto_assign, unavailable_weeks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             notes = excluded.notes,
             gender = excluded.gender,
             language = excluded.language,
             grade_group = excluded.grade_group,
             member_type = excluded.member_type,
             same_gender_only = excluded.same_gender_only,
             spouse_id = excluded.spouse_id,
             available_dates = excluded.available_dates,
             is_active = excluded.is_active,
             exclude_from_auto_assign = excluded.exclude_from_auto_assign,
             unavailable_weeks = excluded.unavailable_weeks`,
        )
        .run(
          member.id,
          member.name,
          member.notes,
          member.gender,
          member.language,
          member.gradeGroup,
          member.memberType,
          member.sameGenderOnly ? 1 : 0,
          member.spouseId,
          member.availableDates ? JSON.stringify(member.availableDates) : null,
          member.isActive ? 1 : 0,
          member.excludeFromAutoAssign ? 1 : 0,
          JSON.stringify(member.unavailableWeeks),
        );

      this.db.prepare('DELETE FROM member_unavailabilities WHERE member_id = ?').run(member.id);

      if (member.unavailablePeriods.length > 0) {
        const insertUnavail = this.db.prepare(
          `INSERT INTO member_unavailabilities (id, member_id, start_date, end_date, reason)
           VALUES (?, ?, ?, ?, ?)`,
        );
        for (const p of member.unavailablePeriods) {
          insertUnavail.run(p.id, member.id, p.startDate, p.endDate, p.reason);
        }
      }
    })();
  }

  findById(id: MemberId): Member | null {
    const row = this.db.prepare('SELECT * FROM members WHERE id = ?').get(id) as
      | MemberRow
      | undefined;
    if (!row) return null;
    return rowToMember(row, this.loadUnavailabilitiesForMember(row.id));
  }

  findAll(activeOnly = true): Member[] {
    const sql = activeOnly ? 'SELECT * FROM members WHERE is_active = 1' : 'SELECT * FROM members';
    const rows = this.db.prepare(sql).all() as MemberRow[];
    const unavailByMember = this.loadAllUnavailabilitiesByMember();
    return rows.map((row) => rowToMember(row, unavailByMember.get(row.id) ?? []));
  }

  findBySpouseId(spouseId: MemberId): Member | null {
    const row = this.db.prepare('SELECT * FROM members WHERE spouse_id = ?').get(spouseId) as
      | MemberRow
      | undefined;
    if (!row) return null;
    return rowToMember(row, this.loadUnavailabilitiesForMember(row.id));
  }
}
