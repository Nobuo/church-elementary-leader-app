import { MemberId } from '@shared/types';
import { Member } from '@domain/entities/member';
import { Assignment } from '@domain/entities/assignment';
import { Language, coversJapanese, coversEnglish } from '@domain/value-objects/language';
import { MemberType } from '@domain/value-objects/member-type';
import {
  ConstraintViolation,
  ViolationType,
  Severity,
} from '@domain/value-objects/constraint-violation';

export interface AssignmentContext {
  date: string;
  members: Map<MemberId, Member>;
  existingAssignmentsForMonth: Assignment[];
  assignmentCountsForYear: Map<MemberId, number>;
  pastPairs: Map<string, number>; // "id1-id2" -> 回数
}

export function checkAvailability(member: Member, date: string): boolean {
  return member.isAvailableOn(date);
}

export function checkLanguageBalance(member1: Member, member2: Member): ConstraintViolation | null {
  return checkLanguageBalanceGroup([member1, member2]);
}

export function checkLanguageBalanceGroup(members: Member[]): ConstraintViolation | null {
  const hasJapanese = members.some((m) => coversJapanese(m.language));
  const hasEnglish = members.some((m) => coversEnglish(m.language));

  if (!hasJapanese || !hasEnglish) {
    const missing = !hasJapanese ? 'Japanese' : 'English';
    return {
      type: ViolationType.LANGUAGE_COVERAGE,
      severity: Severity.WARNING,
      memberIds: members.map((m) => m.id),
      message: `Group lacks ${missing} language coverage`,
      messageKey: 'violations.languageCoverage',
      messageParams: { missing },
    };
  }
  return null;
}

/**
 * 言語疎通制約: 英語のみメンバーと日本語のみメンバーが同組になる場合、
 * 日英両対応（BOTH）メンバーが最低1名間に入る必要がある。
 */
export function checkLanguageCommunication(members: Member[]): ConstraintViolation | null {
  if (members.length < 2) return null;
  const hasEnglishOnly = members.some((m) => m.language === Language.ENGLISH);
  const hasJapaneseOnly = members.some((m) => m.language === Language.JAPANESE);
  const hasBilingual = members.some((m) => m.language === Language.BOTH);

  if (hasEnglishOnly && hasJapaneseOnly && !hasBilingual) {
    return {
      type: ViolationType.LANGUAGE_COMMUNICATION,
      severity: Severity.WARNING,
      memberIds: members.map((m) => m.id),
      message: 'Group mixes English-only and Japanese-only members without a bilingual bridge',
      messageKey: 'violations.languageCommunication',
      messageParams: {},
    };
  }
  return null;
}

export function checkSameGenderGroup(members: Member[]): ConstraintViolation | null {
  for (const m of members) {
    if (!m.sameGenderOnly) continue;
    const sameGenderCount = members.filter((other) => other.gender === m.gender).length;
    if (!(sameGenderCount > members.length / 2)) {
      return {
        type: ViolationType.SAME_GENDER,
        severity: Severity.WARNING,
        memberIds: [m.id],
        message: `${m.name} requires same-gender pairing`,
        messageKey: 'violations.sameGender',
        messageParams: { name: m.name },
      };
    }
  }
  return null;
}

export function checkSameGender(member1: Member, member2: Member): ConstraintViolation | null {
  return checkSameGenderGroup([member1, member2]);
}

export function checkMonthlyDuplicate(
  memberId: MemberId,
  existingAssignments: Assignment[],
): ConstraintViolation | null {
  const alreadyAssigned = existingAssignments.some((a) => a.containsMember(memberId));
  if (alreadyAssigned) {
    return {
      type: ViolationType.MONTHLY_DUPLICATE,
      severity: Severity.WARNING,
      memberIds: [memberId],
      message: `Member is already assigned this month`,
      messageKey: 'violations.monthlyDuplicate',
      messageParams: {},
    };
  }
  return null;
}

export function checkSpouseSameGroup(member1: Member, member2: Member): ConstraintViolation | null {
  return checkSpouseSameGroupMulti([member1, member2]);
}

export function checkSpouseSameGroupMulti(members: Member[]): ConstraintViolation | null {
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const mi = members[i];
      const mj = members[j];
      if (
        mi.memberType === MemberType.PARENT_COUPLE &&
        mj.memberType === MemberType.PARENT_COUPLE &&
        mi.spouseId === mj.id
      ) {
        return {
          type: ViolationType.SPOUSE_SAME_GROUP,
          severity: Severity.WARNING,
          memberIds: [mi.id, mj.id],
          message: `Spouses ${mi.name} and ${mj.name} are in the same group`,
          messageKey: 'violations.spouseSameGroup',
          messageParams: { name1: mi.name, name2: mj.name },
        };
      }
    }
  }
  return null;
}

