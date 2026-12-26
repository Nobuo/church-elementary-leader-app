import { Result, ok, err } from '@shared/result';
import { asMemberId } from '@shared/types';
import { isValidDateString, monthToDateRange } from '@shared/validators';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import { MemberUnavailabilityDto } from '@application/dto/member-dto';

export interface ConflictingAssignmentInfo {
  date: string;
  assignmentId: string;
  groupNumber: number;
}

export interface ManageMemberUnavailabilityInput {
  action: 'list' | 'add' | 'remove';
  memberId: string;
  month?: string;
  startDate?: string;
  endDate?: string;
  periodReason?: string;
  unavailabilityId?: string;
  dryRun?: boolean;
}

export interface ManageMemberUnavailabilityResult {
  action: 'list' | 'add' | 'remove';
  dryRun: boolean;
  applied: boolean;
  memberId: string;
  memberName: string;
  before: MemberUnavailabilityDto[];
  after: MemberUnavailabilityDto[];
  affectedPeriod?: MemberUnavailabilityDto;
  conflictingAssignments: ConflictingAssignmentInfo[];
}

function findConflictingAssignments(
  memberId: string,
  startDate: string,
  endDate: string,
  scheduleRepo?: ScheduleRepository,
  assignmentRepo?: AssignmentRepository,
): ConflictingAssignmentInfo[] {
  if (!scheduleRepo || !assignmentRepo) return [];

  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  const fiscalYears = new Set<number>();
  for (let y = startYear - 1; y <= endYear; y++) {
    fiscalYears.add(y);
  }

  const scheduleById = new Map<string, string>();
  const matchingScheduleIds = [];
  for (const fy of fiscalYears) {
    for (const s of scheduleRepo.findByFiscalYear(fy)) {
      if (s.date >= startDate && s.date <= endDate && !scheduleById.has(s.id)) {
        scheduleById.set(s.id, s.date);
        matchingScheduleIds.push(s.id);
      }
    }
  }

  if (matchingScheduleIds.length === 0) return [];

  const assignments = assignmentRepo.findByScheduleIds(matchingScheduleIds);
  const conflicts: ConflictingAssignmentInfo[] = [];
  for (const a of assignments) {
    if (a.memberIds.some((mid) => mid === memberId)) {
      const date = scheduleById.get(a.scheduleId) ?? '';
      conflicts.push({
        date,
        assignmentId: a.id,
        groupNumber: a.groupNumber,
      });
    }
  }
  conflicts.sort((a, b) => a.date.localeCompare(b.date) || a.groupNumber - b.groupNumber);
  return conflicts;
}

export function manageMemberUnavailability(
  input: ManageMemberUnavailabilityInput,
  memberRepo: MemberRepository,
  scheduleRepo?: ScheduleRepository,
  assignmentRepo?: AssignmentRepository,
): Result<ManageMemberUnavailabilityResult> {
  const member = memberRepo.findById(asMemberId(input.memberId));
  if (!member) return err('Member not found');

  const before: MemberUnavailabilityDto[] = member.unavailablePeriods.map((p) => ({
    id: p.id,
    startDate: p.startDate,
    endDate: p.endDate,
    reason: p.reason,
  }));

  if (input.action === 'list') {
    return ok({
      action: 'list',
      dryRun: false,
      applied: false,
      memberId: member.id,
      memberName: member.name,
      before,
      after: before,
      conflictingAssignments: [],
    });
  }

  const dryRun = input.dryRun === true;

  if (input.action === 'add') {
    let startDate: string;
    let endDate: string;

    if (input.month) {
      const range = monthToDateRange(input.month);
      if (!range) {
        return err(`Invalid month format (expected YYYY-MM): ${input.month}`);
      }
      startDate = range.startDate;
      endDate = range.endDate;
    } else if (input.startDate) {
      if (!isValidDateString(input.startDate)) {
        return err(`Invalid startDate: ${input.startDate}`);
      }
      startDate = input.startDate;
      endDate = input.endDate && input.endDate.trim() !== '' ? input.endDate : input.startDate;
      if (!isValidDateString(endDate)) {
        return err(`Invalid endDate: ${endDate}`);
      }
    } else {
      return err('Either month (YYYY-MM) or startDate (YYYY-MM-DD) is required');
    }

    const updatedResult = member.addUnavailablePeriod({
      startDate,
      endDate,
      reason: input.periodReason ?? '',
    });
    if (!updatedResult.ok) return updatedResult;

    const updated = updatedResult.value;
    const beforeIds = new Set(before.map((p) => p.id));
    const added = updated.unavailablePeriods.find((p) => !beforeIds.has(p.id));
    const conflicts = findConflictingAssignments(
      member.id,
      startDate,
      endDate,
      scheduleRepo,
      assignmentRepo,
    );

    if (!dryRun) {
      memberRepo.save(updated);
    }

    const after: MemberUnavailabilityDto[] = updated.unavailablePeriods.map((p) => ({
      id: p.id,
      startDate: p.startDate,
      endDate: p.endDate,
      reason: p.reason,
    }));

    return ok({
      action: 'add',
      dryRun,
      applied: !dryRun,
      memberId: member.id,
      memberName: member.name,
      before,
      after,
      affectedPeriod: added
        ? { id: added.id, startDate: added.startDate, endDate: added.endDate, reason: added.reason }
        : undefined,
      conflictingAssignments: conflicts,
    });
  }

  if (input.action === 'remove') {
    if (!input.unavailabilityId) {
      return err('unavailabilityId is required for action "remove"');
    }
    const target = before.find((p) => p.id === input.unavailabilityId);
    const updatedResult = member.removeUnavailablePeriod(input.unavailabilityId);
    if (!updatedResult.ok) return updatedResult;

    const updated = updatedResult.value;
    if (!dryRun) {
      memberRepo.save(updated);
    }

    const after: MemberUnavailabilityDto[] = updated.unavailablePeriods.map((p) => ({
      id: p.id,
      startDate: p.startDate,
      endDate: p.endDate,
      reason: p.reason,
    }));

    return ok({
      action: 'remove',
      dryRun,
      applied: !dryRun,
      memberId: member.id,
      memberName: member.name,
      before,
      after,
      affectedPeriod: target,
      conflictingAssignments: [],
    });
  }

  return err(`Invalid action: ${String(input.action)}`);
}
