import { v4 as uuidv4 } from 'uuid';
import { MemberId, createMemberId } from '@shared/types';
import { Result, ok, err } from '@shared/result';
import { isValidDateString } from '@shared/validators';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';

export interface MemberUnavailability {
  readonly id: string;
  readonly startDate: string; // YYYY-MM-DD
  readonly endDate: string; // YYYY-MM-DD
  readonly reason: string;
}

export interface MemberUnavailabilityInput {
  readonly id?: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly reason?: string;
}

export interface MemberProps {
  readonly id: MemberId;
  readonly name: string;
  readonly notes: string;
  readonly gender: Gender;
  readonly language: Language;
  readonly gradeGroup: GradeGroup;
  readonly memberType: MemberType;
  readonly sameGenderOnly: boolean;
  readonly spouseId: MemberId | null;
  readonly availableDates: readonly string[] | null; // ISO形式の日付文字列
  readonly unavailablePeriods: readonly MemberUnavailability[];
  /** 毎月第N日曜日（1〜5）は不可という繰り返し条件 */
  readonly unavailableWeeks: readonly number[];
  readonly isActive: boolean;
  readonly excludeFromAutoAssign: boolean;
}

export type CreateMemberInput = Omit<
  MemberProps,
  'id' | 'isActive' | 'notes' | 'excludeFromAutoAssign' | 'unavailablePeriods' | 'unavailableWeeks'
> & {
  readonly notes?: string;
  readonly excludeFromAutoAssign?: boolean;
  readonly unavailablePeriods?: readonly MemberUnavailabilityInput[];
  readonly unavailableWeeks?: readonly number[];
};

const MAX_UNAVAILABILITY_REASON_LENGTH = 200;

/**
 * YYYY-MM-DD がその月の第何日曜日か（1〜5）を返す。日曜日でない／不正な日付なら null。
 */
export function getNthSundayOfMonth(dateStr: string): number | null {
  if (!isValidDateString(dateStr)) return null;
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  if (d.getDay() !== 0) return null;
  return Math.floor((day - 1) / 7) + 1;
}

function normalizeUnavailableWeeks(inputs: readonly number[]): Result<number[]> {
  const unique = new Set<number>();
  for (const w of inputs) {
    if (!Number.isInteger(w) || w < 1 || w > 5) {
      return err(`Invalid unavailable week: ${String(w)} (must be an integer between 1 and 5)`);
    }
    unique.add(w);
  }
  return ok([...unique].sort((a, b) => a - b));
}

function normalizeUnavailablePeriods(
  inputs: readonly MemberUnavailabilityInput[],
): Result<MemberUnavailability[]> {
  const normalized: MemberUnavailability[] = [];
  for (const item of inputs) {
    if (!isValidDateString(item.startDate)) {
      return err(`Invalid startDate: ${item.startDate}`);
    }
    if (!isValidDateString(item.endDate)) {
      return err(`Invalid endDate: ${item.endDate}`);
    }
    if (item.startDate > item.endDate) {
      return err(`startDate (${item.startDate}) must be on or before endDate (${item.endDate})`);
    }
    const reason = (item.reason ?? '').trim();
    if (reason.length > MAX_UNAVAILABILITY_REASON_LENGTH) {
      return err(
        `Unavailability reason must be ${MAX_UNAVAILABILITY_REASON_LENGTH} characters or less`,
      );
    }
    normalized.push({
      id: item.id && item.id.trim() !== '' ? item.id.trim() : uuidv4(),
      startDate: item.startDate,
      endDate: item.endDate,
      reason,
    });
  }
  normalized.sort((a, b) => {
    if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
    if (a.endDate !== b.endDate) return a.endDate.localeCompare(b.endDate);
    return a.id.localeCompare(b.id);
  });
  return ok(normalized);
}

export class Member {
  readonly id: MemberId;
  readonly name: string;
  readonly notes: string;
  readonly gender: Gender;
  readonly language: Language;
  readonly gradeGroup: GradeGroup;
  readonly memberType: MemberType;
  readonly sameGenderOnly: boolean;
  readonly spouseId: MemberId | null;
  readonly availableDates: readonly string[] | null;
  readonly unavailablePeriods: readonly MemberUnavailability[];
  readonly unavailableWeeks: readonly number[];
  readonly isActive: boolean;
  readonly excludeFromAutoAssign: boolean;

  private constructor(props: MemberProps) {
    this.id = props.id;
    this.name = props.name;
    this.notes = props.notes;
    this.gender = props.gender;
    this.language = props.language;
    this.gradeGroup = props.gradeGroup;
    this.memberType = props.memberType;
    this.sameGenderOnly = props.sameGenderOnly;
    this.spouseId = props.spouseId;
    this.availableDates = props.availableDates;
    this.unavailablePeriods = props.unavailablePeriods;
    this.unavailableWeeks = props.unavailableWeeks;
    this.isActive = props.isActive;
    this.excludeFromAutoAssign = props.excludeFromAutoAssign;
  }

