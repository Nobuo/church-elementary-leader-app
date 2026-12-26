import { Member } from '@domain/entities/member';

export interface MemberUnavailabilityDto {
  id: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface MemberDto {
  id: string;
  name: string;
  notes: string;
  gender: string;
  language: string;
  gradeGroup: string;
  memberType: string;
  sameGenderOnly: boolean;
  spouseId: string | null;
  availableDates: string[] | null;
  unavailablePeriods: MemberUnavailabilityDto[];
  unavailableWeeks: number[];
  isActive: boolean;
  excludeFromAutoAssign: boolean;
}

export function toMemberDto(member: Member): MemberDto {
  return {
    id: member.id,
    name: member.name,
    notes: member.notes,
    gender: member.gender,
    language: member.language,
    gradeGroup: member.gradeGroup,
    memberType: member.memberType,
    sameGenderOnly: member.sameGenderOnly,
    spouseId: member.spouseId,
    availableDates: member.availableDates ? [...member.availableDates] : null,
    unavailablePeriods: member.unavailablePeriods.map((p) => ({
      id: p.id,
      startDate: p.startDate,
      endDate: p.endDate,
      reason: p.reason,
    })),
    unavailableWeeks: [...member.unavailableWeeks],
    isActive: member.isActive,
    excludeFromAutoAssign: member.excludeFromAutoAssign,
  };
}
