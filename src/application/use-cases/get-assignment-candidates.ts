import { MemberId } from '@shared/types';
import { Member } from '@domain/entities/member';
import { MemberRepository } from '@domain/repositories/member-repository';
import { ScheduleRepository } from '@domain/repositories/schedule-repository';
import { AssignmentRepository } from '@domain/repositories/assignment-repository';
import { MemberType } from '@domain/value-objects/member-type';
import {
  checkSameGenderGroup,
  checkSpouseSameGroupMulti,
  checkLanguageBalanceGroup,
  checkLanguageCommunication,
  checkMonthlyDuplicate,
  checkMinInterval,
  checkHelperOnlyGroup,
} from '@domain/services/constraint-checker';
import { Language } from '@domain/value-objects/language';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { getFiscalYear } from '@domain/value-objects/fiscal-year';
import { getTodayDateString } from '@shared/date';

export interface CandidateQuery {
  date: string;
  excludeIds: string[];
  partnerIds: string[];
  role: string;
  includeNonRecommended: boolean;
}

export interface AssignmentCandidateDto {
  id: string;
  name: string;
  notes: string;
  count: number;
  warnings: string[];
  recommended: boolean;
  gradeGroup: string;
  isCrossover: boolean;
  hiddenByDefault: boolean;
  excludeFromAutoAssign: boolean;
}