  static create(input: CreateMemberInput): Result<Member> {
    const notes = input.notes ?? '';

    if (!input.name.trim()) {
      return err('Name is required');
    }
    if (input.name.length > 200) {
      return err('Name must be 200 characters or less');
    }
    if (notes.length > 2000) {
      return err('Notes must be 2000 characters or less');
    }

    if (input.memberType !== MemberType.PARENT_COUPLE && input.spouseId) {
      return err('Only PARENT_COUPLE can have a spouseId');
    }

    const periodsResult = normalizeUnavailablePeriods(input.unavailablePeriods ?? []);
    if (!periodsResult.ok) return periodsResult;

    const weeksResult = normalizeUnavailableWeeks(input.unavailableWeeks ?? []);
    if (!weeksResult.ok) return weeksResult;

    return ok(
      new Member({
        ...input,
        notes,
        id: createMemberId(),
        isActive: true,
        excludeFromAutoAssign: input.excludeFromAutoAssign ?? false,
        unavailablePeriods: periodsResult.value,
        unavailableWeeks: weeksResult.value,
      }),
    );
  }

  static reconstruct(
    props: Omit<
      MemberProps,
      'excludeFromAutoAssign' | 'unavailablePeriods' | 'unavailableWeeks'
    > & {
      readonly excludeFromAutoAssign?: boolean;
      readonly unavailablePeriods?: readonly MemberUnavailability[];
      readonly unavailableWeeks?: readonly number[];
    },
  ): Member {
    return new Member({
      ...props,
      excludeFromAutoAssign: props.excludeFromAutoAssign ?? false,
      unavailablePeriods: props.unavailablePeriods ?? [],
      unavailableWeeks: props.unavailableWeeks ?? [],
    });
  }

  update(
    changes: Partial<Omit<MemberProps, 'id' | 'unavailablePeriods' | 'unavailableWeeks'>> & {
      readonly unavailablePeriods?: readonly MemberUnavailabilityInput[];
      readonly unavailableWeeks?: readonly number[];
    },
  ): Result<Member> {
    const { unavailablePeriods: rawPeriods, unavailableWeeks: rawWeeks, ...restChanges } = changes;
    let unavailablePeriods = this.unavailablePeriods;
    if (rawPeriods !== undefined) {
      const periodsResult = normalizeUnavailablePeriods(rawPeriods);
      if (!periodsResult.ok) return periodsResult;
      unavailablePeriods = periodsResult.value;
    }

    let unavailableWeeks = this.unavailableWeeks;
    if (rawWeeks !== undefined) {
      const weeksResult = normalizeUnavailableWeeks(rawWeeks);
      if (!weeksResult.ok) return weeksResult;
      unavailableWeeks = weeksResult.value;
    }

    const updated: MemberProps = {
      ...this.toProps(),
      ...restChanges,
      unavailablePeriods,
      unavailableWeeks,
    };

    if (!updated.name.trim()) {
      return err('Name is required');
    }
    if (updated.name.length > 200) {
      return err('Name must be 200 characters or less');
    }
    if (updated.notes.length > 2000) {
      return err('Notes must be 2000 characters or less');
    }

    if (updated.memberType !== MemberType.PARENT_COUPLE && updated.spouseId) {
      return err('Only PARENT_COUPLE can have a spouseId');
    }

    return ok(new Member(updated));
  }

  addUnavailablePeriod(input: MemberUnavailabilityInput): Result<Member> {
    return this.update({
      unavailablePeriods: [...this.unavailablePeriods, input],
    });
  }

  removeUnavailablePeriod(unavailabilityId: string): Result<Member> {
    const exists = this.unavailablePeriods.some((p) => p.id === unavailabilityId);
    if (!exists) {
      return err(`Unavailable period not found: ${unavailabilityId}`);
    }
    return this.update({
      unavailablePeriods: this.unavailablePeriods.filter((p) => p.id !== unavailabilityId),
    });
  }

  deactivate(): Member {
    return new Member({ ...this.toProps(), isActive: false });
  }

  reactivate(): Member {
    return new Member({ ...this.toProps(), isActive: true });
  }

  withSpouseId(spouseId: MemberId | null): Member {
    return new Member({ ...this.toProps(), spouseId });
  }

  isAvailableOn(dateStr: string): boolean {
    if (this.availableDates && !this.availableDates.includes(dateStr)) {
      return false;
    }
    if (this.unavailablePeriods.some((p) => dateStr >= p.startDate && dateStr <= p.endDate)) {
      return false;
    }
    if (this.unavailableWeeks.length > 0) {
      const nthSunday = getNthSundayOfMonth(dateStr);
      if (nthSunday !== null && this.unavailableWeeks.includes(nthSunday)) {
        return false;
      }
    }
    return true;
  }

  private toProps(): MemberProps {
    return {
      id: this.id,
      name: this.name,
      notes: this.notes,
      gender: this.gender,
      language: this.language,
      gradeGroup: this.gradeGroup,
      memberType: this.memberType,
      sameGenderOnly: this.sameGenderOnly,
      spouseId: this.spouseId,
      availableDates: this.availableDates,
      unavailablePeriods: this.unavailablePeriods,
      unavailableWeeks: this.unavailableWeeks,
      isActive: this.isActive,
      excludeFromAutoAssign: this.excludeFromAutoAssign,
    };
  }
}
