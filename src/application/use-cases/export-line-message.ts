import { MemberId, ScheduleId } from '@shared/types';
import { Member } from '@domain/entities/member';
import { Schedule } from '@domain/entities/schedule';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import {
  formatLineMessage,
  LineExportRange,
  LineMessageLang,
} from '@domain/services/line-message-formatter';

export interface ExportLineMessageInput {
  year: number;
  month: number;
  lang: LineMessageLang;
  range?: LineExportRange;
}

export interface ExportLineMessageResult {
  text: string;
  startYear: number;
  startMonth: number;
  endYear: number;
  endMonth: number;
  monthCount: number;
}

const VALID_RANGES = new Set<LineExportRange>(['1m', '3m', '6m', 'all_future']);

export function isValidLineExportRange(value: string): value is LineExportRange {
  return VALID_RANGES.has(value as LineExportRange);
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function formatYearMonthFirstDay(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

function parseYearMonth(dateStr: string): { year: number; month: number } {
  const [y, m] = dateStr.split('-').map(Number);
  return { year: y, month: m };
}

export function exportLineMessage(
  input: ExportLineMessageInput,
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
): ExportLineMessageResult {
  const { year, month, lang } = input;
  const range: LineExportRange = input.range ?? '1m';

  let schedules: Schedule[];
  if (range === '1m') {
    schedules = scheduleRepo.findByMonth(year, month);
  } else {
    const startDate = formatYearMonthFirstDay(year, month);
    const fromStart = scheduleRepo.findFromDate(startDate);
    if (range === 'all_future') {
      schedules = fromStart;
    } else {
      const span = range === '3m' ? 3 : 6;
      const endExclusive = addMonths(year, month, span);
      const endExclusiveDate = formatYearMonthFirstDay(endExclusive.year, endExclusive.month);
      schedules = fromStart.filter((s) => s.date < endExclusiveDate);
    }
  }

  const scheduleIds = schedules.map((s) => s.id);
  const assignments = assignmentRepo.findByScheduleIds(scheduleIds);
  const assignedScheduleIds = new Set<ScheduleId>(assignments.map((a) => a.scheduleId));

  const assignedSchedules = schedules
    .filter((s) => !s.isExcluded && assignedScheduleIds.has(s.id))
    .sort((a, b) => a.date.localeCompare(b.date));

  const members = memberRepo.findAll(false);
  const memberMap = new Map<MemberId, Member>();
  for (const m of members) memberMap.set(m.id, m);

  const text = formatLineMessage(assignments, schedules, memberMap, year, month, lang);

  if (assignedSchedules.length === 0) {
    return {
      text,
      startYear: year,
      startMonth: month,
      endYear: year,
      endMonth: month,
      monthCount: 0,
    };
  }

  const first = parseYearMonth(assignedSchedules[0].date);
  const last = parseYearMonth(assignedSchedules[assignedSchedules.length - 1].date);
  const distinctMonths = new Set(assignedSchedules.map((s) => s.date.slice(0, 7)));

  return {
    text,
    startYear: first.year,
    startMonth: first.month,
    endYear: last.year,
    endMonth: last.month,
    monthCount: distinctMonths.size,
  };
}