export function getAssignmentCandidates(
  query: CandidateQuery,
  memberRepo: MemberRepository,
  scheduleRepo: ScheduleRepository,
  assignmentRepo: AssignmentRepository,
  asOfDate?: string,
): AssignmentCandidateDto[] {
  const { date, excludeIds, partnerIds, role, includeNonRecommended } = query;

  const schedule = scheduleRepo.findByDate(date);
  const isEventDay = schedule?.isEvent ?? false;
  const isEbtDay = schedule?.isEbt ?? false;
  const isSplitClass = schedule?.isSplitClass ?? false;
  const maxGroupSize = isSplitClass ? 2 : (schedule?.leaderCount ?? 3);

  const activeMembers = memberRepo.findAll(true);
  const partners = partnerIds
    .map((id) => memberRepo.findById(id as MemberId))
    .filter((m): m is Member => m !== null);

  const fiscalYear = getFiscalYear(new Date(date));
  const allFiscalYearSchedules = scheduleRepo.findByFiscalYear(fiscalYear);
  const allScheduleIds = allFiscalYearSchedules.map((s) => s.id);
  const allAssignments = assignmentRepo.findByScheduleIds(allScheduleIds);

  const scheduleMonth = new Date(date).getMonth() + 1;
  const scheduleYear = new Date(date).getFullYear();
  const monthSchedules = scheduleRepo.findByMonth(scheduleYear, scheduleMonth);
  const monthScheduleIds = monthSchedules.map((s) => s.id);
  const monthAssignments = assignmentRepo.findByScheduleIds(monthScheduleIds);

  const scheduleDateMap = new Map<string, string>();
  for (const s of allFiscalYearSchedules) {
    scheduleDateMap.set(s.id, s.date);
  }

  const cutoffDate = asOfDate ?? getTodayDateString();
  const countMap = assignmentRepo.countAllByFiscalYear(fiscalYear, cutoffDate);
  const autoAssignMembers = activeMembers.filter((m) => !m.excludeFromAutoAssign);
  const activeCounts = autoAssignMembers.map((m) => countMap.get(m.id) ?? 0);
  const avgCount =
    activeCounts.length > 0 ? activeCounts.reduce((a, b) => a + b, 0) / activeCounts.length : 0;

  const candidates = activeMembers
    .filter((m) => !excludeIds.includes(m.id))
    .map((m) => {
      const exclusionWarnings: string[] = [];

      if (!m.isAvailableOn(date)) exclusionWarnings.push('unavailableDate');
      if (isEventDay && m.memberType === MemberType.HELPER)
        exclusionWarnings.push('helperOnEventDay');
      if (m.memberType === MemberType.HELPER && checkMonthlyDuplicate(m.id, monthAssignments)) {
        exclusionWarnings.push('helperMonthlyLimit');
      }
      if (
        partners.length > 0 &&
        partners.length + 1 >= maxGroupSize &&
        checkHelperOnlyGroup([m, ...partners])
      ) {
        exclusionWarnings.push('helperOnlyGroup');
      }
      if (!isSplitClass && maxGroupSize >= 3 && m.memberType === MemberType.HELPER) {
        const parentsInGroup = partners.filter((p) => p.memberType !== MemberType.HELPER).length;
        const remainingSlotsAfter = Math.max(0, maxGroupSize - (partners.length + 1));
        if (
          !exclusionWarnings.includes('helperOnlyGroup') &&
          parentsInGroup + remainingSlotsAfter < 2
        ) {
          exclusionWarnings.push('minParentsCombined');
        }
      }

      if (isEbtDay && m.language === Language.ENGLISH) {
        let hasNonEbtDate = true;
        if (m.availableDates && m.availableDates.length > 0) {
          hasNonEbtDate = allFiscalYearSchedules.some(
            (s) => s.date !== date && !s.isExcluded && !s.isEbt && m.isAvailableOn(s.date),
          );
        }
        if (hasNonEbtDate) exclusionWarnings.push('ebtEnglish');
      }

      if (role && (role === GradeGroup.UPPER || role === GradeGroup.LOWER)) {
        const isAllowedRole =
          m.gradeGroup === role || (isSplitClass && m.language === Language.BOTH);
        if (!isAllowedRole) exclusionWarnings.push('gradeGroupMismatch');
      }

      return { member: m, exclusionWarnings };
    })
    .filter((entry) => includeNonRecommended || entry.exclusionWarnings.length === 0)
    .map(({ member: m, exclusionWarnings }) => {
      const warnings: string[] = [...exclusionWarnings];

      if (partners.length > 0) {
        const group = [m, ...partners];
        if (checkLanguageBalanceGroup(group)) warnings.push('language');
        if (checkLanguageCommunication(group)) warnings.push('languageCommunication');
        if (checkSameGenderGroup(group)) warnings.push('sameGender');
        if (checkSpouseSameGroupMulti(group)) warnings.push('spouse');
        if (!warnings.includes('helperOnlyGroup') && checkHelperOnlyGroup(group)) {
          warnings.push('helperOnlyGroup');
        }
      }

      if (checkMonthlyDuplicate(m.id, monthAssignments)) warnings.push('monthlyDuplicate');
      if (checkMinInterval(m.id, date, allAssignments, scheduleDateMap))
        warnings.push('minInterval');

      if (isSplitClass && m.language !== Language.BOTH) {
        warnings.push('classLanguageCoverage');
      }

      const count = countMap.get(m.id) ?? 0;
      if (!m.excludeFromAutoAssign && avgCount > 0 && count > avgCount)
        warnings.push('excessiveCount');

      const isCrossover = role ? m.gradeGroup !== role : false;
      if (isCrossover && !warnings.includes('gradeGroupMismatch'))
        warnings.push('gradeGroupMismatch');

      return {
        id: m.id,
        name: m.name,
        notes: m.notes,
        count,
        warnings,
        recommended: warnings.length === 0,
        gradeGroup: m.gradeGroup,
        isCrossover,
        hiddenByDefault: exclusionWarnings.length > 0,
        excludeFromAutoAssign: m.excludeFromAutoAssign,
      };
    });

  candidates.sort((a, b) => {
    if (a.excludeFromAutoAssign !== b.excludeFromAutoAssign)
      return a.excludeFromAutoAssign ? 1 : -1;
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    if (a.warnings.length !== b.warnings.length) return a.warnings.length - b.warnings.length;
    return a.count - b.count;
  });

  return candidates;
}
