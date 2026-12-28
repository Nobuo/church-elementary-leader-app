import { describe, it, expect } from 'vitest';
import { Member } from '@domain/entities/member';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { createMemberId } from '@shared/types';
import {
  checkLanguageBalance,
  checkLanguageCommunication,
  checkSameGender,
  checkSameGenderGroup,
  checkSpouseSameGroup,
  checkExcessiveCount,
  checkHelperOnlyGroup,
  checkMinParentsCombined,
} from '@domain/services/constraint-checker';
import { ViolationType } from '@domain/value-objects/constraint-violation';
import { MemberId } from '@shared/types';

function makeMember(overrides: Partial<Parameters<typeof Member.create>[0]> = {}) {
  const result = Member.create({
    name: 'Test',
    gender: Gender.MALE,
    language: Language.JAPANESE,
    gradeGroup: GradeGroup.UPPER,
    memberType: MemberType.PARENT_SINGLE,
    sameGenderOnly: false,
    spouseId: null,
    availableDates: null,
    ...overrides,
  });
  if (!result.ok) throw new Error('Failed to create test member');
  return result.value;
}

describe('constraint-checker', () => {
  describe('checkLanguageBalance', () => {
    it('passes when pair covers both languages', () => {
      const m1 = makeMember({ language: Language.JAPANESE });
      const m2 = makeMember({ language: Language.ENGLISH });
      expect(checkLanguageBalance(m1, m2)).toBeNull();
    });

    it('passes when one member covers both', () => {
      const m1 = makeMember({ language: Language.BOTH });
      const m2 = makeMember({ language: Language.JAPANESE });
      expect(checkLanguageBalance(m1, m2)).toBeNull();
    });

    it('fails when both are Japanese only', () => {
      const m1 = makeMember({ language: Language.JAPANESE });
      const m2 = makeMember({ language: Language.JAPANESE });
      expect(checkLanguageBalance(m1, m2)).not.toBeNull();
    });

    it('fails when both are English only', () => {
      const m1 = makeMember({ language: Language.ENGLISH });
      const m2 = makeMember({ language: Language.ENGLISH });
      expect(checkLanguageBalance(m1, m2)).not.toBeNull();
    });

    it('includes messageKey and messageParams', () => {
      const m1 = makeMember({ language: Language.JAPANESE });
      const m2 = makeMember({ language: Language.JAPANESE });
      const violation = checkLanguageBalance(m1, m2);
      expect(violation?.messageKey).toBe('violations.languageCoverage');
      expect(violation?.messageParams.missing).toBe('English');
    });
  });

  describe('checkSameGender', () => {
    it('passes when neither requires same gender', () => {
      const m1 = makeMember({ gender: Gender.MALE, sameGenderOnly: false });
      const m2 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: false });
      expect(checkSameGender(m1, m2)).toBeNull();
    });

    it('passes when same-gender-only member paired with same gender', () => {
      const m1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const m2 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: false });
      expect(checkSameGender(m1, m2)).toBeNull();
    });

    it('fails when same-gender-only member paired with different gender', () => {
      const m1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const m2 = makeMember({ gender: Gender.MALE, sameGenderOnly: false });
      expect(checkSameGender(m1, m2)).not.toBeNull();
    });
  });

  describe('checkSameGenderGroup (majority rule)', () => {
    it('2人: 異性ペアでsameGenderOnly → 違反', () => {
      const f = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const m = makeMember({ gender: Gender.MALE });
      expect(checkSameGenderGroup([f, m])).not.toBeNull();
    });

    it('2人: 同性ペアでsameGenderOnly → OK', () => {
      const f1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const f2 = makeMember({ gender: Gender.FEMALE });
      expect(checkSameGenderGroup([f1, f2])).toBeNull();
    });

    it('3人: 女2+男1でsameGenderOnly女性 → OK（過半数）', () => {
      const f1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const f2 = makeMember({ gender: Gender.FEMALE });
      const m = makeMember({ gender: Gender.MALE });
      expect(checkSameGenderGroup([f1, f2, m])).toBeNull();
    });

    it('3人: 女1+男2でsameGenderOnly女性 → 違反（少数派）', () => {
      const f = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const m1 = makeMember({ gender: Gender.MALE });
      const m2 = makeMember({ gender: Gender.MALE });
      expect(checkSameGenderGroup([f, m1, m2])).not.toBeNull();
    });

    it('3人: 男1+女2でsameGenderOnly男性 → 違反（少数派）', () => {
      const m = makeMember({ gender: Gender.MALE, sameGenderOnly: true });
      const f1 = makeMember({ gender: Gender.FEMALE });
      const f2 = makeMember({ gender: Gender.FEMALE });
      expect(checkSameGenderGroup([m, f1, f2])).not.toBeNull();
    });

    it('3人: 男2+女1でsameGenderOnly男性 → OK（過半数）', () => {
      const m1 = makeMember({ gender: Gender.MALE, sameGenderOnly: true });
      const m2 = makeMember({ gender: Gender.MALE });
      const f = makeMember({ gender: Gender.FEMALE });
      expect(checkSameGenderGroup([m1, m2, f])).toBeNull();
    });

    it('3人: 全員同性でsameGenderOnly → OK', () => {
      const f1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const f2 = makeMember({ gender: Gender.FEMALE });
      const f3 = makeMember({ gender: Gender.FEMALE });
      expect(checkSameGenderGroup([f1, f2, f3])).toBeNull();
    });

    it('4人: 女2+男2でsameGenderOnly女性 → 違反（同数=過半数でない）', () => {
      const f1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const f2 = makeMember({ gender: Gender.FEMALE });
      const m1 = makeMember({ gender: Gender.MALE });
      const m2 = makeMember({ gender: Gender.MALE });
      expect(checkSameGenderGroup([f1, f2, m1, m2])).not.toBeNull();
    });

    it('4人: 女3+男1でsameGenderOnly女性 → OK（過半数）', () => {
      const f1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const f2 = makeMember({ gender: Gender.FEMALE });
      const f3 = makeMember({ gender: Gender.FEMALE });
      const m = makeMember({ gender: Gender.MALE });
      expect(checkSameGenderGroup([f1, f2, f3, m])).toBeNull();
    });

    it('sameGenderOnly=falseのみ → 常にOK', () => {
      const m = makeMember({ gender: Gender.MALE });
      const f = makeMember({ gender: Gender.FEMALE });
      expect(checkSameGenderGroup([m, f])).toBeNull();
      expect(checkSameGenderGroup([m, f, f])).toBeNull();
    });

    it('複数sameGenderOnly（同性）→ OK', () => {
      const f1 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const f2 = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const m = makeMember({ gender: Gender.MALE });
      expect(checkSameGenderGroup([f1, f2, m])).toBeNull();
    });

    it('複数sameGenderOnly（異性、3人）→ 少なくとも1人が違反', () => {
      const f = makeMember({ gender: Gender.FEMALE, sameGenderOnly: true });
      const m1 = makeMember({ gender: Gender.MALE, sameGenderOnly: true });
      const m2 = makeMember({ gender: Gender.MALE });
      const result = checkSameGenderGroup([f, m1, m2]);
      expect(result).not.toBeNull();
    });
  });

  describe('checkSpouseSameGroup', () => {
    it('detects spouses in same group', () => {
      const spouseId = createMemberId();
      const m1 = makeMember({
        memberType: MemberType.PARENT_COUPLE,
        spouseId,
      });
      const m2 = Member.reconstruct({
        id: spouseId,
        name: 'Spouse',
        notes: '',
        gender: Gender.FEMALE,
        language: Language.ENGLISH,
        gradeGroup: GradeGroup.LOWER,
        memberType: MemberType.PARENT_COUPLE,
        sameGenderOnly: false,
        spouseId: m1.id,
        availableDates: null,
        isActive: true,
      });

      expect(checkSpouseSameGroup(m1, m2)).not.toBeNull();
    });

    it('does not flag PARENT_SINGLE even with spouseId quirk', () => {
      const m1 = makeMember({ memberType: MemberType.PARENT_SINGLE });
      const m2 = makeMember({ memberType: MemberType.PARENT_SINGLE });
      expect(checkSpouseSameGroup(m1, m2)).toBeNull();
    });

    it('does not flag HELPER', () => {
      const m1 = makeMember({ memberType: MemberType.HELPER });
      const m2 = makeMember({ memberType: MemberType.HELPER });
      expect(checkSpouseSameGroup(m1, m2)).toBeNull();
    });
  });

  describe('checkExcessiveCount', () => {
    it('includes messageKey and messageParams', () => {
      const m1 = makeMember({ name: 'Alice' });
      const m2 = makeMember({ name: 'Bob' });
      const counts = new Map<MemberId, number>([
        [m1.id, 31],
        [m2.id, 15],
      ]);
      // 日曜日10回 × 4枠 = 合計40枠
      const violations = checkExcessiveCount([m1, m2], counts, 40);
      expect(violations[0].messageKey).toBe('violations.excessiveCount');
      expect(violations[0].messageParams.name).toBe('Alice');
      expect(violations[0].messageParams.direction).toBe('tooMany');
    });

    it('warns when member count exceeds 1.5x expected', () => {
      const m1 = makeMember({ name: 'Alice' });
      const m2 = makeMember({ name: 'Bob' });
      // totalSlots 40、メンバー2名 → 期待値 = 40/2 = 20
      // Alice は31回（>30）、Bob は15回
      const counts = new Map<MemberId, number>([
        [m1.id, 31],
        [m2.id, 15],
      ]);
      const violations = checkExcessiveCount([m1, m2], counts, 40);
      expect(violations.length).toBe(1);
      expect(violations[0].message).toContain('Alice');
      expect(violations[0].message).toContain('too many');
    });

    it('warns when member count is below 0.5x expected', () => {
      const m1 = makeMember({ name: 'Alice' });
      const m2 = makeMember({ name: 'Bob' });
      const m3 = makeMember({ name: 'Charlie' });
      // totalSlots 48、メンバー3名 → 期待値 = 48/3 = 16
      // Bob は7回（<8）で、回数は0より大きい
      const counts = new Map<MemberId, number>([
        [m1.id, 16],
        [m2.id, 7],
        [m3.id, 25],
      ]);
      const violations = checkExcessiveCount([m1, m2, m3], counts, 48);
      expect(violations.some((v) => v.message.includes('too few'))).toBe(true);
      expect(violations.some((v) => v.message.includes('too many'))).toBe(true);
    });

    it('returns no violations when counts are balanced', () => {
      const m1 = makeMember({ name: 'Alice' });
      const m2 = makeMember({ name: 'Bob' });
      // totalSlots 40、メンバー2名 → 期待値 = 20
      const counts = new Map<MemberId, number>([
        [m1.id, 18],
        [m2.id, 22],
      ]);
      const violations = checkExcessiveCount([m1, m2], counts, 40);
      expect(violations).toHaveLength(0);
    });

    it('returns empty for no members', () => {
      expect(checkExcessiveCount([], new Map(), 40)).toHaveLength(0);
    });

    it('no warning when expected is low and count = ceil(expected)', () => {
      // totalSlots 28、メンバー22名 → 期待値 ≈ 1.27
      // 回数2では発火しないはず（2 < max(1.91, 3.27) = 3.27）
      const members = Array.from({ length: 22 }, (_, i) => makeMember({ name: `M${i}` }));
      const counts = new Map<MemberId, number>();
      for (const m of members) counts.set(m.id, 1);
      // 6名の回数を2にする（合計 = 6*2 + 16*1 = 28枠が埋まる）
      let i = 0;
      for (const m of members) {
        if (i < 6) counts.set(m.id, 2);
        i++;
      }
      const violations = checkExcessiveCount(members, counts, 28);
      expect(violations).toHaveLength(0);
    });

    it('warns when truly excessive at low expected', () => {
      // totalSlots 28、メンバー22名 → 期待値 ≈ 1.27
      // 回数4では発火するはず（4 > max(1.91, 3.27) = 3.27）
      const members = Array.from({ length: 22 }, (_, i) => makeMember({ name: `M${i}` }));
      const counts = new Map<MemberId, number>();
      for (const m of members) counts.set(m.id, 1);
      counts.set(members[0].id, 4);
      const violations = checkExcessiveCount(members, counts, 28);
      expect(violations.some((v) => v.message.includes('too many'))).toBe(true);
    });

    it('no too-few warning when expected is low', () => {
      // totalSlots 28、メンバー22名 → 期待値 ≈ 1.27
      // tooFewThreshold = min(0.64, -0.73) = -0.73 → 発火しない
      const members = Array.from({ length: 22 }, (_, i) => makeMember({ name: `M${i}` }));
      const counts = new Map<MemberId, number>();
      for (const m of members) counts.set(m.id, 2);
      counts.set(members[0].id, 1); // 期待値未満だが警告しないはず
      const violations = checkExcessiveCount(members, counts, 28);
      const tooFew = violations.filter((v) => v.message.includes('too few'));
      expect(tooFew).toHaveLength(0);
    });

    it('high expected still warns at 1.5x threshold', () => {
      // totalSlots 168、メンバー22名 → 期待値 ≈ 7.64
      // tooManyThreshold = max(11.45, 9.64) = 11.45 → 回数12で発火
      const members = Array.from({ length: 22 }, (_, i) => makeMember({ name: `M${i}` }));
      const counts = new Map<MemberId, number>();
      for (const m of members) counts.set(m.id, 7);
      counts.set(members[0].id, 12);
      const violations = checkExcessiveCount(members, counts, 168);
      expect(violations.some((v) => v.message.includes('too many'))).toBe(true);
    });

    it('excludes excludeFromAutoAssign members from expected count and warnings', () => {
      const autoMembers = Array.from({ length: 10 }, (_, i) => makeMember({ name: `Auto${i}` }));
      const manualMembers = Array.from({ length: 5 }, (_, i) =>
        makeMember({ name: `Manual${i}`, excludeFromAutoAssign: true }),
      );
      const allMembers = [...autoMembers, ...manualMembers];
      const counts = new Map<MemberId, number>();
      // 自動割り当て対象10名が均等に8回ずつ、手動のみ5名は1回（または0回）
      for (const m of autoMembers) counts.set(m.id, 8);
      for (const m of manualMembers) counts.set(m.id, 1);

      // totalSlots=80 / 10名 = 期待値8.0。手動のみメンバーが母数にも警告対象にも含まれなければ警告0件
      const violations = checkExcessiveCount(allMembers, counts, 80);
      expect(violations).toHaveLength(0);
    });
  });

  describe('checkHelperOnlyGroup', () => {
    it('returns HELPER_ONLY_GROUP violation when a 2-person group consists only of helpers', () => {
      const h1 = makeMember({ name: 'Helper1', memberType: MemberType.HELPER });
      const h2 = makeMember({ name: 'Helper2', memberType: MemberType.HELPER });

      const v = checkHelperOnlyGroup([h1, h2]);
      expect(v).not.toBeNull();
      expect(v?.type).toBe(ViolationType.HELPER_ONLY_GROUP);
      expect(v?.messageKey).toBe('violations.helperOnlyGroup');
      expect(v?.memberIds).toEqual([h1.id, h2.id]);
    });

    it('returns HELPER_ONLY_GROUP violation when a 3-person combined group consists only of helpers', () => {
      const h1 = makeMember({ name: 'H1', memberType: MemberType.HELPER });
      const h2 = makeMember({ name: 'H2', memberType: MemberType.HELPER });
      const h3 = makeMember({ name: 'H3', memberType: MemberType.HELPER });

      const v = checkHelperOnlyGroup([h1, h2, h3]);
      expect(v?.type).toBe(ViolationType.HELPER_ONLY_GROUP);
    });

    it('returns null when at least one parent is in the group', () => {
      const h1 = makeMember({ name: 'H1', memberType: MemberType.HELPER });
      const h2 = makeMember({ name: 'H2', memberType: MemberType.HELPER });
      const p1 = makeMember({ name: 'P1', memberType: MemberType.PARENT_COUPLE });
      const p2 = makeMember({ name: 'P2', memberType: MemberType.PARENT_SINGLE });

      expect(checkHelperOnlyGroup([h1, p1])).toBeNull();
      expect(checkHelperOnlyGroup([h1, h2, p2])).toBeNull();
      expect(checkHelperOnlyGroup([p1, p2])).toBeNull();
    });

    it('returns null for a single helper (incomplete group)', () => {
      const h1 = makeMember({ name: 'H1', memberType: MemberType.HELPER });
      expect(checkHelperOnlyGroup([h1])).toBeNull();
    });
  });

  describe('checkLanguageCommunication', () => {
    it('returns LANGUAGE_COMMUNICATION when ENGLISH-only and JAPANESE-only are paired without BOTH', () => {
      const en = makeMember({ name: 'Clint', language: Language.ENGLISH });
      const jp = makeMember({ name: 'Tomoko', language: Language.JAPANESE });

      const v = checkLanguageCommunication([en, jp]);
      expect(v).not.toBeNull();
      expect(v?.type).toBe(ViolationType.LANGUAGE_COMMUNICATION);
      expect(v?.messageKey).toBe('violations.languageCommunication');
    });

    it('returns LANGUAGE_COMMUNICATION for a 3-person combined group with EN-only + 2 JP-only', () => {
      const en = makeMember({ name: 'Clint', language: Language.ENGLISH });
      const jp1 = makeMember({ name: 'Tomoko', language: Language.JAPANESE });
      const jp2 = makeMember({ name: 'Mio', language: Language.JAPANESE });

      const v = checkLanguageCommunication([en, jp1, jp2]);
      expect(v?.type).toBe(ViolationType.LANGUAGE_COMMUNICATION);
    });

    it('returns null when a BOTH member bridges ENGLISH-only and JAPANESE-only', () => {
      const en = makeMember({ name: 'Clint', language: Language.ENGLISH });
      const jp = makeMember({ name: 'Tomoko', language: Language.JAPANESE });
      const both = makeMember({ name: 'Katsu', language: Language.BOTH });

      expect(checkLanguageCommunication([en, jp, both])).toBeNull();
      expect(checkLanguageCommunication([en, both])).toBeNull();
      expect(checkLanguageCommunication([jp, both])).toBeNull();
    });

    it('returns null when all members share the same single language', () => {
      const jp1 = makeMember({ name: 'JP1', language: Language.JAPANESE });
      const jp2 = makeMember({ name: 'JP2', language: Language.JAPANESE });
      const en1 = makeMember({ name: 'EN1', language: Language.ENGLISH });
      const en2 = makeMember({ name: 'EN2', language: Language.ENGLISH });

      expect(checkLanguageCommunication([jp1, jp2])).toBeNull();
      expect(checkLanguageCommunication([en1, en2])).toBeNull();
    });
  });

  describe('checkMinParentsCombined', () => {
    it('returns MIN_PARENTS_COMBINED for a 3-person group with only 1 parent', () => {
      const p1 = makeMember({ name: 'P1', memberType: MemberType.PARENT_SINGLE });
      const h1 = makeMember({ name: 'H1', memberType: MemberType.HELPER });
      const h2 = makeMember({ name: 'H2', memberType: MemberType.HELPER });

      const v = checkMinParentsCombined([p1, h1, h2]);
      expect(v).not.toBeNull();
      expect(v?.type).toBe(ViolationType.MIN_PARENTS_COMBINED);
      expect(v?.messageKey).toBe('violations.minParentsCombined');
    });

    it('returns null when a 3-person combined group has 2 or more parents', () => {
      const p1 = makeMember({ name: 'P1', memberType: MemberType.PARENT_SINGLE });
      const p2 = makeMember({ name: 'P2', memberType: MemberType.PARENT_COUPLE });
      const h1 = makeMember({ name: 'H1', memberType: MemberType.HELPER });

      expect(checkMinParentsCombined([p1, p2, h1])).toBeNull();
    });

    it('returns null for 0 parents (handled by checkHelperOnlyGroup) or 2-person split groups', () => {
      const p1 = makeMember({ name: 'P1', memberType: MemberType.PARENT_SINGLE });
      const h1 = makeMember({ name: 'H1', memberType: MemberType.HELPER });
      const h2 = makeMember({ name: 'H2', memberType: MemberType.HELPER });
      const h3 = makeMember({ name: 'H3', memberType: MemberType.HELPER });

      expect(checkMinParentsCombined([h1, h2, h3])).toBeNull();
      expect(checkMinParentsCombined([p1, h1])).toBeNull();
    });
  });
});
