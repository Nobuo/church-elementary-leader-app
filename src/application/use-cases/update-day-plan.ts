import { Result, ok, err } from '@shared/result';
import { asMemberId, MemberId } from '@shared/types';
import { isValidDateString } from '@shared/validators';
import { Assignment } from '@domain/entities/assignment';
import { Member } from '@domain/entities/member';
import { LeaderCount, Schedule, SplitType } from '@domain/entities/schedule';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import {
  checkClassLanguageCoverage,
  checkHelperOnlyGroup,
  checkLanguageBalanceGroup,
  checkLanguageCommunication,
  checkMinInterval,
  checkMinParentsCombined,
  checkMonthlyDuplicate,
  checkSameGender,
  checkSpouseSameGroupMulti,
} from '@domain/services/constraint-checker';
import {
  ConstraintViolation,
  Severity,
  ViolationType,
} from '@domain/value-objects/constraint-violation';
import { getFiscalYear } from '@domain/value-objects/fiscal-year';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { ScheduleDto } from '@application/use-cases/generate-monthly-schedule';

export interface DayPlanGroupInput {
  groupNumber: 1 | 2;
  memberIds: string[];
}

export interface UpdateDayPlanInput {
  date: string;
  mode?: 'combined' | 'split';
  splitType?: SplitType;
  leaderCount?: LeaderCount;
  isEvent?: boolean;
  isEbt?: boolean;
  isExcluded?: boolean;
  /** 合同日（グループ1）の簡略指定。groups と同時指定不可 */
  memberIds?: string[];
  /** グループごとの明示指定 */
  groups?: DayPlanGroupInput[];
  dryRun?: boolean;
}

export interface DayPlanMemberSummary {
  id: string;
  name: string;
  gradeGroup: string;
}

export interface DayPlanGroupSummary {
  groupNumber: number;
  gradeGroup: string;
  members: DayPlanMemberSummary[];
  vacantSlots: number;
}

export interface DayPlanSnapshot {
  schedule: ScheduleDto;
  groups: DayPlanGroupSummary[];
}

export interface UpdateDayPlanResult {
  dryRun: boolean;
  applied: boolean;
  date: string;
  before: DayPlanSnapshot;
  after: DayPlanSnapshot;
  violations: ConstraintViolation[];
}

type RunInTransaction = <T>(fn: () => T) => T;

function toScheduleDto(s: Schedule): ScheduleDto {
  return {
    id: s.id,
    date: s.date,
    isExcluded: s.isExcluded,
    isEvent: s.isEvent,
    isEbt: s.isEbt,
    isSplitClass: s.isSplitClass,
    splitType: s.splitType,
    eventNameJa: s.eventNameJa,
    eventNameEn: s.eventNameEn,
    noteJa: s.noteJa,
    noteEn: s.noteEn,
    leaderCount: s.leaderCount,
    year: s.year,
  };
}

function summarizeGroups(
  schedule: Schedule,
  assignments: Assignment[],
  memberMap: Map<string, Member>,
): DayPlanGroupSummary[] {
  const maxPerGroup = schedule.isSplitClass ? 2 : schedule.leaderCount;
  return [...assignments]
    .sort((a, b) => a.groupNumber - b.groupNumber)
    .map((a) => ({
      groupNumber: a.groupNumber,
      gradeGroup:
        !schedule.isSplitClass && a.memberIds.length >= 3
          ? 'MIXED'
          : schedule.isSplitClass
            ? a.groupNumber === 1
              ? GradeGroup.UPPER
              : GradeGroup.LOWER
            : 'MIXED',
      members: a.memberIds.map((mid) => {
        const m = memberMap.get(mid);
        return {
          id: mid,
          name: m?.name ?? 'Unknown',
          gradeGroup: m?.gradeGroup ?? GradeGroup.LOWER,
        };
      }),
      vacantSlots: Math.max(0, maxPerGroup - a.memberIds.length),
    }));
}

