import { describe, it, expect } from 'vitest';
import { getAssignmentCounts } from '@application/use-cases/get-assignment-counts';
import { Member } from '@domain/entities/member';
import { Assignment } from '@domain/entities/assignment';
import { Schedule } from '@domain/entities/schedule';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { MemberId, ScheduleId } from '@shared/types';
import { MemberRepository } from '@domain/repositories/member-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';

function makeMember(name: string, isActive = true): Member {
  const result = Member.create({
    name,
    gender: Gender.MALE,
    language: Language.JAPANESE,
    gradeGroup: GradeGroup.UPPER,
    memberType: MemberType.PARENT_SINGLE,
    sameGenderOnly: false,
    spouseId: null,
    availableDates: null,
  });
  if (!result.ok) throw new Error('Failed to create member');
  if (!isActive) return result.value.deactivate();
  return result.value;
}

function createMockMemberRepo(members: Member[]): MemberRepository {
  return {
    save: () => {},
    findById: (id: MemberId) => members.find((m) => m.id === id) ?? null,
    findAll: () => members,
    findBySpouseId: () => null,
  };
}

function createMockAssignmentRepo(countMap: Map<MemberId, number>): AssignmentRepository {
  return {
    save: () => {},
    findById: () => null,
    findByScheduleId: () => [],
    findByScheduleIds: () => [],
    findByMemberAndFiscalYear: () => [],
    countByMember: () => 0,
    countAllByFiscalYear: () => countMap,
    deleteByScheduleId: () => {},
    deleteByScheduleIds: () => {},
  };
}

