import { MemberId, createMemberId } from '@shared/types';
import { Result, ok, err } from '@shared/result';
import { Gender } from '@domain/value-objects/gender';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';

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
  readonly isActive: boolean;
  readonly excludeFromAutoAssign: boolean;
}

export type CreateMemberInput = Omit<
  MemberProps,
  'id' | 'isActive' | 'notes' | 'excludeFromAutoAssign'
> & {
  readonly notes?: string;
  readonly excludeFromAutoAssign?: boolean;
};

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

    return ok(
      new Member({
        ...input,
        notes,
        id: createMemberId(),
        isActive: true,
        excludeFromAutoAssign: input.excludeFromAutoAssign ?? false,
      }),
    );
  }

  static reconstruct(
    props: Omit<MemberProps, 'excludeFromAutoAssign'> & {
      readonly excludeFromAutoAssign?: boolean;
    },
  ): Member {
    return new Member({
      ...props,
      excludeFromAutoAssign: props.excludeFromAutoAssign ?? false,
    });
  }

  update(changes: Partial<Omit<MemberProps, 'id'>>): Result<Member> {
    const updated = { ...this.toProps(), ...changes };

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
    if (!this.availableDates) return true;
    return this.availableDates.includes(dateStr);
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
      isActive: this.isActive,
      excludeFromAutoAssign: this.excludeFromAutoAssign,
    };
  }
}