export function updateDayPlan(
  input: UpdateDayPlanInput,
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
  runInTransaction: RunInTransaction = (fn) => fn(),
): Result<UpdateDayPlanResult> {
  if (!isValidDateString(input.date)) {
    return err(`Invalid date format (expected YYYY-MM-DD): ${input.date}`);
  }
  if (input.memberIds !== undefined && input.groups !== undefined) {
    return err('Cannot specify both memberIds and groups');
  }

  const schedule = scheduleRepo.findByDate(input.date);
  if (!schedule) {
    return err(`Schedule not found for date: ${input.date}`);
  }

  let nextSchedule = schedule;
  if (input.isExcluded !== undefined) {
    nextSchedule = nextSchedule.setExcluded(input.isExcluded);
  }
  if (input.isEvent !== undefined) {
    nextSchedule = nextSchedule.setEvent(input.isEvent);
  }
  if (input.isEbt !== undefined) {
    nextSchedule = nextSchedule.setEbt(input.isEbt);
  }
  if (input.mode !== undefined) {
    nextSchedule = nextSchedule.setSplitClass(input.mode === 'split');
  }
  if (input.splitType !== undefined) {
    if (!nextSchedule.isSplitClass) {
      return err('splitType can only be set when schedule mode is split');
    }
    nextSchedule = nextSchedule.setSplitType(input.splitType);
  }
  if (input.leaderCount !== undefined) {
    if (nextSchedule.isSplitClass) {
      return err('leaderCount can only be set when schedule mode is combined');
    }
    nextSchedule = nextSchedule.setLeaderCount(input.leaderCount);
  }

  const allMembers = memberRepo.findAll(false);
  const memberMap = new Map<string, Member>();
  for (const m of allMembers) {
    memberMap.set(m.id, m);
  }

  const existingAssignments = assignmentRepo.findByScheduleId(schedule.id);
  const before: DayPlanSnapshot = {
    schedule: toScheduleDto(schedule),
    groups: summarizeGroups(schedule, existingAssignments, memberMap),
  };

  const replaceAssignments = input.memberIds !== undefined || input.groups !== undefined;
  let targetGroupsInput: DayPlanGroupInput[] | null = null;
  if (input.memberIds !== undefined) {
    if (nextSchedule.isSplitClass) {
      return err('Use groups (groupNumber 1 and 2) instead of memberIds on a split-class day');
    }
    targetGroupsInput = [{ groupNumber: 1, memberIds: input.memberIds }];
  } else if (input.groups !== undefined) {
    targetGroupsInput = input.groups;
  }

  let nextAssignments: Assignment[] = existingAssignments;

  if (replaceAssignments && targetGroupsInput !== null) {
    const seenGroupNumbers = new Set<number>();
    const seenMemberIds = new Set<string>();
    const built: Assignment[] = [];
    const maxPerGroup = nextSchedule.isSplitClass ? 2 : nextSchedule.leaderCount;

    for (const g of targetGroupsInput) {
      if (g.groupNumber !== 1 && g.groupNumber !== 2) {
        return err(`Invalid groupNumber: ${String(g.groupNumber)}`);
      }
      if (!nextSchedule.isSplitClass && g.groupNumber !== 1) {
        return err('Combined day can only have groupNumber 1');
      }
      if (seenGroupNumbers.has(g.groupNumber)) {
        return err(`Duplicate groupNumber: ${g.groupNumber}`);
      }
      seenGroupNumbers.add(g.groupNumber);

      if (g.memberIds.length > maxPerGroup) {
        return err(
          `Group ${g.groupNumber} exceeds maximum ${maxPerGroup} members (got ${g.memberIds.length})`,
        );
      }

      const brandedIds: MemberId[] = [];
      for (const rawId of g.memberIds) {
        const m = memberMap.get(rawId);
        if (!m) {
          return err(`Member not found: ${rawId}`);
        }
        if (!m.isActive) {
          return err(`Member is inactive: ${m.name} (${rawId})`);
        }
        if (seenMemberIds.has(rawId)) {
          return err(`Member ${m.name} cannot be assigned more than once on ${input.date}`);
        }
        if (nextSchedule.isEvent && m.memberType === MemberType.HELPER) {
          return err(`HELPER member ${m.name} cannot be assigned on event day ${input.date}`);
        }
        seenMemberIds.add(rawId);
        brandedIds.push(asMemberId(rawId));
      }

      if (brandedIds.length > 0) {
        built.push(Assignment.createPartial(nextSchedule.id, g.groupNumber, brandedIds));
      }
    }

    nextAssignments = built;
  }

  // 変更後の制約チェック（ハード制約以外はすべて警告として返す）
  const violations: ConstraintViolation[] = [];
  const fiscalYear = getFiscalYear(new Date(input.date));
  const allFiscalYearSchedules = scheduleRepo.findByFiscalYear(fiscalYear);
  const scheduleMonth = new Date(input.date).getMonth() + 1;
  const scheduleYear = new Date(input.date).getFullYear();
  const monthSchedules = scheduleRepo.findByMonth(scheduleYear, scheduleMonth);
  const otherMonthScheduleIds = monthSchedules.filter((s) => s.id !== schedule.id).map((s) => s.id);
  const otherMonthAssignments = assignmentRepo.findByScheduleIds(otherMonthScheduleIds);

  const scheduleDateMap = new Map<string, string>();
  for (const s of allFiscalYearSchedules) {
    scheduleDateMap.set(s.id, s.date);
  }
  const otherFiscalScheduleIds = allFiscalYearSchedules
    .filter((s) => s.id !== schedule.id)
    .map((s) => s.id);
  const otherFiscalAssignments = assignmentRepo.findByScheduleIds(otherFiscalScheduleIds);

  const allDayMembers: Member[] = [];
  for (const a of nextAssignments) {
    const groupMembers = a.memberIds
      .map((mid) => memberMap.get(mid))
      .filter((m): m is Member => m !== undefined);
    allDayMembers.push(...groupMembers);

    if (groupMembers.length >= 2) {
      const langV = checkLanguageBalanceGroup(groupMembers);
      if (langV) violations.push(langV);

      const commV = checkLanguageCommunication(groupMembers);
      if (commV) violations.push(commV);

      if (nextSchedule.isSplitClass && groupMembers.length === 2) {
        const genderV = checkSameGender(groupMembers[0], groupMembers[1]);
        if (genderV) violations.push(genderV);
      }

      const spouseV = checkSpouseSameGroupMulti(groupMembers);
      if (spouseV) violations.push(spouseV);

      const helperOnlyV = checkHelperOnlyGroup(groupMembers);
      if (helperOnlyV) violations.push(helperOnlyV);

      if (!nextSchedule.isSplitClass) {
        const minParentsV = checkMinParentsCombined(groupMembers);
        if (minParentsV) violations.push(minParentsV);
      }
    }

    for (const m of groupMembers) {
      if (!m.isAvailableOn(input.date)) {
        violations.push({
          type: ViolationType.UNAVAILABLE_DATE,
          severity: Severity.WARNING,
          memberIds: [m.id],
          message: `${m.name} is not available on ${input.date}`,
          messageKey: 'violations.unavailableDate',
          messageParams: { name: m.name, date: input.date },
        });
      }

      if (nextSchedule.isSplitClass) {
        const expectedGrade = a.groupNumber === 1 ? GradeGroup.UPPER : GradeGroup.LOWER;
        if (m.gradeGroup !== GradeGroup.ANY && m.gradeGroup !== expectedGrade) {
          violations.push({
            type: ViolationType.GRADE_GROUP_MISMATCH,
            severity: Severity.WARNING,
            memberIds: [m.id],
            message: `${m.name} is ${m.gradeGroup} but assigned to ${expectedGrade} slot`,
            messageKey: 'violations.gradeGroupMismatch',
            messageParams: {
              name: m.name,
              registered: m.gradeGroup,
              assigned: expectedGrade,
            },
          });
        }
      }

      const dupV = checkMonthlyDuplicate(m.id, otherMonthAssignments);
      if (dupV) violations.push(dupV);

      const intervalV = checkMinInterval(m.id, input.date, otherFiscalAssignments, scheduleDateMap);
      if (intervalV) violations.push(intervalV);
    }
  }

  if (nextSchedule.isSplitClass && allDayMembers.length > 0) {
    violations.push(...checkClassLanguageCoverage(allDayMembers));
  }

  const dryRun = input.dryRun === true;
  if (!dryRun) {
    runInTransaction(() => {
      scheduleRepo.save(nextSchedule);
      if (replaceAssignments) {
        assignmentRepo.deleteByScheduleId(nextSchedule.id);
        for (const a of nextAssignments) {
          assignmentRepo.save(a);
        }
      }
    });
  }

  const after: DayPlanSnapshot = {
    schedule: toScheduleDto(nextSchedule),
    groups: summarizeGroups(nextSchedule, nextAssignments, memberMap),
  };

  return ok({
    dryRun,
    applied: !dryRun,
    date: input.date,
    before,
    after,
    violations,
  });
}
