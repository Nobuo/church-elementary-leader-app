import { describe, it, expect } from 'vitest';
import { Member } from '@domain/entities/member';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { monthToDateRange } from '@shared/validators';

function createBaseMember(overrides?: {
  availableDates?: string[] | null;
  unavailablePeriods?: Array<{ id?: string; startDate: string; endDate: string; reason?: string }>;
}) {
  const result = Member.create({
    name: 'テスト太郎',
    gender: Gender.MALE,
    language: Language.BOTH,
    gradeGroup: GradeGroup.UPPER,
    memberType: MemberType.PARENT_SINGLE,
    sameGenderOnly: false,
    spouseId: null,
    availableDates: overrides?.availableDates ?? null,
    unavailablePeriods: overrides?.unavailablePeriods,
  });
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe('Member unavailablePeriods', () => {
  it('blocks dates inside single-day, range, and full-month unavailable periods', () => {
    const member = createBaseMember({
      unavailablePeriods: [
        { startDate: '2027-01-01', endDate: '2027-01-31', reason: '1月帰省' },
        { startDate: '2027-03-14', endDate: '2027-03-14', reason: '出張' },
      ],
    });

    expect(member.isAvailableOn('2026-12-27')).toBe(true);
    expect(member.isAvailableOn('2027-01-01')).toBe(false);
    expect(member.isAvailableOn('2027-01-17')).toBe(false);
    expect(member.isAvailableOn('2027-01-31')).toBe(false);
    expect(member.isAvailableOn('2027-02-07')).toBe(true);
    expect(member.isAvailableOn('2027-03-14')).toBe(false);
    expect(member.isAvailableOn('2027-03-21')).toBe(true);
  });

  it('intersects whitelist availableDates and blacklist unavailablePeriods', () => {
    const member = createBaseMember({
      availableDates: ['2027-01-10', '2027-01-17', '2027-02-07'],
      unavailablePeriods: [{ startDate: '2027-01-15', endDate: '2027-01-20', reason: '旅行' }],
    });

    expect(member.isAvailableOn('2027-01-10')).toBe(true);
    expect(member.isAvailableOn('2027-01-17')).toBe(false);
    expect(member.isAvailableOn('2027-02-07')).toBe(true);
    expect(member.isAvailableOn('2027-02-14')).toBe(false);
  });

  it('rejects invalid dates and inverted date ranges', () => {
    const invalidDate = Member.create({
      name: 'Invalid',
      gender: Gender.MALE,
      language: Language.JAPANESE,
      gradeGroup: GradeGroup.LOWER,
      memberType: MemberType.PARENT_SINGLE,
      sameGenderOnly: false,
      spouseId: null,
      availableDates: null,
      unavailablePeriods: [{ startDate: '2027-02-30', endDate: '2027-03-01' }],
    });
    expect(invalidDate.ok).toBe(false);

    const inverted = Member.create({
      name: 'Inverted',
      gender: Gender.MALE,
      language: Language.JAPANESE,
      gradeGroup: GradeGroup.LOWER,
      memberType: MemberType.PARENT_SINGLE,
      sameGenderOnly: false,
      spouseId: null,
      availableDates: null,
      unavailablePeriods: [{ startDate: '2027-02-20', endDate: '2027-02-10' }],
    });
    expect(inverted.ok).toBe(false);
  });

  it('supports adding and removing unavailable periods immutably', () => {
    const base = createBaseMember();
    const added = base.addUnavailablePeriod({
      startDate: '2027-01-01',
      endDate: '2027-01-31',
      reason: '1月休み',
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    expect(base.unavailablePeriods).toHaveLength(0);
    expect(added.value.unavailablePeriods).toHaveLength(1);
    const id = added.value.unavailablePeriods[0].id;

    const removed = added.value.removeUnavailablePeriod(id);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.value.unavailablePeriods).toHaveLength(0);

    const missing = removed.value.removeUnavailablePeriod('non-existent');
    expect(missing.ok).toBe(false);
  });
});

describe('monthToDateRange', () => {
  it('converts YYYY-MM to exact first and last day including leap years', () => {
    expect(monthToDateRange('2027-01')).toEqual({
      startDate: '2027-01-01',
      endDate: '2027-01-31',
    });
    expect(monthToDateRange('2027-02')).toEqual({
      startDate: '2027-02-01',
      endDate: '2027-02-28',
    });
    expect(monthToDateRange('2028-02')).toEqual({
      startDate: '2028-02-01',
      endDate: '2028-02-29',
    });
    expect(monthToDateRange('2027-13')).toBeNull();
    expect(monthToDateRange('invalid')).toBeNull();
  });
});
