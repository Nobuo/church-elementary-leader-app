import { describe, it, expect } from 'vitest';
import { Member } from '@domain/entities/member';
import { Schedule } from '@domain/entities/schedule';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { MemberId, createMemberId } from '@shared/types';
import { ViolationType } from '@domain/value-objects/constraint-violation';
import { generateAssignments } from '@domain/services/assignment-generator';
import { Assignment } from '@domain/entities/assignment';

function makeMember(
  name: string,
  overrides: Partial<Parameters<typeof Member.create>[0]> = {},
): Member {
  const result = Member.create({
    name,
    gender: Gender.MALE,
    language: Language.BOTH,
    gradeGroup: GradeGroup.UPPER,
    memberType: MemberType.PARENT_SINGLE,
    sameGenderOnly: false,
    spouseId: null,
    availableDates: null,
    ...overrides,
  });
  if (!result.ok) throw new Error(`Failed to create member ${name}`);
  return result.value;
}

function makeSchedule(date: string): Schedule {
  const result = Schedule.create(date);
  if (!result.ok) throw new Error(`Failed to create schedule ${date}: ${result.error}`);
  return result.value;
}

function makeSplitSchedule(date: string): Schedule {
  return makeSchedule(date).toggleSplitClass();
}

describe('generateAssignments', () => {
  describe('split-class day (2 groups × 2 members)', () => {
    it('generates assignments for a month with enough members', () => {
      const members = [
        makeMember('Upper-JP-M-1', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          gender: Gender.MALE,
        }),
        makeMember('Upper-EN-F-1', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          gender: Gender.FEMALE,
        }),
        makeMember('Upper-JP-M-2', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          gender: Gender.MALE,
        }),
        makeMember('Upper-EN-F-2', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          gender: Gender.FEMALE,
        }),
        makeMember('Lower-JP-M-1', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.JAPANESE,
          gender: Gender.MALE,
        }),
        makeMember('Lower-EN-F-1', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.ENGLISH,
          gender: Gender.FEMALE,
        }),
        makeMember('Lower-JP-M-2', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.JAPANESE,
          gender: Gender.MALE,
        }),
        makeMember('Lower-EN-F-2', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.ENGLISH,
          gender: Gender.FEMALE,
        }),
      ];

      const schedules = [makeSplitSchedule('2026-04-05'), makeSplitSchedule('2026-04-12')];
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(schedules, members, [], counts);

      // 2日 × 2グループ = 割り当て4件
      expect(assignments.length).toBe(4);
      for (const a of assignments) {
        expect(a.memberIds.length).toBe(2);
      }

      const day1 = assignments.filter((a) => a.scheduleId === schedules[0].id);
      const day2 = assignments.filter((a) => a.scheduleId === schedules[1].id);
      expect(day1.length).toBe(2);
      expect(day2.length).toBe(2);
      expect(day1.map((a) => a.groupNumber).sort()).toEqual([1, 2]);
    });

    it('handles language balance in groups', () => {
      const members = [
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [makeSplitSchedule('2026-04-05')];
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(schedules, members, [], counts);

      for (const a of assignments) {
        const assignedMembers = a.memberIds.map((mid) => members.find((m) => m.id === mid)!);
        const hasJP = assignedMembers.some(
          (m) => m.language === Language.JAPANESE || m.language === Language.BOTH,
        );
        const hasEN = assignedMembers.some(
          (m) => m.language === Language.ENGLISH || m.language === Language.BOTH,
        );
        expect(hasJP).toBe(true);
        expect(hasEN).toBe(true);
      }
    });

    it('groups members by grade: group 1 = UPPER, group 2 = LOWER (T1, T2)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      for (const a of assignments) {
        if (a.groupNumber === 1) {
          for (const mid of a.memberIds) {
            const m = members.find((mem) => mem.id === mid)!;
            expect(m.gradeGroup).toBe(GradeGroup.UPPER);
          }
        } else {
          for (const mid of a.memberIds) {
            const m = members.find((mem) => mem.id === mid)!;
            expect(m.gradeGroup).toBe(GradeGroup.LOWER);
          }
        }
      }
    });

    it('does not cross on split-class day when each grade has enough BOTH (T3)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      for (const a of assignments) {
        const expectedGrade = a.groupNumber === 1 ? GradeGroup.UPPER : GradeGroup.LOWER;
        for (const mid of a.memberIds) {
          const m = members.find((mem) => mem.id === mid)!;
          expect(m.gradeGroup).toBe(expectedGrade);
        }
      }
    });

    it('allows BOTH members to cross from UPPER to LOWER group on split-class days when LOWER lacks bilinguals (T4)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-3', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments, violations } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(2);
      const classViolations = violations.filter(
        (v) => v.type === ViolationType.CLASS_LANGUAGE_COVERAGE,
      );
      expect(classViolations).toHaveLength(0);
    });

    it('allows BOTH members to cross from LOWER to UPPER group on split-class days when UPPER lacks bilinguals (T6)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-BOTH-2', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-BOTH-3', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBeGreaterThan(0);

      const group1 = assignments.find((a) => a.groupNumber === 1);
      expect(group1).toBeDefined();
      if (group1) {
        const lowerBothInGroup1 = group1.memberIds.some((mid) => {
          const m = members.find((mem) => mem.id === mid);
          return m?.gradeGroup === GradeGroup.LOWER && m?.language === Language.BOTH;
        });
        expect(lowerBothInGroup1).toBe(true);
      }
    });

    it('does not allow non-BOTH members to cross grade groups even on split-class days (T5)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-3', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      const nonBothUpper = members.find((m) => m.name === 'U-JP-1')!;
      const group2 = assignments.filter((a) => a.groupNumber === 2);
      for (const a of group2) {
        expect(a.memberIds).not.toContain(nonBothUpper.id);
      }
    });
  });

  describe('combined day (1 group × 3 members)', () => {
    it('generates 1 assignment with 3 members per combined day', () => {
      const members = [
        makeMember('M1-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('M2-EN', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('M3-BOTH', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('M4-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('M5-EN', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
      ];

      const schedules = [makeSchedule('2026-04-05'), makeSchedule('2026-04-12')];
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(schedules, members, [], counts);

      // 合同日2日 × 1グループ = 割り当て2件
      expect(assignments.length).toBe(2);
      for (const a of assignments) {
        expect(a.memberIds.length).toBe(3);
        expect(a.groupNumber).toBe(1);
      }
    });

    it('mixes UPPER and LOWER members on combined days', () => {
      const members = [
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('U-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('L-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-BOTH', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
      ];

      const schedule = makeSchedule('2026-04-05');

      // 多数回実行すると、同じグループ内に UPPER と LOWER の両方が現れるはず
      let hasMixed = false;
      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);
        const a = assignments[0];
        const grades = a.memberIds.map((mid) => members.find((m) => m.id === mid)!.gradeGroup);
        if (grades.includes(GradeGroup.UPPER) && grades.includes(GradeGroup.LOWER)) {
          hasMixed = true;
          break;
        }
      }
      expect(hasMixed).toBe(true);
    });

    it('ensures language balance in 3-member combined group', () => {
      const members = [
        makeMember('M1-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('M2-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('M3-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('M4-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('M5-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
      ];

      const schedule = makeSchedule('2026-04-05');

      for (let run = 0; run < 30; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);

        for (const a of assignments) {
          const groupMembers = a.memberIds.map((mid) => members.find((m) => m.id === mid)!);
          const hasJP = groupMembers.some(
            (m) => m.language === Language.JAPANESE || m.language === Language.BOTH,
          );
          const hasEN = groupMembers.some(
            (m) => m.language === Language.ENGLISH || m.language === Language.BOTH,
          );
          expect(hasJP).toBe(true);
          expect(hasEN).toBe(true);
        }
      }
    });

    it('合同日: sameGenderOnly女性が女性多数派グループに配置される', () => {
      // 女性（SGO）+ 男性 + 女性 = 女性2:男性1 → 女性が多数派なのでOK
      const members = [
        makeMember('M1-F-SGO', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.BOTH,
          gender: Gender.FEMALE,
          sameGenderOnly: true,
        }),
        makeMember('M2-M', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          gender: Gender.MALE,
        }),
        makeMember('M3-F', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.ENGLISH,
          gender: Gender.FEMALE,
        }),
      ];

      const schedule = makeSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(1);
      expect(assignments[0].memberIds.length).toBe(3);
    });

    it('合同日: sameGenderOnly女性が男性多数派グループに配置されない', () => {
      // メンバー4名: 女性（SGO）、男性、男性、女性（BOTH）
      // 最適な3人組では、女性（SGO）を男性2名と一緒にしないはず
      const members = [
        makeMember('F-SGO', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.BOTH,
          gender: Gender.FEMALE,
          sameGenderOnly: true,
        }),
        makeMember('M1', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          gender: Gender.MALE,
        }),
        makeMember('M2', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.ENGLISH,
          gender: Gender.MALE,
        }),
        makeMember('F2', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.BOTH,
          gender: Gender.FEMALE,
        }),
      ];

      const schedule = makeSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(1);

      const fSgo = members.find((m) => m.name === 'F-SGO')!;
      const assigned = assignments[0].memberIds;
      if (assigned.includes(fSgo.id)) {
        // F-SGO が割り当てられる場合、少なくとも他の女性1名と同組である必要がある（多数派）
        const femaleCount = assigned.filter(
          (id) => members.find((m) => m.id === id)?.gender === Gender.FEMALE,
        ).length;
        expect(femaleCount).toBeGreaterThan(assigned.length / 2);
      }
    });

    it('avoids spouses in the same combined group', () => {
      const spouseId1 = createMemberId();
      const spouseId2 = createMemberId();

      const m1 = Member.reconstruct({
        id: spouseId1,
        name: 'Husband',
        notes: '',
        gender: Gender.MALE,
        language: Language.BOTH,
        gradeGroup: GradeGroup.UPPER,
        memberType: MemberType.PARENT_COUPLE,
        sameGenderOnly: false,
        spouseId: spouseId2,
        availableDates: null,
        isActive: true,
      });
      const m2 = Member.reconstruct({
        id: spouseId2,
        name: 'Wife',
        notes: '',
        gender: Gender.FEMALE,
        language: Language.BOTH,
        gradeGroup: GradeGroup.LOWER,
        memberType: MemberType.PARENT_COUPLE,
        sameGenderOnly: false,
        spouseId: spouseId1,
        availableDates: null,
        isActive: true,
      });
      const m3 = makeMember('Other-1', { language: Language.BOTH });
      const m4 = makeMember('Other-2', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH });
      const m5 = makeMember('Other-3', { language: Language.JAPANESE });

      const members = [m1, m2, m3, m4, m5];
      const schedule = makeSchedule('2026-04-05');

      let spousesTogether = 0;
      for (let run = 0; run < 30; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);
        for (const a of assignments) {
          if (a.memberIds.includes(spouseId1) && a.memberIds.includes(spouseId2)) {
            spousesTogether++;
          }
        }
      }
      // 配偶者同士はほぼ同組にならないはず（ペナルティ +30）
      expect(spousesTogether).toBeLessThan(3);
    });

    it('applies BOTH conservation on combined days', () => {
      const members = [
        makeMember('M1-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('M2-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('M3-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('M4-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('M5-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('M6-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSchedule('2026-04-05');
      let bothCount0 = 0;
      let bothCount1 = 0;
      let bothCount2 = 0;
      const runs = 50;

      for (let run = 0; run < runs; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);
        const a = assignments[0];
        const bc = a.memberIds.filter((mid) => {
          const m = members.find((mem) => mem.id === mid);
          return m?.language === Language.BOTH;
        }).length;
        if (bc === 0) bothCount0++;
        if (bc === 1) bothCount1++;
        if (bc === 2) bothCount2++;
      }

      // BOTH温存: BOTHが少ない組み合わせを優先する（BOTH 1名につき +3）
      // BOTHが0名または1名のグループは、2名のグループよりかなり多くなるはず
      expect(bothCount0 + bothCount1).toBeGreaterThan(bothCount2);
    });

    it('excludes HELPER members on event days (combined)', () => {
      const members = [
        makeMember('M1-JP-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M2-EN-Helper', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.HELPER,
        }),
        makeMember('M3-EN-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M4-JP-Parent', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M5-BOTH-Parent', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.BOTH,
          memberType: MemberType.PARENT_SINGLE,
        }),
      ];

      const schedule = makeSchedule('2026-04-05').toggleEvent();
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);

      const helperIds = new Set(
        members.filter((m) => m.memberType === MemberType.HELPER).map((m) => m.id),
      );
      for (const a of assignments) {
        for (const mid of a.memberIds) {
          expect(helperIds.has(mid)).toBe(false);
        }
      }
    });

    it('not enough members for combined day produces violation', () => {
      const members = [
        makeMember('M1', { language: Language.BOTH }),
        makeMember('M2', { language: Language.BOTH }),
      ];

      const schedule = makeSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments, violations } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(0);
      expect(violations.length).toBeGreaterThan(0);
    });
  });

  describe('mixed schedule (combined + split)', () => {
    it('combined days produce 3-member groups, split days produce 2-member groups', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
      ];

      const combinedSchedule = makeSchedule('2026-04-05');
      const splitSchedule = makeSplitSchedule('2026-04-12');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(
        [combinedSchedule, splitSchedule],
        members,
        [],
        counts,
      );

      const combinedAssignments = assignments.filter((a) => a.scheduleId === combinedSchedule.id);
      const splitAssignments = assignments.filter((a) => a.scheduleId === splitSchedule.id);

      // 合同日: 1グループ × 3名
      expect(combinedAssignments.length).toBe(1);
      expect(combinedAssignments[0].memberIds.length).toBe(3);
      expect(combinedAssignments[0].groupNumber).toBe(1);

      // 分級日: 2グループ × 2名
      expect(splitAssignments.length).toBe(2);
      for (const a of splitAssignments) {
        expect(a.memberIds.length).toBe(2);
      }
      expect(splitAssignments.map((a) => a.groupNumber).sort()).toEqual([1, 2]);
    });

    it('no UPPER BOTH member repeats across 4 dates with mix of combined/split', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-3', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-4', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-5', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-3', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-4', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-5', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-6', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-7', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-8', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-BOTH-2', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-JP-3', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-JP-4', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-EN-2', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-EN-3', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-EN-4', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [
        makeSchedule('2026-04-05'), // 合同日
        makeSplitSchedule('2026-04-12'), // 分級日
        makeSplitSchedule('2026-04-19'), // 分級日
        makeSchedule('2026-04-26'), // 合同日
      ];

      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(schedules, members, [], counts);

      // UPPER の BOTH メンバーは、全グループを通じて各自最大1回まで割り当てられるはず
      const upperBothIds = new Set(
        members
          .filter((m) => m.gradeGroup === GradeGroup.UPPER && m.language === Language.BOTH)
          .map((m) => m.id),
      );
      const upperBothCounts = new Map<string, number>();
      for (const a of assignments) {
        for (const mid of a.memberIds) {
          if (upperBothIds.has(mid)) {
            upperBothCounts.set(mid, (upperBothCounts.get(mid) ?? 0) + 1);
          }
        }
      }

      for (const [, count] of upperBothCounts) {
        expect(count).toBe(1);
      }
    });
  });

  describe('BOTH conservation (split-class)', () => {
    it('prefers BOTH+JP over BOTH+BOTH in Group 1 on split-class days (T3)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      const group1 = assignments.find((a) => a.groupNumber === 1);
      expect(group1).toBeDefined();
      if (group1) {
        const bothCount = group1.memberIds.filter((mid) => {
          const m = members.find((mem) => mem.id === mid);
          return m?.language === Language.BOTH;
        }).length;
        expect(bothCount).toBe(1);
      }
    });

    it('Group 2 has no BOTH preference, hard constraint ensures coverage (T4)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { violations } = generateAssignments([schedule], members, [], counts);
      const classViolations = violations.filter(
        (v) => v.type === ViolationType.CLASS_LANGUAGE_COVERAGE,
      );
      expect(classViolations).toHaveLength(0);
    });

    it('Group 2 hard constraint forces BOTH when G1 has only 1 BOTH (T5)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments, violations } = generateAssignments([schedule], members, [], counts);

      const group2 = assignments.find((a) => a.groupNumber === 2);
      expect(group2).toBeDefined();
      if (group2) {
        const hasBoth = group2.memberIds.some((mid) => {
          const m = members.find((mem) => mem.id === mid);
          return m?.language === Language.BOTH;
        });
        expect(hasBoth).toBe(true);
      }

      const classViolations = violations.filter(
        (v) => v.type === ViolationType.CLASS_LANGUAGE_COVERAGE,
      );
      expect(classViolations).toHaveLength(0);
    });
  });

  describe('ANY grade group (split-class)', () => {
    it('ANY member appears in both UPPER and LOWER pools (T1)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('ANY-EN-1', { gradeGroup: GradeGroup.ANY, language: Language.ENGLISH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const anyMember = members.find((m) => m.name === 'ANY-EN-1')!;

      let inGroup1 = false;
      let inGroup2 = false;

      for (let run = 0; run < 30; run++) {
        const runCounts = new Map<MemberId, number>();
        members.forEach((m) => runCounts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], runCounts);
        for (const a of assignments) {
          if (a.memberIds.includes(anyMember.id)) {
            if (a.groupNumber === 1) inGroup1 = true;
            if (a.groupNumber === 2) inGroup2 = true;
          }
        }
        if (inGroup1 && inGroup2) break;
      }

      expect(inGroup1).toBe(true);
      expect(inGroup2).toBe(true);
    });

    it('ANY member used in G1 is excluded from G2 on same day via usedIds (T2)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('ANY-EN-1', { gradeGroup: GradeGroup.ANY, language: Language.ENGLISH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');

      for (let run = 0; run < 30; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);

        const anyMember = members.find((m) => m.name === 'ANY-EN-1')!;
        const dayAssignments = assignments.filter((a) => a.scheduleId === schedule.id);
        const appearances = dayAssignments.filter((a) => a.memberIds.includes(anyMember.id));
        expect(appearances.length).toBeLessThanOrEqual(1);
      }
    });

    it('split-class day: ANY+BOTH member contributes to CLASS_LANGUAGE_COVERAGE (T3)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('ANY-BOTH-1', { gradeGroup: GradeGroup.ANY, language: Language.BOTH }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');

      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));

        const { violations } = generateAssignments([schedule], members, [], counts);
        const classViolations = violations.filter(
          (v) => v.type === ViolationType.CLASS_LANGUAGE_COVERAGE,
        );
        expect(classViolations).toHaveLength(0);
      }
    });

    it('existing behavior unchanged when no ANY members present (T4)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(2);

      for (const a of assignments) {
        if (a.groupNumber === 1) {
          for (const mid of a.memberIds) {
            const m = members.find((mem) => mem.id === mid)!;
            expect(m.gradeGroup).toBe(GradeGroup.UPPER);
          }
        } else {
          for (const mid of a.memberIds) {
            const m = members.find((mem) => mem.id === mid)!;
            expect(m.gradeGroup).toBe(GradeGroup.LOWER);
          }
        }
      }
    });
  });

  describe('HELPER deferral (split-class)', () => {
    it('defers HELPER on subsequent days after already assigned (T1)', () => {
      const members = [
        makeMember('U-JP-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-EN-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-JP-Parent2', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-EN-Helper', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.HELPER,
        }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-2', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [makeSplitSchedule('2026-04-05'), makeSplitSchedule('2026-04-12')];
      const helperId = members.find((m) => m.name === 'U-EN-Helper')!.id;
      let helperBothDaysCount = 0;
      const runs = 50;

      for (let run = 0; run < runs; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments(schedules, members, [], counts);
        const helperAssignments = assignments.filter(
          (a) => a.groupNumber === 1 && a.memberIds.includes(helperId),
        );
        if (helperAssignments.length === 2) {
          helperBothDaysCount++;
        }
      }

      expect(helperBothDaysCount).toBeLessThan(runs * 0.4);
    });

    it('selects HELPER when their count is sufficiently lower than parents (T2)', () => {
      const members = [
        makeMember('U-JP-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-EN-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-EN-Helper', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.HELPER,
        }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const helperId = members.find((m) => m.name === 'U-EN-Helper')!.id;
      let helperSelectedCount = 0;
      const runs = 30;

      for (let run = 0; run < runs; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        counts.set(members[0].id, 2);
        counts.set(members[1].id, 2);

        const { assignments } = generateAssignments([schedule], members, [], counts);
        const group1 = assignments.find((a) => a.groupNumber === 1);
        if (group1?.memberIds.includes(helperId)) {
          helperSelectedCount++;
        }
      }

      expect(helperSelectedCount).toBeGreaterThan(runs * 0.7);
    });

    it('enforces max 1 assignment per month for HELPER on split-class days and allows UPPER BOTH crossover', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-3', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-3', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-Helper', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.BOTH,
          memberType: MemberType.HELPER,
        }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
      ];

      const schedules = [
        makeSplitSchedule('2027-01-10'),
        makeSplitSchedule('2027-01-17'),
        makeSplitSchedule('2027-01-24'),
      ];
      const helperId = members.find((m) => m.name === 'L-BOTH-Helper')!.id;

      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments, violations } = generateAssignments(schedules, members, [], counts);

        expect(assignments).toHaveLength(6); // 3 split days × 2 groups
        const helperCount = assignments.filter((a) => a.memberIds.includes(helperId)).length;
        expect(helperCount).toBeLessThanOrEqual(1);

        const classLangViolations = violations.filter(
          (v) => v.type === ViolationType.CLASS_LANGUAGE_COVERAGE,
        );
        expect(classLangViolations).toHaveLength(0);
      }
    });

    it('enforces max 1 assignment per month for HELPER on combined days and respects existing same-month assignments', () => {
      const members = [
        makeMember('Helper-1', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.BOTH,
          memberType: MemberType.HELPER,
        }),
        makeMember('P-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('P-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('P-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('P-EN-2', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('P-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
      ];

      const sched1 = makeSchedule('2027-01-10');
      const sched2 = makeSchedule('2027-01-17');
      const sched3 = makeSchedule('2027-01-24');
      const febSched = makeSchedule('2027-02-07');
      const helperId = members[0].id;

      // 1/10 に既に割り当て済みの状態で 1/17・1/24 を差分生成しても HELPER は選ばれない
      const existingJan = [
        Assignment.create(sched1.id, 1, [helperId, members[1].id, members[2].id]),
      ];
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));
      counts.set(helperId, 1);

      const { assignments: janRest } = generateAssignments(
        [sched2, sched3],
        members,
        existingJan,
        counts,
        [sched1, sched2, sched3],
      );
      expect(janRest).toHaveLength(2);
      for (const a of janRest) {
        expect(a.memberIds).not.toContain(helperId);
      }

      // 翌月（2月）では HELPER は除外されず再び割り当て候補になる（3名ちょうどで編成成功する）
      const { assignments: febAssigns } = generateAssignments(
        [febSched],
        members.slice(0, 3),
        existingJan,
        counts,
        [sched1, febSched],
      );
      expect(febAssigns).toHaveLength(1);
      expect(febAssigns[0].memberIds).toContain(helperId);
    });

    it('hard constraints are always respected despite helper deferral (T3)', () => {
      const members = [
        makeMember('U-BOTH-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.BOTH,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-JP-Parent', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('U-EN-Helper', {
          gradeGroup: GradeGroup.UPPER,
          language: Language.ENGLISH,
          memberType: MemberType.HELPER,
        }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      for (let run = 0; run < 50; run++) {
        const schedule = makeSplitSchedule('2026-04-05');
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);

        for (const a of assignments) {
          const groupMembers = a.memberIds.map((mid) => members.find((m) => m.id === mid)!);
          const hasJP = groupMembers.some(
            (m) => m.language === Language.JAPANESE || m.language === Language.BOTH,
          );
          const hasEN = groupMembers.some(
            (m) => m.language === Language.ENGLISH || m.language === Language.BOTH,
          );
          expect(hasJP).toBe(true);
          expect(hasEN).toBe(true);
        }
      }
    });
  });

  describe('pool-relative distribution (split-class)', () => {
    it('pool-uniform counts produce no distribution penalty bias (T1)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-2', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.filter((m) => m.gradeGroup === GradeGroup.UPPER).forEach((m) => counts.set(m.id, 3));
      members.filter((m) => m.gradeGroup === GradeGroup.LOWER).forEach((m) => counts.set(m.id, 5));

      const g2Pairs = new Set<string>();
      for (let run = 0; run < 30; run++) {
        const runCounts = new Map(counts);
        const { assignments } = generateAssignments([schedule], members, [], runCounts);
        const group2 = assignments.find((a) => a.groupNumber === 2);
        if (group2) {
          g2Pairs.add([...group2.memberIds].sort().join(','));
        }
      }

      expect(g2Pairs.size).toBeGreaterThanOrEqual(2);
    });

    it('lower count member in pool is preferred over higher count (T2)', () => {
      const members = [
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-High', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('U-EN-Low', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const highMember = members.find((m) => m.name === 'U-EN-High')!;
      const lowMember = members.find((m) => m.name === 'U-EN-Low')!;

      let lowSelected = 0;
      const runs = 20;
      for (let run = 0; run < runs; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        counts.set(highMember.id, 3);

        const { assignments } = generateAssignments([schedule], members, [], counts);
        const group1 = assignments.find((a) => a.groupNumber === 1);
        if (group1?.memberIds.includes(lowMember.id)) lowSelected++;
      }

      expect(lowSelected).toBeGreaterThan(runs * 0.8);
    });

    it('hard constraints are always respected (T4)', () => {
      const members = [
        makeMember('U-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      for (let run = 0; run < 50; run++) {
        const schedule = makeSplitSchedule('2026-04-05');
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, run % 5));
        const { assignments } = generateAssignments([schedule], members, [], counts);

        for (const a of assignments) {
          const groupMembers = a.memberIds.map((mid) => members.find((m) => m.id === mid)!);
          const hasJP = groupMembers.some(
            (m) => m.language === Language.JAPANESE || m.language === Language.BOTH,
          );
          const hasEN = groupMembers.some(
            (m) => m.language === Language.ENGLISH || m.language === Language.BOTH,
          );
          expect(hasJP).toBe(true);
          expect(hasEN).toBe(true);
        }
      }
    });
  });

  describe('schedule order shuffle', () => {
    it('produces different assignment results across multiple runs (T1)', () => {
      const members = [
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-1', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN-2', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-2', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [
        makeSplitSchedule('2026-04-05'),
        makeSplitSchedule('2026-04-12'),
        makeSplitSchedule('2026-04-19'),
        makeSplitSchedule('2026-04-26'),
      ];

      const results = new Set<string>();
      for (let run = 0; run < 10; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments(schedules, members, [], counts);
        const fingerprint = assignments
          .map((a) => `${a.scheduleId}:${a.groupNumber}:${[...a.memberIds].sort().join(',')}`)
          .sort()
          .join('|');
        results.add(fingerprint);
      }

      expect(results.size).toBeGreaterThanOrEqual(2);
    });

    it('hard constraints are always respected despite schedule shuffle (T2)', () => {
      const members = [
        makeMember('U-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [
        makeSplitSchedule('2026-04-05'),
        makeSplitSchedule('2026-04-12'),
        makeSplitSchedule('2026-04-19'),
      ];

      for (let run = 0; run < 50; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments(schedules, members, [], counts);

        for (const a of assignments) {
          const groupMembers = a.memberIds.map((mid) => members.find((m) => m.id === mid)!);
          const hasJP = groupMembers.some(
            (m) => m.language === Language.JAPANESE || m.language === Language.BOTH,
          );
          const hasEN = groupMembers.some(
            (m) => m.language === Language.ENGLISH || m.language === Language.BOTH,
          );
          expect(hasJP).toBe(true);
          expect(hasEN).toBe(true);
        }
      }
    });

    it('generates assignments for all dates (T3)', () => {
      const members = [
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-EN', { gradeGroup: GradeGroup.UPPER, language: Language.ENGLISH }),
        makeMember('L-JP', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [
        makeSplitSchedule('2026-04-05'),
        makeSplitSchedule('2026-04-12'),
        makeSplitSchedule('2026-04-19'),
      ];

      for (let run = 0; run < 10; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments(schedules, members, [], counts);

        // 3日 × 2グループ = 割り当て6件
        expect(assignments.length).toBe(6);

        for (const s of schedules) {
          const forSchedule = assignments.filter((a) => a.scheduleId === s.id);
          expect(forSchedule.length).toBe(2);
          expect(forSchedule.map((a) => a.groupNumber).sort()).toEqual([1, 2]);
        }
      }
    });
  });

  describe('shuffle tiebreak (split-class)', () => {
    it('produces different pairs across multiple runs when scores are tied (T1)', () => {
      const members = [
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-2', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
      ];

      const schedule = makeSplitSchedule('2026-04-05');
      const selectedPairs = new Set<string>();

      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);
        const group2 = assignments.find((a) => a.groupNumber === 2);
        if (group2) {
          const pairId = [...group2.memberIds].sort().join(',');
          selectedPairs.add(pairId);
        }
      }

      expect(selectedPairs.size).toBeGreaterThanOrEqual(2);
    });

    it('always respects hard constraints despite randomization (T2)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      for (let run = 0; run < 50; run++) {
        const schedule = makeSplitSchedule('2026-04-05');
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));
        const { assignments } = generateAssignments([schedule], members, [], counts);

        for (const a of assignments) {
          const groupMembers = a.memberIds.map((mid) => members.find((m) => m.id === mid)!);
          const hasJP = groupMembers.some(
            (m) => m.language === Language.JAPANESE || m.language === Language.BOTH,
          );
          const hasEN = groupMembers.some(
            (m) => m.language === Language.ENGLISH || m.language === Language.BOTH,
          );
          expect(hasJP).toBe(true);
          expect(hasEN).toBe(true);
        }
      }
    });

    it('equal distribution is maintained despite randomization (T3)', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
        makeMember('L-EN-2', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));
      const highCountMember = members.find((m) => m.name === 'U-JP-1')!;
      counts.set(highCountMember.id, 5);

      const schedule = makeSplitSchedule('2026-04-05');
      let highCountSelected = 0;
      const runs = 30;

      for (let run = 0; run < runs; run++) {
        const runCounts = new Map(counts);
        const { assignments } = generateAssignments([schedule], members, [], runCounts);
        const group1 = assignments.find((a) => a.groupNumber === 1);
        if (group1?.memberIds.includes(highCountMember.id)) {
          highCountSelected++;
        }
      }

      expect(highCountSelected).toBeLessThan(runs * 0.3);
    });
  });

  describe('EBT day filtering', () => {
    function makeEbtSchedule(date: string): Schedule {
      return makeSchedule(date).toggleEbt();
    }

    it('excludes ENGLISH members on EBT days (combined)', () => {
      const members = [
        makeMember('M1-JP', { language: Language.JAPANESE }),
        makeMember('M2-EN', { language: Language.ENGLISH }),
        makeMember('M3-BOTH', { language: Language.BOTH }),
        makeMember('M4-JP2', { language: Language.JAPANESE }),
        makeMember('M5-BOTH2', { language: Language.BOTH }),
      ];

      const schedule = makeEbtSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);

      const englishOnlyIds = new Set(
        members.filter((m) => m.language === Language.ENGLISH).map((m) => m.id),
      );
      for (const a of assignments) {
        for (const mid of a.memberIds) {
          expect(englishOnlyIds.has(mid)).toBe(false);
        }
      }
    });

    it('keeps JAPANESE and BOTH members on EBT days', () => {
      const members = [
        makeMember('M1-JP', { language: Language.JAPANESE }),
        makeMember('M2-BOTH', { language: Language.BOTH }),
        makeMember('M3-JP2', { language: Language.JAPANESE }),
        makeMember('M4-BOTH2', { language: Language.BOTH }),
      ];

      const schedule = makeEbtSchedule('2026-04-05');
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(1);
      expect(assignments[0].memberIds.length).toBe(3);
    });

    it('exception: keeps ENGLISH member who can only attend EBT days', () => {
      const ebtDate = '2026-04-05';
      const nonEbtDate = '2026-04-12';
      const members = [
        makeMember('M1-JP', { language: Language.JAPANESE }),
        makeMember('M2-BOTH', { language: Language.BOTH }),
        makeMember('M3-JP2', { language: Language.JAPANESE }),
        makeMember('M4-BOTH2', { language: Language.BOTH }),
        // この英語メンバーは EBT 日にしか参加できない
        makeMember('M5-EN-restricted', { language: Language.ENGLISH, availableDates: [ebtDate] }),
      ];

      const ebtSchedule = makeEbtSchedule(ebtDate);
      const normalSchedule = makeSchedule(nonEbtDate);
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(
        [ebtSchedule, normalSchedule],
        members,
        [],
        counts,
      );

      const ebtAssignments = assignments.filter((a) => a.scheduleId === ebtSchedule.id);
      const restrictedMember = members.find((m) => m.name === 'M5-EN-restricted')!;
      const isAssigned = ebtAssignments.some((a) => a.memberIds.includes(restrictedMember.id));
      expect(isAssigned).toBe(true);
    });

    it('excludes ENGLISH member who has non-EBT dates available', () => {
      const ebtDate = '2026-04-05';
      const nonEbtDate = '2026-04-12';
      const members = [
        makeMember('M1-JP', { language: Language.JAPANESE }),
        makeMember('M2-BOTH', { language: Language.BOTH }),
        makeMember('M3-JP2', { language: Language.JAPANESE }),
        makeMember('M4-BOTH2', { language: Language.BOTH }),
        // この英語メンバーは両日とも参加できる
        makeMember('M5-EN-flexible', {
          language: Language.ENGLISH,
          availableDates: [ebtDate, nonEbtDate],
        }),
      ];

      const ebtSchedule = makeEbtSchedule(ebtDate);
      const normalSchedule = makeSchedule(nonEbtDate);
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments(
        [ebtSchedule, normalSchedule],
        members,
        [],
        counts,
      );

      const ebtAssignments = assignments.filter((a) => a.scheduleId === ebtSchedule.id);
      const flexibleMember = members.find((m) => m.name === 'M5-EN-flexible')!;
      const isAssignedToEbt = ebtAssignments.some((a) => a.memberIds.includes(flexibleMember.id));
      expect(isAssignedToEbt).toBe(false);
    });

    it('EBT + event day excludes both ENGLISH and HELPER members', () => {
      const members = [
        makeMember('M1-JP-Parent', {
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M2-EN-Parent', {
          language: Language.ENGLISH,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M3-BOTH-Helper', { language: Language.BOTH, memberType: MemberType.HELPER }),
        makeMember('M4-BOTH-Parent', {
          language: Language.BOTH,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M5-JP-Parent2', {
          language: Language.JAPANESE,
          memberType: MemberType.PARENT_SINGLE,
        }),
        makeMember('M6-BOTH-Parent2', {
          language: Language.BOTH,
          memberType: MemberType.PARENT_SINGLE,
        }),
      ];

      const schedule = makeSchedule('2026-04-05').toggleEvent().toggleEbt();
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments } = generateAssignments([schedule], members, [], counts);

      const englishIds = new Set(
        members.filter((m) => m.language === Language.ENGLISH).map((m) => m.id),
      );
      const helperIds = new Set(
        members.filter((m) => m.memberType === MemberType.HELPER).map((m) => m.id),
      );

      for (const a of assignments) {
        for (const mid of a.memberIds) {
          expect(englishIds.has(mid)).toBe(false);
          expect(helperIds.has(mid)).toBe(false);
        }
      }
    });

    it('non-EBT day includes ENGLISH members normally', () => {
      const members = [
        makeMember('M1-JP', { language: Language.JAPANESE }),
        makeMember('M2-EN', { language: Language.ENGLISH }),
        makeMember('M3-BOTH', { language: Language.BOTH }),
        makeMember('M4-JP2', { language: Language.JAPANESE }),
      ];

      const schedule = makeSchedule('2026-04-05'); // EBTではない
      const counts = new Map<MemberId, number>([
        [members[0].id, 1],
        [members[1].id, 0], // ENGLISHメンバーが最少回数 → EBTでなければ通常どおり選ばれる
        [members[2].id, 1],
        [members[3].id, 1],
      ]);

      const { assignments } = generateAssignments([schedule], members, [], counts);
      expect(assignments.length).toBe(1);

      const englishMember = members.find((m) => m.language === Language.ENGLISH)!;
      const isAssigned = assignments.some((a) => a.memberIds.includes(englishMember.id));
      expect(isAssigned).toBe(true);
    });
  });

  describe('minimum interval constraint (2-week gap)', () => {
    it('penalizes and generates violations when assigned within 2 weeks', () => {
      const members = [
        makeMember('M1', { language: Language.JAPANESE }),
        makeMember('M2', { language: Language.ENGLISH }),
        makeMember('M3', { language: Language.BOTH }),
        makeMember('M4', { language: Language.BOTH }),
      ];

      const prevSchedule = makeSchedule('2026-04-05');
      const targetSchedule = makeSchedule('2026-04-12'); // 1週間後

      // M1, M2, M3 が前週アサインされている
      const prevAssignment = Assignment.create(prevSchedule.id, 1, [
        members[0].id,
        members[1].id,
        members[2].id,
      ]);

      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments, violations } = generateAssignments(
        [targetSchedule],
        members,
        [prevAssignment],
        counts,
        [prevSchedule, targetSchedule],
      );

      expect(assignments.length).toBe(1);
      const targetAssignedIds = assignments[0].memberIds;

      // 唯一前週アサインされていない M4 が選ばれているべき
      expect(targetAssignedIds.includes(members[3].id)).toBe(true);

      // 他の2名は前週から連続（1週間しか空いていない）でアサインされるため、違反警告があるはず
      const minIntervalViolations = violations.filter((v) => v.type === ViolationType.MIN_INTERVAL);
      expect(minIntervalViolations.length).toBeGreaterThan(0);
    });

    it('does not penalize if the assignment is exactly 2 weeks apart', () => {
      const members = [
        makeMember('M1', { language: Language.JAPANESE }),
        makeMember('M2', { language: Language.ENGLISH }),
        makeMember('M3', { language: Language.BOTH }),
        makeMember('M4', { language: Language.BOTH }),
      ];

      const prevSchedule = makeSchedule('2026-04-05');
      const targetSchedule = makeSchedule('2026-04-19'); // 2週間後 (14日後)

      const prevAssignment = Assignment.create(prevSchedule.id, 1, [
        members[0].id,
        members[1].id,
        members[2].id,
      ]);

      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments, violations } = generateAssignments(
        [targetSchedule],
        members,
        [prevAssignment],
        counts,
        [prevSchedule, targetSchedule],
      );

      expect(assignments.length).toBe(1);
      // 2週間空いているため、間隔制約違反（MIN_INTERVAL）は発生しないはず
      const minIntervalViolations = violations.filter((v) => v.type === ViolationType.MIN_INTERVAL);
      expect(minIntervalViolations.length).toBe(0);
    });
  });

  describe('recent-window balancing and late-joiner fairness', () => {
    it('does not assign a late joiner multiple times in the same month despite large fiscal count gap', () => {
      // 既存メンバー12名（年度累計5回）＋ 途中参加メンバー1名（年度累計0回）
      const existing = Array.from({ length: 12 }, (_, i) =>
        makeMember(`Existing-${i}`, {
          language:
            i % 3 === 0 ? Language.BOTH : i % 3 === 1 ? Language.JAPANESE : Language.ENGLISH,
        }),
      );
      const lateJoiner = makeMember('LateJoiner', { language: Language.BOTH });
      const allMembers = [...existing, lateJoiner];

      const octSchedules = [
        makeSchedule('2026-10-04'),
        makeSchedule('2026-10-11'),
        makeSchedule('2026-10-18'),
        makeSchedule('2026-10-25'),
      ];

      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>();
        existing.forEach((m) => counts.set(m.id, 5));
        counts.set(lateJoiner.id, 0);

        const { assignments } = generateAssignments(
          octSchedules,
          allMembers,
          [],
          counts,
          octSchedules,
        );

        const lateJoinerCount = assignments.filter((a) => a.containsMember(lateJoiner.id)).length;
        // 4週あっても途中参加メンバーは月1回まで（隔週で2回詰め込まれない）
        expect(lateJoinerCount).toBe(1);
      }
    });

    it('avoids consecutive-month assignment for a late joiner who just served last month', () => {
      // 10月に入った途中参加メンバー（年度1回・直近1回・前月あり）より、
      // 10月休みの既存メンバー（年度5回・直近1回・前月なし）が11月に優先されること
      const restedExisting = [
        makeMember('Rested-JP-1', { language: Language.JAPANESE }),
        makeMember('Rested-EN-1', { language: Language.ENGLISH }),
        makeMember('Rested-JP-2', { language: Language.JAPANESE }),
        makeMember('Rested-EN-2', { language: Language.ENGLISH }),
      ];
      const lateJoiner = makeMember('LateJoiner', { language: Language.JAPANESE });
      const allMembers = [...restedExisting, lateJoiner];

      const sepSchedule = makeSchedule('2026-09-06');
      const octSchedule = makeSchedule('2026-10-04');
      const novSchedule = makeSchedule('2026-11-01');

      // 既存メンバーは9月に1回（10月は休み）、途中参加メンバーは10月に1回
      const sepAssignment = Assignment.create(sepSchedule.id, 1, [
        restedExisting[0].id,
        restedExisting[1].id,
        restedExisting[2].id,
      ]);
      const sepAssignment2 = Assignment.create(sepSchedule.id, 2, [
        restedExisting[3].id,
        restedExisting[1].id,
      ]);
      const octAssignment = Assignment.create(octSchedule.id, 1, [
        lateJoiner.id,
        restedExisting[1].id,
        restedExisting[3].id,
      ]);

      let lateJoinerSelectedInNov = 0;
      const runs = 20;
      for (let run = 0; run < runs; run++) {
        const counts = new Map<MemberId, number>();
        restedExisting.forEach((m) => counts.set(m.id, 5));
        counts.set(lateJoiner.id, 1);

        const { assignments } = generateAssignments(
          [novSchedule],
          allMembers,
          [sepAssignment, sepAssignment2, octAssignment],
          counts,
          [sepSchedule, octSchedule, novSchedule],
        );

        if (assignments.some((a) => a.containsMember(lateJoiner.id))) {
          lateJoinerSelectedInNov++;
        }
      }

      // 10月休みだった Rested-JP-1 / Rested-JP-2 / Rested-EN-1 が優先されるため、
      // 前月入った LateJoiner は11月に連続で選ばれにくいはず
      expect(lateJoinerSelectedInNov).toBe(0);
    });

    it('respects existing assignments in the same month during incremental generation', () => {
      const members = [
        makeMember('M1', { language: Language.JAPANESE }),
        makeMember('M2', { language: Language.ENGLISH }),
        makeMember('M3', { language: Language.BOTH }),
        makeMember('M4', { language: Language.JAPANESE }),
        makeMember('M5', { language: Language.ENGLISH }),
        makeMember('M6', { language: Language.BOTH }),
      ];

      const week1 = makeSchedule('2026-10-04');
      const week3 = makeSchedule('2026-10-18'); // 2週間空いているが同じ10月
      const week1Assignment = Assignment.create(week1.id, 1, [
        members[0].id,
        members[1].id,
        members[2].id,
      ]);

      const counts = new Map<MemberId, number>();
      // M1..M3 の年度累計をあえて少なくしても、当月既に1回入っているなら M4..M6 が選ばれるべき
      counts.set(members[0].id, 1);
      counts.set(members[1].id, 1);
      counts.set(members[2].id, 1);
      counts.set(members[3].id, 4);
      counts.set(members[4].id, 4);
      counts.set(members[5].id, 4);

      const { assignments } = generateAssignments([week3], members, [week1Assignment], counts, [
        week1,
        week3,
      ]);

      expect(assignments).toHaveLength(1);
      expect(assignments[0].memberIds.sort()).toEqual(
        [members[3].id, members[4].id, members[5].id].sort(),
      );
    });
  });

  describe('excludeFromAutoAssign', () => {
    it('never assigns members with excludeFromAutoAssign=true on combined days', () => {
      const regular = [
        makeMember('Reg-JP', { language: Language.JAPANESE }),
        makeMember('Reg-EN', { language: Language.ENGLISH }),
        makeMember('Reg-BOTH', { language: Language.BOTH }),
      ];
      const manualOnly = makeMember('ManualOnly', {
        language: Language.BOTH,
        excludeFromAutoAssign: true,
      });

      const schedule = makeSchedule('2026-05-03');
      const counts = new Map<MemberId, number>();
      regular.forEach((m) => counts.set(m.id, 10));
      counts.set(manualOnly.id, 0);

      for (let run = 0; run < 20; run++) {
        const { assignments } = generateAssignments(
          [schedule],
          [...regular, manualOnly],
          [],
          new Map(counts),
        );
        expect(assignments).toHaveLength(1);
        expect(assignments[0].containsMember(manualOnly.id)).toBe(false);
      }
    });

    it('never assigns members with excludeFromAutoAssign=true on split-class days', () => {
      const regular = [
        makeMember('U-BOTH', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-EN', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];
      const manualOnlyUpper = makeMember('Manual-U', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.BOTH,
        excludeFromAutoAssign: true,
      });

      const schedule = makeSplitSchedule('2026-05-03');
      const counts = new Map<MemberId, number>();
      regular.forEach((m) => counts.set(m.id, 10));
      counts.set(manualOnlyUpper.id, 0);

      const { assignments } = generateAssignments(
        [schedule],
        [...regular, manualOnlyUpper],
        [],
        counts,
      );
      expect(assignments).toHaveLength(2);
      for (const a of assignments) {
        expect(a.containsMember(manualOnlyUpper.id)).toBe(false);
      }
    });
  });

  describe('helper-only group prevention (at least 1 parent per group)', () => {
    it('never pairs two helpers together on a split-class day when parents are available', () => {
      const hUpper1 = makeMember('Helper-U-JP', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });
      const hUpper2 = makeMember('Helper-U-BOTH', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.BOTH,
        memberType: MemberType.HELPER,
      });
      const pUpper1 = makeMember('Parent-U-BOTH', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.BOTH,
        memberType: MemberType.PARENT_COUPLE,
      });
      const pUpper2 = makeMember('Parent-U-JP', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
        memberType: MemberType.PARENT_SINGLE,
      });
      const pLower1 = makeMember('Parent-L-BOTH', {
        gradeGroup: GradeGroup.LOWER,
        language: Language.BOTH,
        memberType: MemberType.PARENT_COUPLE,
      });
      const pLower2 = makeMember('Parent-L-EN', {
        gradeGroup: GradeGroup.LOWER,
        language: Language.ENGLISH,
        memberType: MemberType.PARENT_SINGLE,
      });

      const members = [hUpper1, hUpper2, pUpper1, pUpper2, pLower1, pLower2];
      const memberById = new Map(members.map((m) => [m.id, m]));
      const schedule = makeSplitSchedule('2027-01-10');

      // ヘルパーの回数をあえて0回、保護者を5回にしても、ヘルパー同士のペアにはならないこと
      for (let run = 0; run < 30; run++) {
        const counts = new Map<MemberId, number>([
          [hUpper1.id, 0],
          [hUpper2.id, 0],
          [pUpper1.id, 5],
          [pUpper2.id, 5],
          [pLower1.id, 5],
          [pLower2.id, 5],
        ]);

        const { assignments, violations } = generateAssignments([schedule], members, [], counts);
        expect(assignments).toHaveLength(2);
        for (const a of assignments) {
          const groupMembers = a.memberIds.map((id) => memberById.get(id)!);
          expect(groupMembers.some((m) => m.memberType !== MemberType.HELPER)).toBe(true);
        }
        expect(violations.some((v) => v.type === ViolationType.HELPER_ONLY_GROUP)).toBe(false);
      }
    });

    it('never forms an all-helper combined group when at least one parent is available', () => {
      const h1 = makeMember('H1', { language: Language.JAPANESE, memberType: MemberType.HELPER });
      const h2 = makeMember('H2', { language: Language.ENGLISH, memberType: MemberType.HELPER });
      const h3 = makeMember('H3', { language: Language.BOTH, memberType: MemberType.HELPER });
      const p1 = makeMember('P1', {
        language: Language.JAPANESE,
        memberType: MemberType.PARENT_SINGLE,
      });

      const members = [h1, h2, h3, p1];
      const memberById = new Map(members.map((m) => [m.id, m]));
      const schedule = makeSchedule('2027-01-31');

      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>([
          [h1.id, 0],
          [h2.id, 0],
          [h3.id, 0],
          [p1.id, 10],
        ]);

        const { assignments, violations } = generateAssignments([schedule], members, [], counts);
        expect(assignments).toHaveLength(1);
        const groupMembers = assignments[0].memberIds.map((id) => memberById.get(id)!);
        expect(groupMembers.some((m) => m.memberType !== MemberType.HELPER)).toBe(true);
        expect(violations.some((v) => v.type === ViolationType.HELPER_ONLY_GROUP)).toBe(false);
      }
    });

    it('emits HELPER_ONLY_GROUP warning when only helpers are available', () => {
      const h1 = makeMember('H1', { language: Language.JAPANESE, memberType: MemberType.HELPER });
      const h2 = makeMember('H2', { language: Language.ENGLISH, memberType: MemberType.HELPER });
      const h3 = makeMember('H3', { language: Language.BOTH, memberType: MemberType.HELPER });

      const schedule = makeSchedule('2027-01-31');
      const { assignments, violations } = generateAssignments(
        [schedule],
        [h1, h2, h3],
        [],
        new Map(),
      );

      expect(assignments).toHaveLength(1);
      expect(violations.some((v) => v.type === ViolationType.HELPER_ONLY_GROUP)).toBe(true);
    });
  });

  describe('hard monthly uniqueness and fair peer-group rotation', () => {
    it('never assigns any parent twice in the same month across 3 split days by crossing over fresh UPPER BOTH', () => {
      const members = [
        makeMember('U-BOTH-1', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-2', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-3', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-BOTH-4', { gradeGroup: GradeGroup.UPPER, language: Language.BOTH }),
        makeMember('U-JP-1', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-2', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('U-JP-3', { gradeGroup: GradeGroup.UPPER, language: Language.JAPANESE }),
        makeMember('L-BOTH-Parent', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH }),
        makeMember('L-BOTH-Helper', {
          gradeGroup: GradeGroup.LOWER,
          language: Language.BOTH,
          memberType: MemberType.HELPER,
        }),
        makeMember('L-JP-1', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-JP-2', { gradeGroup: GradeGroup.LOWER, language: Language.JAPANESE }),
        makeMember('L-EN-1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH }),
      ];

      const schedules = [
        makeSplitSchedule('2027-02-07'),
        makeSplitSchedule('2027-02-14'),
        makeSplitSchedule('2027-02-28').toggleEbt(),
      ];

      for (let run = 0; run < 20; run++) {
        const counts = new Map<MemberId, number>();
        members.forEach((m) => counts.set(m.id, 0));

        const { assignments, violations } = generateAssignments(schedules, members, [], counts);
        expect(assignments).toHaveLength(6);

        const monthCounts = new Map<MemberId, number>();
        for (const a of assignments) {
          for (const mid of a.memberIds) {
            monthCounts.set(mid, (monthCounts.get(mid) ?? 0) + 1);
          }
        }
        for (const [, cnt] of monthCounts) {
          expect(cnt).toBe(1);
        }
        expect(violations.filter((v) => v.type === ViolationType.MONTHLY_DUPLICATE)).toHaveLength(
          0,
        );
      }
    });

    it('emits explicit MONTHLY_DUPLICATE warning when member pool is too small to avoid duplicates', () => {
      const members = [
        makeMember('P1-JP', { language: Language.JAPANESE }),
        makeMember('P2-EN', { language: Language.ENGLISH }),
        makeMember('P3-BOTH', { language: Language.BOTH }),
        makeMember('P4-JP', { language: Language.JAPANESE }),
      ];

      const schedules = [makeSchedule('2027-04-04'), makeSchedule('2027-04-18')];
      const counts = new Map<MemberId, number>();
      members.forEach((m) => counts.set(m.id, 0));

      const { assignments, violations } = generateAssignments(schedules, members, [], counts);
      expect(assignments).toHaveLength(2);
      const dupViolations = violations.filter((v) => v.type === ViolationType.MONTHLY_DUPLICATE);
      expect(dupViolations.length).toBeGreaterThanOrEqual(2);
      expect(dupViolations[0].messageKey).toBe('violations.monthlyDuplicateNamed');
    });

    it('prioritizes peers who have not yet had a turn and have the longest gap since last assignment', () => {
      // 同じ UPPER/PARENT の4名: P1・P2は先月担当済み、P3は2ヶ月前、P4は未担当
      const p1 = makeMember('P1-Recent', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const p2 = makeMember('P2-Recent', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const p3 = makeMember('P3-Older', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const p4 = makeMember('P4-Waiting', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const en1 = makeMember('EN1', { gradeGroup: GradeGroup.LOWER, language: Language.ENGLISH });
      const both1 = makeMember('BOTH1', { gradeGroup: GradeGroup.LOWER, language: Language.BOTH });

      const members = [p1, p2, p3, p4, en1, both1];

      const novSched = makeSchedule('2026-11-08');
      const decSched = makeSchedule('2026-12-13');
      const janSched = makeSchedule('2027-01-17');

      const existing = [
        Assignment.create(novSched.id, 1, [p3.id, en1.id, both1.id]),
        Assignment.create(decSched.id, 1, [p1.id, p2.id, en1.id]),
      ];

      const counts = new Map<MemberId, number>([
        [p1.id, 2],
        [p2.id, 2],
        [p3.id, 2],
        [p4.id, 1],
        [en1.id, 2],
        [both1.id, 2],
      ]);

      for (let run = 0; run < 20; run++) {
        const { assignments } = generateAssignments(
          [janSched],
          members,
          existing,
          new Map(counts),
          [novSched, decSched, janSched],
        );
        expect(assignments).toHaveLength(1);
        // 未担当の P4 と間隔が長い P3 が優先され、先月担当した P1・P2 が一周飛ばししないこと
        expect(assignments[0].containsMember(p4.id)).toBe(true);
        expect(assignments[0].containsMember(p1.id)).toBe(false);
        expect(assignments[0].containsMember(p2.id)).toBe(false);
      }
    });

    it('emits ROTATION_SKIP warning when a hard constraint forces skipping an available peer', () => {
      // 同ピア（UPPER/PARENT）に待機中の JP-Waiting（直近0回）と、直近1回の BOTH-Used がいる。
      // 他メンバーが全員 JP のため、英語カバー（ハード制約）を満たすために BOTH-Used が選ばれざるを得ないケース。
      const bothUsed = makeMember('BOTH-Used', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.BOTH,
      });
      const jpWaiting = makeMember('JP-Waiting', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const jp2 = makeMember('JP-2', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const jp3 = makeMember('JP-3', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });

      const novSched = makeSchedule('2026-11-08');
      const janSched = makeSchedule('2027-01-10');
      const existing = [Assignment.create(novSched.id, 1, [bothUsed.id, jp2.id, jp3.id])];
      const counts = new Map<MemberId, number>([
        [bothUsed.id, 1],
        [jpWaiting.id, 0],
        [jp2.id, 1],
        [jp3.id, 1],
      ]);

      // jp2 と jp3 を除外して jpWaiting + bothUsed + もう1人だけだと jpWaiting も選ばれるため、
      // 待機中の JP-WaitingA と JP-WaitingB の2人を用意する（3枠: bothUsed + JP-WaitingA + JP-WaitingB だと全員入る -> 3人用意すれば1人が必ず漏れる！）
      const jpWaiting2 = makeMember('JP-Waiting-2', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      const jpWaiting3 = makeMember('JP-Waiting-3', {
        gradeGroup: GradeGroup.UPPER,
        language: Language.JAPANESE,
      });
      counts.set(jpWaiting2.id, 0);
      counts.set(jpWaiting3.id, 0);

      const { assignments, violations } = generateAssignments(
        [janSched],
        [bothUsed, jpWaiting, jpWaiting2, jpWaiting3],
        existing,
        counts,
        [novSched, janSched],
      );

      expect(assignments).toHaveLength(1);
      expect(assignments[0].containsMember(bothUsed.id)).toBe(true);
      const skipViolations = violations.filter((v) => v.type === ViolationType.ROTATION_SKIP);
      expect(skipViolations.length).toBeGreaterThanOrEqual(1);
      expect(skipViolations[0].messageKey).toBe('violations.rotationSkip');
      expect(skipViolations[0].messageParams.name).toBe('BOTH-Used');
    });

    it('ignores future-month assignments when evaluating adjacent-month and recent rotation baseline', () => {
      const m1 = makeMember('FutureAssigned', {
        gender: Gender.MALE,
        language: Language.BOTH,
        gradeGroup: GradeGroup.UPPER,
      });
      const m2 = makeMember('DecAssigned', {
        gender: Gender.MALE,
        language: Language.BOTH,
        gradeGroup: GradeGroup.UPPER,
      });
      const partner = makeMember('LowerPartner', {
        gender: Gender.FEMALE,
        language: Language.JAPANESE,
        gradeGroup: GradeGroup.LOWER,
      });
      const helper = makeMember('LowerEn', {
        gender: Gender.MALE,
        language: Language.ENGLISH,
        gradeGroup: GradeGroup.LOWER,
      });

      const decSched = makeSchedule('2026-12-13');
      const janSched = makeSchedule('2027-01-17');
      const febSched = makeSchedule('2027-02-07');

      // m2 は過去（12月）に担当済み、m1 は未来（2月）のみに入っている状態
      const decAssign = Assignment.create(decSched.id, 1, [m2.id, partner.id, helper.id]);
      const febAssign = Assignment.create(febSched.id, 1, [m1.id, partner.id, helper.id]);

      // m1 と m2 の過去実績カウントは m1=0, m2=1（未来の2月分は含めない）
      const counts = new Map<MemberId, number>([
        [m1.id, 0],
        [m2.id, 1],
        [partner.id, 1],
        [helper.id, 1],
      ]);

      // 3人合同日（m1 or m2 + partner + helper）を生成: 未来の2月に入っているだけの m1 が優先されるべき
      const { assignments } = generateAssignments(
        [janSched],
        [m1, m2, partner, helper],
        [decAssign, febAssign],
        counts,
        [decSched, janSched, febSched],
      );

      expect(assignments).toHaveLength(1);
      expect(assignments[0].containsMember(m1.id)).toBe(true);
      expect(assignments[0].containsMember(m2.id)).toBe(false);
    });
  });

  describe('language communication bridge and combined-day min 2 parents', () => {
    it('never pairs ENGLISH-only with JAPANESE-only without a BOTH bridge when a BOTH member is available', () => {
      const enParent = makeMember('EN-Parent', {
        language: Language.ENGLISH,
        memberType: MemberType.PARENT_SINGLE,
      });
      const jpParent1 = makeMember('JP-Parent1', {
        language: Language.JAPANESE,
        memberType: MemberType.PARENT_SINGLE,
      });
      const jpHelper = makeMember('JP-Helper', {
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });
      const bothParent = makeMember('BOTH-Parent', {
        language: Language.BOTH,
        memberType: MemberType.PARENT_SINGLE,
      });

      const members = [enParent, jpParent1, jpHelper, bothParent];
      const memberById = new Map(members.map((m) => [m.id, m]));
      const schedule = makeSchedule('2027-02-21');

      for (let run = 0; run < 20; run++) {
        // BOTH-Parent のカウントを高くしても、言語疎通のため必ず入る（または全員JP+BOTHになる）
        const counts = new Map<MemberId, number>([
          [enParent.id, 0],
          [jpParent1.id, 0],
          [jpHelper.id, 0],
          [bothParent.id, 10],
        ]);
        const { assignments, violations } = generateAssignments([schedule], members, [], counts);
        expect(assignments).toHaveLength(1);
        const group = assignments[0].memberIds.map((id) => memberById.get(id)!);
        const hasEn = group.some((m) => m.language === Language.ENGLISH);
        const hasJp = group.some((m) => m.language === Language.JAPANESE);
        const hasBoth = group.some((m) => m.language === Language.BOTH);
        if (hasEn && hasJp) {
          expect(hasBoth).toBe(true);
        }
        expect(violations.some((v) => v.type === ViolationType.LANGUAGE_COMMUNICATION)).toBe(false);
      }
    });

    it('emits LANGUAGE_COMMUNICATION warning when only ENGLISH-only and JAPANESE-only members exist', () => {
      const enParent = makeMember('EN-Parent', {
        language: Language.ENGLISH,
        memberType: MemberType.PARENT_SINGLE,
      });
      const jpParent = makeMember('JP-Parent', {
        language: Language.JAPANESE,
        memberType: MemberType.PARENT_SINGLE,
      });
      const jpHelper = makeMember('JP-Helper', {
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });

      const schedule = makeSchedule('2027-01-31');
      const { assignments, violations } = generateAssignments(
        [schedule],
        [enParent, jpParent, jpHelper],
        [],
        new Map(),
      );
      expect(assignments).toHaveLength(1);
      expect(violations.some((v) => v.type === ViolationType.LANGUAGE_COMMUNICATION)).toBe(true);
    });

    it('always includes at least 2 parents on a 3-person combined day when 2+ parents are available', () => {
      const p1 = makeMember('Parent1', {
        language: Language.BOTH,
        memberType: MemberType.PARENT_SINGLE,
      });
      const p2 = makeMember('Parent2', {
        language: Language.JAPANESE,
        memberType: MemberType.PARENT_SINGLE,
      });
      const h1 = makeMember('Helper1', {
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });
      const h2 = makeMember('Helper2', {
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });

      const members = [p1, p2, h1, h2];
      const memberById = new Map(members.map((m) => [m.id, m]));
      const schedule = makeSchedule('2027-02-21');

      for (let run = 0; run < 20; run++) {
        // 保護者のカウントがヘルパーより多くても、合同3名日は必ず保護者2名以上になる
        const counts = new Map<MemberId, number>([
          [p1.id, 10],
          [p2.id, 10],
          [h1.id, 0],
          [h2.id, 0],
        ]);
        const { assignments, violations } = generateAssignments([schedule], members, [], counts);
        expect(assignments).toHaveLength(1);
        const group = assignments[0].memberIds.map((id) => memberById.get(id)!);
        const parentCount = group.filter((m) => m.memberType !== MemberType.HELPER).length;
        expect(parentCount).toBeGreaterThanOrEqual(2);
        expect(violations.some((v) => v.type === ViolationType.MIN_PARENTS_COMBINED)).toBe(false);
      }
    });

    it('emits MIN_PARENTS_COMBINED warning when only 1 parent is available for a combined day', () => {
      const p1 = makeMember('Parent1', {
        language: Language.BOTH,
        memberType: MemberType.PARENT_SINGLE,
      });
      const h1 = makeMember('Helper1', {
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });
      const h2 = makeMember('Helper2', {
        language: Language.JAPANESE,
        memberType: MemberType.HELPER,
      });

      const schedule = makeSchedule('2027-02-21');
      const { assignments, violations } = generateAssignments(
        [schedule],
        [p1, h1, h2],
        [],
        new Map(),
      );
      expect(assignments).toHaveLength(1);
      expect(assignments[0].containsMember(p1.id)).toBe(true);
      expect(violations.some((v) => v.type === ViolationType.MIN_PARENTS_COMBINED)).toBe(true);
      expect(violations.some((v) => v.type === ViolationType.HELPER_ONLY_GROUP)).toBe(false);
    });
  });
});
