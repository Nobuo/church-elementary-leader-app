import { describe, it, expect } from 'vitest';
import { Member, getNthSundayOfMonth } from '@domain/entities/member';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { createMemberId } from '@shared/types';

describe('Member', () => {
  const validInput = {
    name: 'Taro Tanaka',
    gender: Gender.MALE,
    language: Language.JAPANESE,
    gradeGroup: GradeGroup.UPPER,
    memberType: MemberType.PARENT_SINGLE,
    sameGenderOnly: false,
    spouseId: null,
    availableDates: null,
  };

  it('creates a valid member', () => {
    const result = Member.create(validInput);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('Taro Tanaka');
      expect(result.value.isActive).toBe(true);
    }
  });

  it('rejects empty name', () => {
    const result = Member.create({ ...validInput, name: '' });
    expect(result.ok).toBe(false);
  });

  it('allows PARENT_COUPLE without spouseId (spouse registered later)', () => {
    const result = Member.create({
      ...validInput,
      memberType: MemberType.PARENT_COUPLE,
      spouseId: null,
    });
    expect(result.ok).toBe(true);
  });

  it('rejects non-PARENT_COUPLE with spouseId', () => {
    const result = Member.create({
      ...validInput,
      memberType: MemberType.PARENT_SINGLE,
      spouseId: createMemberId(),
    });
    expect(result.ok).toBe(false);
  });

  it('accepts PARENT_COUPLE with spouseId', () => {
    const result = Member.create({
      ...validInput,
      memberType: MemberType.PARENT_COUPLE,
      spouseId: createMemberId(),
    });
    expect(result.ok).toBe(true);
  });

  it('deactivates a member', () => {
    const result = Member.create(validInput);
    if (!result.ok) throw new Error('should succeed');
    const deactivated = result.value.deactivate();
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.name).toBe('Taro Tanaka');
  });

  it('reactivates a deactivated member', () => {
    const result = Member.create(validInput);
    if (!result.ok) throw new Error('should succeed');
    const deactivated = result.value.deactivate();
    expect(deactivated.isActive).toBe(false);
    const reactivated = deactivated.reactivate();
    expect(reactivated.isActive).toBe(true);
    expect(reactivated.name).toBe('Taro Tanaka');
  });

  it('checks availability when no constraints', () => {
    const result = Member.create(validInput);
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.isAvailableOn('2026-04-05')).toBe(true);
  });

  it('checks availability with specific dates', () => {
    const result = Member.create({
      ...validInput,
      availableDates: ['2026-04-05', '2026-04-12'],
    });
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.isAvailableOn('2026-04-05')).toBe(true);
    expect(result.value.isAvailableOn('2026-04-19')).toBe(false);
  });

  describe('unavailableWeeks (recurring Nth Sunday)', () => {
    it('computes 1st..5th Sunday accurately and returns null for non-Sundays', () => {
      expect(getNthSundayOfMonth('2027-01-03')).toBe(1);
      expect(getNthSundayOfMonth('2027-01-10')).toBe(2);
      expect(getNthSundayOfMonth('2027-01-17')).toBe(3);
      expect(getNthSundayOfMonth('2027-01-24')).toBe(4);
      expect(getNthSundayOfMonth('2027-01-31')).toBe(5);
      expect(getNthSundayOfMonth('2027-01-18')).toBeNull(); // Monday
      expect(getNthSundayOfMonth('invalid')).toBeNull();
    });

    it('deduplicates, sorts, and evaluates unavailableWeeks in isAvailableOn', () => {
      const result = Member.create({
        ...validInput,
        unavailableWeeks: [4, 3, 3],
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('should succeed');

      expect(result.value.unavailableWeeks).toEqual([3, 4]);
      expect(result.value.isAvailableOn('2027-01-03')).toBe(true); // 1st Sun
      expect(result.value.isAvailableOn('2027-01-10')).toBe(true); // 2nd Sun
      expect(result.value.isAvailableOn('2027-01-17')).toBe(false); // 3rd Sun
      expect(result.value.isAvailableOn('2027-01-24')).toBe(false); // 4th Sun
      expect(result.value.isAvailableOn('2027-01-31')).toBe(true); // 5th Sun
      // Also applies in another month (Feb 2027: 3rd Sun = 2/21, 4th Sun = 2/28)
      expect(result.value.isAvailableOn('2027-02-14')).toBe(true); // 2nd Sun
      expect(result.value.isAvailableOn('2027-02-21')).toBe(false); // 3rd Sun
      expect(result.value.isAvailableOn('2027-02-28')).toBe(false); // 4th Sun
    });

    it('rejects out-of-range or non-integer unavailableWeeks', () => {
      expect(Member.create({ ...validInput, unavailableWeeks: [0] }).ok).toBe(false);
      expect(Member.create({ ...validInput, unavailableWeeks: [6] }).ok).toBe(false);
      expect(Member.create({ ...validInput, unavailableWeeks: [2.5] }).ok).toBe(false);
    });
  });
});
