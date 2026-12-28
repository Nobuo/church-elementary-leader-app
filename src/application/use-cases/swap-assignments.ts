import { Result, ok, err } from '@shared/result';
import { asAssignmentId, asMemberId } from '@shared/types';
import { Assignment } from '@domain/entities/assignment';
import { Member } from '@domain/entities/member';
import { Schedule } from '@domain/entities/schedule';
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

export interface SwapAssignmentsInput {
  assignmentIdA: string;
  memberIdA: string;
  assignmentIdB: string;
  memberIdB: string;
  dryRun?: boolean;
}

export interface SwapSlotSummary {
  assignmentId: string;
  date: string;
  groupNumber: number;
  members: Array<{ id: string; name: string; gradeGroup: string }>;
}

export interface SwapAssignmentsResult {
  dryRun: boolean;
  applied: boolean;
  before: [SwapSlotSummary, SwapSlotSummary];
  after: [SwapSlotSummary, SwapSlotSummary];
  violations: ConstraintViolation[];
}

type RunInTransaction = <T>(fn: () => T) => T;

function summarizeAssignment(
  a: Assignment,
  date: string,
  memberMap: Map<string, Member>,
): SwapSlotSummary {
  return {
    assignmentId: a.id,
    date,
    groupNumber: a.groupNumber,
    members: a.memberIds.map((mid) => {
      const m = memberMap.get(mid);
      return {
        id: mid,
        name: m?.name ?? 'Unknown',
        gradeGroup: m?.gradeGroup ?? GradeGroup.LOWER,
      };
    }),
  };
}

function evaluateSlotViolations(
  updated: Assignment,
  incomingMember: Member,
  schedule: Schedule | null,
  sameDateOtherAssignments: Assignment[],
  memberMap: Map<string, Member>,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
  pendingReplacements: Map<string, Assignment>,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];
  const date = schedule?.date ?? '';
  const isSplit = schedule?.isSplitClass ?? false;

  const groupMembers = updated.memberIds
    .map((mid) => memberMap.get(mid))
    .filter((m): m is Member => m !== undefined);

  if (groupMembers.length >= 2) {
    const langV = checkLanguageBalanceGroup(groupMembers);
    if (langV) violations.push(langV);

    const commV = checkLanguageCommunication(groupMembers);
    if (commV) violations.push(commV);

    if (isSplit && groupMembers.length === 2) {
      const genderV = checkSameGender(groupMembers[0], groupMembers[1]);
      if (genderV) violations.push(genderV);
    }

    const spouseV = checkSpouseSameGroupMulti(groupMembers);
    if (spouseV) violations.push(spouseV);

    const helperOnlyV = checkHelperOnlyGroup(groupMembers);
    if (helperOnlyV) violations.push(helperOnlyV);

    if (!isSplit) {
      const minParentsV = checkMinParentsCombined(groupMembers);
      if (minParentsV) violations.push(minParentsV);
    }
  }

  if (date && !incomingMember.isAvailableOn(date)) {
    violations.push({
      type: ViolationType.UNAVAILABLE_DATE,
      severity: Severity.WARNING,
      memberIds: [incomingMember.id],
      message: `${incomingMember.name} is not available on ${date}`,
      messageKey: 'violations.unavailableDate',
      messageParams: { name: incomingMember.name, date },
    });
  }

  if (isSplit) {
    const expectedGrade = updated.groupNumber === 1 ? GradeGroup.UPPER : GradeGroup.LOWER;
    if (
      incomingMember.gradeGroup !== GradeGroup.ANY &&
      incomingMember.gradeGroup !== expectedGrade
    ) {
      violations.push({
        type: ViolationType.GRADE_GROUP_MISMATCH,
        severity: Severity.WARNING,
        memberIds: [incomingMember.id],
        message: `${incomingMember.name} is ${incomingMember.gradeGroup} but assigned to ${expectedGrade} slot`,
        messageKey: 'violations.gradeGroupMismatch',
        messageParams: {
          name: incomingMember.name,
          registered: incomingMember.gradeGroup,
          assigned: expectedGrade,
        },
      });
    }

    const otherMembers = sameDateOtherAssignments.flatMap((other) => {
      const effective = pendingReplacements.get(other.id) ?? other;
      return effective.memberIds
        .map((mid) => memberMap.get(mid))
        .filter((m): m is Member => m !== undefined);
    });
    if (otherMembers.length > 0) {
      violations.push(...checkClassLanguageCoverage([...groupMembers, ...otherMembers]));
    }
  }

  if (date) {
    const fiscalYear = getFiscalYear(new Date(date));
    const allFiscalYearSchedules = scheduleRepo.findByFiscalYear(fiscalYear);
    const scheduleMonth = new Date(date).getMonth() + 1;
    const scheduleYear = new Date(date).getFullYear();
    const monthSchedules = scheduleRepo.findByMonth(scheduleYear, scheduleMonth);
    const monthAssignments = assignmentRepo
      .findByScheduleIds(monthSchedules.map((s) => s.id))
      .map((a) => pendingReplacements.get(a.id) ?? a)
      .filter((a) => a.id !== updated.id);

    const dupV = checkMonthlyDuplicate(incomingMember.id, monthAssignments);
    if (dupV) violations.push(dupV);

    const scheduleDateMap = new Map<string, string>();
    for (const s of allFiscalYearSchedules) {
      scheduleDateMap.set(s.id, s.date);
    }
    const allAssignments = assignmentRepo
      .findByScheduleIds(allFiscalYearSchedules.map((s) => s.id))
      .map((a) => pendingReplacements.get(a.id) ?? a)
      .filter((a) => a.id !== updated.id);
    const intervalV = checkMinInterval(incomingMember.id, date, allAssignments, scheduleDateMap);
    if (intervalV) violations.push(intervalV);
  }

  return violations;
}