/**
 * 同じメンバーの担当間隔の最小日数。
 * 担当と担当の間に最低2週空ける（例: 1/10 → 1/17・1/24はNG、1/31[21日差]からOK）。
 */
export const MIN_INTERVAL_DAYS = 21;

export function checkMinInterval(
  memberId: MemberId,
  date: string,
  existingAssignments: Assignment[],
  scheduleIdToDate: Map<string, string>,
): ConstraintViolation | null {
  const targetDate = new Date(date);
  const minIntervalMs = MIN_INTERVAL_DAYS * 24 * 60 * 60 * 1000;

  for (const assignment of existingAssignments) {
    if (!assignment.containsMember(memberId)) continue;
    const assignedDateStr = scheduleIdToDate.get(assignment.scheduleId);
    if (!assignedDateStr) continue;
    const assignedDate = new Date(assignedDateStr);
    const diff = Math.abs(targetDate.getTime() - assignedDate.getTime());
    if (diff < minIntervalMs) {
      return {
        type: ViolationType.MIN_INTERVAL,
        severity: Severity.WARNING,
        memberIds: [memberId],
        message: 'Member has another assignment within 3 weeks (minimum 2 weeks off required)',
        messageKey: 'violations.minInterval',
        messageParams: {},
      };
    }
  }
  return null;
}

export function checkExcessiveCount(
  members: Member[],
  assignmentCounts: Map<MemberId, number>,
  totalSlots: number,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];
  const activeMembers = members.filter((m) => m.isActive && !m.excludeFromAutoAssign);
  if (activeMembers.length === 0 || totalSlots === 0) return violations;

  const expectedCount = totalSlots / activeMembers.length;
  const tooManyThreshold = Math.max(expectedCount * 1.5, expectedCount + 2);
  const tooFewThreshold = Math.min(expectedCount * 0.5, expectedCount - 2);

  for (const member of activeMembers) {
    const count = assignmentCounts.get(member.id) ?? 0;
    const expected = String(Math.round(expectedCount * 10) / 10);
    if (count > tooManyThreshold) {
      violations.push({
        type: ViolationType.EXCESSIVE_COUNT,
        severity: Severity.WARNING,
        memberIds: [member.id],
        message: `${member.name}: ${count} assignments (expected ~${expected}, too many)`,
        messageKey: 'violations.excessiveCount',
        messageParams: { name: member.name, count: String(count), expected, direction: 'tooMany' },
      });
    } else if (count < tooFewThreshold && count > 0) {
      violations.push({
        type: ViolationType.EXCESSIVE_COUNT,
        severity: Severity.WARNING,
        memberIds: [member.id],
        message: `${member.name}: ${count} assignments (expected ~${expected}, too few)`,
        messageKey: 'violations.excessiveCount',
        messageParams: { name: member.name, count: String(count), expected, direction: 'tooFew' },
      });
    }
  }

  return violations;
}

export function checkClassLanguageCoverage(allMembers: Member[]): ConstraintViolation[] {
  const bothCount = allMembers.filter((m) => m.language === Language.BOTH).length;
  if (bothCount < 2) {
    return [
      {
        type: ViolationType.CLASS_LANGUAGE_COVERAGE,
        severity: Severity.WARNING,
        memberIds: allMembers.map((m) => m.id),
        message: `Not enough bilingual leaders for split-class day (required: 2, actual: ${bothCount})`,
        messageKey: 'violations.classLanguageCoverage',
        messageParams: { count: String(bothCount) },
      },
    ];
  }
  return [];
}

export function checkHelperOnlyGroup(members: Member[]): ConstraintViolation | null {
  if (members.length < 2) return null;
  if (members.every((m) => m.memberType === MemberType.HELPER)) {
    return {
      type: ViolationType.HELPER_ONLY_GROUP,
      severity: Severity.WARNING,
      memberIds: members.map((m) => m.id),
      message: 'Group cannot consist only of helpers (at least 1 parent is required)',
      messageKey: 'violations.helperOnlyGroup',
      messageParams: {},
    };
  }
  return null;
}

export function checkAll(
  member1: Member,
  member2: Member,
  _context: AssignmentContext,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  const langViolation = checkLanguageBalance(member1, member2);
  if (langViolation) violations.push(langViolation);

  const commViolation = checkLanguageCommunication([member1, member2]);
  if (commViolation) violations.push(commViolation);

  const genderViolation = checkSameGender(member1, member2);
  if (genderViolation) violations.push(genderViolation);

  const spouseViolation = checkSpouseSameGroup(member1, member2);
  if (spouseViolation) violations.push(spouseViolation);

  const helperOnlyViolation = checkHelperOnlyGroup([member1, member2]);
  if (helperOnlyViolation) violations.push(helperOnlyViolation);

  return violations;
}
