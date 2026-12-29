import { MemberRepository } from '@domain/repositories/member-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { getTodayDateString } from '@shared/date';

export interface AssignmentCountDto {
  id: string;
  name: string;
  count: number;
  excludeFromAutoAssign: boolean;
  assignedDates?: { date: string; groupNumber: number }[];
  upcomingDates?: { date: string; groupNumber: number }[];
}

export interface AssignmentCountSummary {
  max: { count: number; memberName: string };
  min: { count: number; memberName: string };
  average: number;
}

export interface AssignmentCountsResult {
  fiscalYear: number;
  summary: AssignmentCountSummary;
  members: AssignmentCountDto[];
  unassignedWeeks: number;
}

export interface GetAssignmentCountsOptions {
  /** 集計の上限日（YYYY-MM-DD）。未指定時は今日（未来分を除外）。null 指定時は未来分も含める。 */
  maxDate?: string | null;
}

export function getAssignmentCounts(
  fiscalYear: number,
  memberRepo: MemberRepository,
  assignmentRepo: AssignmentRepository,
  scheduleRepo?: ScheduleRepository,
  options?: GetAssignmentCountsOptions,
): AssignmentCountsResult {
  const cutoffDate = options?.maxDate === undefined ? getTodayDateString() : options.maxDate;
  const members = memberRepo.findAll(false);
  const countMap = assignmentRepo.countAllByFiscalYear(fiscalYear, cutoffDate ?? undefined);

  // Gather past (actual) and future (upcoming) assignment dates for each member.
  // count / summary / unassignedWeeks still count only up to cutoffDate (past actuals).
  let unassignedWeeks = 0;
  const memberDatesMap = new Map<string, { date: string; groupNumber: number }[]>();
  const memberUpcomingDatesMap = new Map<string, { date: string; groupNumber: number }[]>();

  if (scheduleRepo) {
    const allSchedules = scheduleRepo.findByFiscalYear(fiscalYear);
    const nonExcludedSchedules = allSchedules.filter((s) => !s.isExcluded);
    const pastActiveSchedules = nonExcludedSchedules.filter(
      (s) => cutoffDate === null || s.date <= cutoffDate,
    );
    const allAssignments = assignmentRepo.findByScheduleIds(nonExcludedSchedules.map((s) => s.id));

    const scheduleDateMap = new Map<string, string>();
    for (const s of nonExcludedSchedules) {
      scheduleDateMap.set(s.id, s.date);
    }

    for (const a of allAssignments) {
      const date = scheduleDateMap.get(a.scheduleId);
      if (!date) continue;
      const targetMap =
        cutoffDate === null || date <= cutoffDate ? memberDatesMap : memberUpcomingDatesMap;
      for (const mid of a.memberIds) {
        if (!targetMap.has(mid)) {
          targetMap.set(mid, []);
        }
        targetMap.get(mid)!.push({ date, groupNumber: a.groupNumber });
      }
    }

    const assignedScheduleIds = new Set(allAssignments.map((a) => a.scheduleId));
    unassignedWeeks = pastActiveSchedules.filter((s) => !assignedScheduleIds.has(s.id)).length;
  }

  const memberCounts: AssignmentCountDto[] = members
    .filter(
      (m) =>
        (m.isActive && !m.excludeFromAutoAssign) ||
        (countMap.get(m.id) ?? 0) > 0 ||
        (memberUpcomingDatesMap.get(m.id)?.length ?? 0) > 0,
    )
    .map((m) => {
      const assignedDates = memberDatesMap.get(m.id) ?? [];
      assignedDates.sort((a, b) => a.date.localeCompare(b.date));
      const upcomingDates = memberUpcomingDatesMap.get(m.id) ?? [];
      upcomingDates.sort((a, b) => a.date.localeCompare(b.date));
      return {
        id: m.id,
        name: m.name,
        count: countMap.get(m.id) ?? 0,
        excludeFromAutoAssign: m.excludeFromAutoAssign,
        assignedDates,
        upcomingDates,
      };
    })
    .sort((a, b) => b.count - a.count);

  if (memberCounts.length === 0) {
    return {
      fiscalYear,
      summary: {
        max: { count: 0, memberName: '' },
        min: { count: 0, memberName: '' },
        average: 0,
      },
      members: [],
      unassignedWeeks,
    };
  }

  const maxMember = memberCounts[0];
  const minMember = memberCounts[memberCounts.length - 1];
  const totalCount = memberCounts.reduce((sum, m) => sum + m.count, 0);

  return {
    fiscalYear,
    summary: {
      max: { count: maxMember.count, memberName: maxMember.name },
      min: { count: minMember.count, memberName: minMember.name },
      average: Math.round((totalCount / memberCounts.length) * 10) / 10,
    },
    members: memberCounts,
    unassignedWeeks,
  };
}