export function swapAssignments(
  input: SwapAssignmentsInput,
  assignmentRepo: AssignmentRepository,
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  runInTransaction: RunInTransaction = (fn) => fn(),
): Result<SwapAssignmentsResult> {
  if (input.assignmentIdA === input.assignmentIdB) {
    return err('Cannot swap within the same assignment group');
  }
  if (input.memberIdA === input.memberIdB) {
    return err('Cannot swap the same member');
  }

  const assignmentA = assignmentRepo.findById(asAssignmentId(input.assignmentIdA));
  if (!assignmentA) return err(`Assignment A not found: ${input.assignmentIdA}`);

  const assignmentB = assignmentRepo.findById(asAssignmentId(input.assignmentIdB));
  if (!assignmentB) return err(`Assignment B not found: ${input.assignmentIdB}`);

  const memberIdA = asMemberId(input.memberIdA);
  const memberIdB = asMemberId(input.memberIdB);

  if (!assignmentA.containsMember(memberIdA)) {
    return err(`Member ${input.memberIdA} is not in assignment ${input.assignmentIdA}`);
  }
  if (!assignmentB.containsMember(memberIdB)) {
    return err(`Member ${input.memberIdB} is not in assignment ${input.assignmentIdB}`);
  }

  const memberA = memberRepo.findById(memberIdA);
  if (!memberA) return err(`Member not found: ${input.memberIdA}`);
  const memberB = memberRepo.findById(memberIdB);
  if (!memberB) return err(`Member not found: ${input.memberIdB}`);

  const scheduleA = scheduleRepo.findById(assignmentA.scheduleId);
  const scheduleB = scheduleRepo.findById(assignmentB.scheduleId);
  const dateA = scheduleA?.date ?? '';
  const dateB = scheduleB?.date ?? '';

  if (scheduleA?.isEvent && memberB.memberType === MemberType.HELPER) {
    return err(`HELPER member ${memberB.name} cannot be assigned on event day ${dateA}`);
  }
  if (scheduleB?.isEvent && memberA.memberType === MemberType.HELPER) {
    return err(`HELPER member ${memberA.name} cannot be assigned on event day ${dateB}`);
  }

  const sameDate = assignmentA.scheduleId === assignmentB.scheduleId;
  const sameDateA = assignmentRepo
    .findByScheduleId(assignmentA.scheduleId)
    .filter((a) => a.id !== assignmentA.id);
  const sameDateB = assignmentRepo
    .findByScheduleId(assignmentB.scheduleId)
    .filter((a) => a.id !== assignmentB.id);

  if (!sameDate) {
    if (
      assignmentA.containsMember(memberIdB) ||
      sameDateA.some((a) => a.containsMember(memberIdB))
    ) {
      return err(`${memberB.name} is already assigned on ${dateA}`);
    }
    if (
      assignmentB.containsMember(memberIdA) ||
      sameDateB.some((a) => a.containsMember(memberIdA))
    ) {
      return err(`${memberA.name} is already assigned on ${dateB}`);
    }
  }

  const updatedA = assignmentA.replaceMember(memberIdA, memberIdB);
  const updatedB = assignmentB.replaceMember(memberIdB, memberIdA);

  const memberMap = new Map<string, Member>();
  for (const m of memberRepo.findAll(false)) {
    memberMap.set(m.id, m);
  }

  const pendingReplacements = new Map<string, Assignment>([
    [updatedA.id, updatedA],
    [updatedB.id, updatedB],
  ]);

  const violations: ConstraintViolation[] = [
    ...evaluateSlotViolations(
      updatedA,
      memberB,
      scheduleA,
      sameDateA,
      memberMap,
      scheduleRepo,
      assignmentRepo,
      pendingReplacements,
    ),
    ...evaluateSlotViolations(
      updatedB,
      memberA,
      scheduleB,
      sameDateB,
      memberMap,
      scheduleRepo,
      assignmentRepo,
      pendingReplacements,
    ),
  ];

  const dryRun = input.dryRun === true;
  if (!dryRun) {
    runInTransaction(() => {
      assignmentRepo.save(updatedA);
      assignmentRepo.save(updatedB);
    });
  }

  return ok({
    dryRun,
    applied: !dryRun,
    before: [
      summarizeAssignment(assignmentA, dateA, memberMap),
      summarizeAssignment(assignmentB, dateB, memberMap),
    ],
    after: [
      summarizeAssignment(updatedA, dateA, memberMap),
      summarizeAssignment(updatedB, dateB, memberMap),
    ],
    violations,
  });
}