describe('getAssignmentCounts', () => {
  it('returns counts sorted by descending count', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');
    const m3 = makeMember('Charlie');

    const countMap = new Map<MemberId, number>([
      [m1.id, 2],
      [m2.id, 5],
      [m3.id, 3],
    ]);

    const result = getAssignmentCounts(
      2026,
      createMockMemberRepo([m1, m2, m3]),
      createMockAssignmentRepo(countMap),
    );

    expect(result.fiscalYear).toBe(2026);
    expect(result.members.map((m) => m.name)).toEqual(['Bob', 'Charlie', 'Alice']);
    expect(result.members.map((m) => m.count)).toEqual([5, 3, 2]);
  });

  it('computes correct summary', () => {
    const m1 = makeMember('Alice');
    const m2 = makeMember('Bob');

    const countMap = new Map<MemberId, number>([
      [m1.id, 2],
      [m2.id, 6],
    ]);

    const result = getAssignmentCounts(
      2026,
      createMockMemberRepo([m1, m2]),
      createMockAssignmentRepo(countMap),
    );

    expect(result.summary.max).toEqual({ count: 6, memberName: 'Bob' });
    expect(result.summary.min).toEqual({ count: 2, memberName: 'Alice' });
    expect(result.summary.average).toBe(4);
  });

  it('includes inactive members with assignments', () => {
    const m1 = makeMember('Active');
    const m2 = makeMember('Inactive', false);

    const countMap = new Map<MemberId, number>([
      [m1.id, 3],
      [m2.id, 1],
    ]);

    const result = getAssignmentCounts(
      2026,
      createMockMemberRepo([m1, m2]),
      createMockAssignmentRepo(countMap),
    );

    expect(result.members).toHaveLength(2);
    expect(result.members.find((m) => m.name === 'Inactive')?.count).toBe(1);
  });

  it('returns empty result when no members', () => {
    const result = getAssignmentCounts(
      2026,
      createMockMemberRepo([]),
      createMockAssignmentRepo(new Map()),
    );

    expect(result.members).toHaveLength(0);
    expect(result.summary.average).toBe(0);
  });

  it('returns unassignedWeeks: 0 without scheduleRepo', () => {
    const m1 = makeMember('Alice');
    const countMap = new Map<MemberId, number>([[m1.id, 1]]);

    const result = getAssignmentCounts(
      2026,
      createMockMemberRepo([m1]),
      createMockAssignmentRepo(countMap),
    );

    expect(result.unassignedWeeks).toBe(0);
  });

  describe('unassignedWeeks with scheduleRepo', () => {
    function makeSchedule(date: string, excluded = false): Schedule {
      const r = Schedule.create(date);
      if (!r.ok) throw new Error('Failed to create schedule');
      return excluded ? r.value.setExcluded(true) : r.value;
    }

    function createMockScheduleRepo(schedules: Schedule[]): ScheduleRepository {
      return {
        save: () => {},
        findById: (id: ScheduleId) => schedules.find((s) => s.id === id) ?? null,
        findByDate: () => null,
        findByMonth: () => [],
        findByFiscalYear: () => schedules,
        findFromDate: (startDate: string) => schedules.filter((s) => s.date >= startDate),
      };
    }

    function createAssignmentRepoWithScheduleData(
      countMap: Map<MemberId, number>,
      assignments: Assignment[],
    ): AssignmentRepository {
      return {
        ...createMockAssignmentRepo(countMap),
        findByScheduleIds: (sids: ScheduleId[]) =>
          assignments.filter((a) => sids.includes(a.scheduleId)),
      };
    }

    it('returns 0 when all active schedules have assignments', () => {
      const m1 = makeMember('Alice');
      const s1 = makeSchedule('2026-04-05');
      const s2 = makeSchedule('2026-04-12');
      const a1 = Assignment.create(s1.id, 1, [m1.id, m1.id]);
      const a2 = Assignment.create(s2.id, 1, [m1.id, m1.id]);

      const result = getAssignmentCounts(
        2026,
        createMockMemberRepo([m1]),
        createAssignmentRepoWithScheduleData(new Map([[m1.id, 2]]), [a1, a2]),
        createMockScheduleRepo([s1, s2]),
      );

      expect(result.unassignedWeeks).toBe(0);
    });

    it('returns correct count for partially assigned schedules', () => {
      const m1 = makeMember('Alice');
      const s1 = makeSchedule('2026-04-05');
      const s2 = makeSchedule('2026-04-12');
      const s3 = makeSchedule('2026-04-19');
      const a1 = Assignment.create(s1.id, 1, [m1.id, m1.id]);

      const result = getAssignmentCounts(
        2026,
        createMockMemberRepo([m1]),
        createAssignmentRepoWithScheduleData(new Map([[m1.id, 1]]), [a1]),
        createMockScheduleRepo([s1, s2, s3]),
      );

      expect(result.unassignedWeeks).toBe(2);
    });

    it('does not count excluded schedules as unassigned', () => {
      const m1 = makeMember('Alice');
      const s1 = makeSchedule('2026-04-05');
      const s2 = makeSchedule('2026-04-12', true); // 除外済み

      const result = getAssignmentCounts(
        2026,
        createMockMemberRepo([m1]),
        createAssignmentRepoWithScheduleData(new Map([[m1.id, 0]]), []),
        createMockScheduleRepo([s1, s2]),
      );

      // s1 だけが有効かつ未割り当てで、s2 は除外済み
      expect(result.unassignedWeeks).toBe(1);
    });

    it('excludes future schedules and assignments after maxDate', () => {
      const m1 = makeMember('Alice');
      const m2 = makeMember('Bob');
      const pastSched = makeSchedule('2026-12-20');
      const todaySched = makeSchedule('2026-12-27');
      const futureSched = makeSchedule('2027-01-10');
      const futureUnassigned = makeSchedule('2027-01-17');

      const aPast = Assignment.create(pastSched.id, 1, [m1.id, m2.id]);
      const aToday = Assignment.create(todaySched.id, 1, [m1.id, m2.id]);
      const aFuture = Assignment.create(futureSched.id, 1, [m2.id, m1.id]);

      const mockRepo: AssignmentRepository = {
        ...createAssignmentRepoWithScheduleData(new Map(), [aPast, aToday, aFuture]),
        countAllByFiscalYear: (_fy: number, maxDate?: string) => {
          const all = [
            { date: pastSched.date, a: aPast },
            { date: todaySched.date, a: aToday },
            { date: futureSched.date, a: aFuture },
          ].filter((x) => !maxDate || x.date <= maxDate);
          const map = new Map<MemberId, number>();
          for (const { a } of all) {
            for (const mid of a.memberIds) map.set(mid, (map.get(mid) ?? 0) + 1);
          }
          return map;
        },
      };

      const schedRepo = createMockScheduleRepo([
        pastSched,
        todaySched,
        futureSched,
        futureUnassigned,
      ]);

      // maxDate = 2026-12-27 → 未来分 (2027-01-10, 2027-01-17) は回数・実績担当日・未割当週には含めず、
      // 展開表示用の upcomingDates に未来の予定日として返す
      const pastOnly = getAssignmentCounts(
        2026,
        createMockMemberRepo([m1, m2]),
        mockRepo,
        schedRepo,
        {
          maxDate: '2026-12-27',
        },
      );
      expect(pastOnly.members.find((m) => m.id === m1.id)?.count).toBe(2);
      expect(
        pastOnly.members.find((m) => m.id === m1.id)?.assignedDates?.map((d) => d.date),
      ).toEqual(['2026-12-20', '2026-12-27']);
      expect(
        pastOnly.members.find((m) => m.id === m1.id)?.upcomingDates?.map((d) => d.date),
      ).toEqual(['2027-01-10']);
      expect(pastOnly.unassignedWeeks).toBe(0);

      // maxDate = null → 未来分も実績側に含める（upcomingDates は空）
      const withFuture = getAssignmentCounts(
        2026,
        createMockMemberRepo([m1, m2]),
        mockRepo,
        schedRepo,
        { maxDate: null },
      );
      expect(withFuture.members.find((m) => m.id === m1.id)?.count).toBe(3);
      expect(withFuture.members.find((m) => m.id === m1.id)?.upcomingDates).toEqual([]);
      expect(withFuture.unassignedWeeks).toBe(1);
    });
  });
});
