import { MemberId, ScheduleId } from '@shared/types';
import { Member } from '@domain/entities/member';
import { Schedule } from '@domain/entities/schedule';
import { Assignment } from '@domain/entities/assignment';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { Language, coversJapanese, coversEnglish } from '@domain/value-objects/language';
import {
  ConstraintViolation,
  ViolationType,
  Severity,
} from '@domain/value-objects/constraint-violation';
import {
  checkSameGenderGroup,
  checkMinInterval,
  checkHelperOnlyGroup,
} from '@domain/services/constraint-checker';

interface GenerationContext {
  schedules: Schedule[];
  members: Member[];
  existingAssignments: Assignment[];
  assignmentCounts: Map<MemberId, number>;
  scheduleIdToDate: Map<ScheduleId, string>;
}

interface PoolBalanceContext {
  recentCounts: Map<MemberId, number>;
  poolMinRecentCount: number;
  poolMinFiscalCount: number;
  adjacentMonthAssigned: Set<MemberId>;
  sameMonthAssigned: Set<MemberId>;
}

const FISCAL_COUNT_DIFF_CAP = 2;
const FISCAL_COUNT_PENALTY_PER_DIFF = 10;
const RECENT_COUNT_PENALTY_PER_DIFF = 50;
const ADJACENT_MONTH_PENALTY = 50;
const MONTHLY_DUPLICATE_PENALTY = 500;

function toMonthIndex(dateStr: string): number | null {
  const parts = dateStr.split('-');
  if (parts.length < 2) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  return year * 12 + (month - 1);
}

function buildPoolBalanceContext(
  candidates: Member[],
  dateStr: string,
  allAssignments: Assignment[],
  fiscalCounts: Map<MemberId, number>,
  scheduleIdToDate: Map<ScheduleId, string>,
): PoolBalanceContext {
  const targetMonthIndex = toMonthIndex(dateStr);
  const recentCounts = new Map<MemberId, number>();
  const adjacentMonthAssigned = new Set<MemberId>();
  const sameMonthAssigned = new Set<MemberId>();

  if (targetMonthIndex !== null) {
    for (const assignment of allAssignments) {
      const assignedDate = scheduleIdToDate.get(assignment.scheduleId);
      if (!assignedDate) continue;
      const assignedMonthIndex = toMonthIndex(assignedDate);
      if (assignedMonthIndex === null) continue;

      const monthDiff = targetMonthIndex - assignedMonthIndex;
      if (monthDiff === 0) {
        for (const mid of assignment.memberIds) {
          sameMonthAssigned.add(mid);
        }
      }
      if (Math.abs(monthDiff) === 1) {
        for (const mid of assignment.memberIds) {
          adjacentMonthAssigned.add(mid);
        }
      }
      // 直近3ヶ月（対象月の前2ヶ月〜当月）
      if (monthDiff >= 0 && monthDiff <= 2) {
        for (const mid of assignment.memberIds) {
          recentCounts.set(mid, (recentCounts.get(mid) ?? 0) + 1);
        }
      }
    }
  }

  const poolMinRecentCount =
    candidates.length > 0 ? Math.min(...candidates.map((m) => recentCounts.get(m.id) ?? 0)) : 0;
  const poolMinFiscalCount =
    candidates.length > 0 ? Math.min(...candidates.map((m) => fiscalCounts.get(m.id) ?? 0)) : 0;

  return {
    recentCounts,
    poolMinRecentCount,
    poolMinFiscalCount,
    adjacentMonthAssigned,
    sameMonthAssigned,
  };
}

interface GenerationResult {
  assignments: Assignment[];
  violations: ConstraintViolation[];
}

function pairKey(a: MemberId, b: MemberId): string {
  return [a, b].sort().join('-');
}

/** グループ内の2人組すべてについて pastPairCounts を更新する */
function updatePairCounts(memberIds: MemberId[], pastPairCounts: Map<string, number>): void {
  for (let i = 0; i < memberIds.length; i++) {
    for (let j = i + 1; j < memberIds.length; j++) {
      const pk = pairKey(memberIds[i], memberIds[j]);
      pastPairCounts.set(pk, (pastPairCounts.get(pk) ?? 0) + 1);
    }
  }
}

function shuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

interface ClassContext {
  group1Members: [Member, Member];
}

/**
 * グループ割り当ての候補ペアを採点する（分級日: 1グループ2名）。
 * スコアが低いほどよい候補。
 */
function scorePair(
  member1: Member,
  member2: Member,
  context: GenerationContext,
  monthAssignments: Assignment[],
  dayAssignments: Assignment[],
  pastPairCounts: Map<string, number>,
  dateStr: string,
  balance: PoolBalanceContext,
  classContext?: ClassContext,
  isSplitClassDay?: boolean,
): { score: number; violations: ConstraintViolation[] } {
  let score = 0;
  const violations: ConstraintViolation[] = [];

  // ハード制約: 言語バランス。各グループは日本語と英語の両方をカバーする必要がある
  const hasJapanese = coversJapanese(member1.language) || coversJapanese(member2.language);
  const hasEnglish = coversEnglish(member1.language) || coversEnglish(member2.language);
  if (!hasJapanese || !hasEnglish) {
    score += 100000; // 実質的に不可能
  }

  // ハード制約: クラス別言語カバー（分級日のみ）
  if (classContext) {
    const allFour = [...classContext.group1Members, member1, member2];
    const bothCount = allFour.filter((m) => m.language === Language.BOTH).length;
    if (bothCount < 2) {
      score += 100000;
      violations.push({
        type: ViolationType.CLASS_LANGUAGE_COVERAGE,
        severity: Severity.WARNING,
        memberIds: allFour.map((m) => m.id),
        message: `Not enough bilingual leaders for split-class day (required: 2, actual: ${bothCount})`,
        messageKey: 'violations.classLanguageCoverage',
        messageParams: { count: String(bothCount) },
      });
    }
  }

  // BOTH温存 / 分級日の最適化
  if (!isSplitClassDay) {
    // 合同日: BOTH温存（非BOTHを優先）
    for (const m of [member1, member2]) {
      if (m.language === Language.BOTH) {
        score += 3;
      }
    }
  } else if (!classContext) {
    // 分級日グループ1: ちょうど1名のBOTHを狙う
    const bothInPair = [member1, member2].filter((m) => m.language === Language.BOTH).length;
    if (bothInPair === 0) score += 5; // G1はBOTHを1人出すべき
    if (bothInPair === 2) score += 3; // BOTH+BOTHは過剰消費
  }
  // 分級日グループ2: BOTH優遇なし（ハード制約のみ）

  // ハード制約: 同性制約（多数派ルール）
  const genderViolation = checkSameGenderGroup([member1, member2]);
  if (genderViolation) {
    score += 100000;
    violations.push(genderViolation);
  }

  // ハード制約: ヘルパーのみの組は不可（各グループに保護者が最低1名必要）
  const helperOnlyViolation = checkHelperOnlyGroup([member1, member2]);
  if (helperOnlyViolation) {
    score += 100000;
    violations.push(helperOnlyViolation);
  }

  // 参加可能日優先: 日付制約があるメンバーにボーナスを与える
  for (const m of [member1, member2]) {
    if (m.availableDates && m.availableDates.length > 0) {
      score -= 30;
    }
  }

  // ソフト制約: 月内重複（当月すでに割り当て済みのメンバー1人につきペナルティ500）
  for (const m of [member1, member2]) {
    if (balance.sameMonthAssigned.has(m.id)) {
      score += MONTHLY_DUPLICATE_PENALTY;
    }
  }

  // 均等分布:
  // 1) 直近3ヶ月（対象月の前2ヶ月〜当月）の回数差を主軸にする（差1回につき50）
  // 2) 連続月回避（前月または翌月に割り当て済みのメンバーに+50）
  // 3) 年度累計の差は上限キャップ付きの微調整のみ（最大+20）
  const counts = context.assignmentCounts;
  for (const m of [member1, member2]) {
    const recentCount = balance.recentCounts.get(m.id) ?? 0;
    score += (recentCount - balance.poolMinRecentCount) * RECENT_COUNT_PENALTY_PER_DIFF;

    if (balance.adjacentMonthAssigned.has(m.id)) {
      score += ADJACENT_MONTH_PENALTY;
    }

    const fiscalDiff = Math.max(0, (counts.get(m.id) ?? 0) - balance.poolMinFiscalCount);
    score += Math.min(fiscalDiff, FISCAL_COUNT_DIFF_CAP) * FISCAL_COUNT_PENALTY_PER_DIFF;
  }

  // ソフト制約: 配偶者回避（ペナルティ30）。PARENT_COUPLE のみ対象
  if (
    member1.memberType === MemberType.PARENT_COUPLE &&
    member2.memberType === MemberType.PARENT_COUPLE &&
    member1.spouseId === member2.id
  ) {
    score += 30;
  }

  // 同じ日の別グループに配偶者がいる場合（ペナルティ30）。PARENT_COUPLE のみ対象
  for (const dayAssignment of dayAssignments) {
    for (const m of [member1, member2]) {
      if (m.memberType !== MemberType.PARENT_COUPLE) continue;
      if (m.spouseId && dayAssignment.containsMember(m.spouseId)) {
        score += 30;
      }
    }
  }

  // 最小間隔（2週間）のチェック
  const allExisting = [...context.existingAssignments, ...monthAssignments];
  for (const m of [member1, member2]) {
    const intervalViolation = checkMinInterval(
      m.id,
      dateStr,
      allExisting,
      context.scheduleIdToDate,
    );
    if (intervalViolation) {
      score += 1000;
      violations.push(intervalViolation);
    }
  }

  // ペアの多様性（過去の同ペア1回につきペナルティ10）
  const pk = pairKey(member1.id, member2.id);
  const pairCount = pastPairCounts.get(pk) ?? 0;
  score += pairCount * 10;

  return { score, violations };
}

/**
 * 合同日の割り当て候補グループを採点する（3名または4名、1グループ）。
 * スコアが低いほどよい候補。
 */
function scoreCombinedGroup(
  members: Member[],
  context: GenerationContext,
  monthAssignments: Assignment[],
  pastPairCounts: Map<string, number>,
  balance: PoolBalanceContext,
  dateStr: string,
): { score: number; violations: ConstraintViolation[] } {
  let score = 0;
  const violations: ConstraintViolation[] = [];

  // ハード制約: 言語バランス。JP と EN の両方をカバーする必要がある
  const hasJapanese = members.some((m) => coversJapanese(m.language));
  const hasEnglish = members.some((m) => coversEnglish(m.language));
  if (!hasJapanese || !hasEnglish) {
    score += 100000;
  }

  // ハード制約: 同性制約（多数派ルール）
  const genderViolation = checkSameGenderGroup(members);
  if (genderViolation) {
    score += 100000;
    violations.push(genderViolation);
  }

  // ハード制約: ヘルパーのみの組は不可（各グループに保護者が最低1名必要）
  const helperOnlyViolation = checkHelperOnlyGroup(members);
  if (helperOnlyViolation) {
    score += 100000;
    violations.push(helperOnlyViolation);
  }

  // BOTH温存: BOTH メンバー1名につき +3（合同日のペアロジックと同じ）
  for (const m of members) {
    if (m.language === Language.BOTH) {
      score += 3;
    }
  }

  // 参加可能日優先
  for (const m of members) {
    if (m.availableDates && m.availableDates.length > 0) {
      score -= 30;
    }
  }

  // ソフト制約: 月内重複
  for (const m of members) {
    if (balance.sameMonthAssigned.has(m.id)) {
      score += MONTHLY_DUPLICATE_PENALTY;
    }
  }

  // 均等分布（直近3ヶ月主軸 + 連続月回避 + 年度累計微調整）
  const counts = context.assignmentCounts;
  for (const m of members) {
    const recentCount = balance.recentCounts.get(m.id) ?? 0;
    score += (recentCount - balance.poolMinRecentCount) * RECENT_COUNT_PENALTY_PER_DIFF;

    if (balance.adjacentMonthAssigned.has(m.id)) {
      score += ADJACENT_MONTH_PENALTY;
    }

    const fiscalDiff = Math.max(0, (counts.get(m.id) ?? 0) - balance.poolMinFiscalCount);
    score += Math.min(fiscalDiff, FISCAL_COUNT_DIFF_CAP) * FISCAL_COUNT_PENALTY_PER_DIFF;
  }

  // ソフト制約: 配偶者回避。グループ内の全ペアを確認する
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const mi = members[i];
      const mj = members[j];
      if (
        mi.memberType === MemberType.PARENT_COUPLE &&
        mj.memberType === MemberType.PARENT_COUPLE &&
        mi.spouseId === mj.id
      ) {
        score += 30;
      }
    }
  }

  // 最小間隔（2週間）のチェック
  const allExisting = [...context.existingAssignments, ...monthAssignments];
  for (const m of members) {
    const intervalViolation = checkMinInterval(
      m.id,
      dateStr,
      allExisting,
      context.scheduleIdToDate,
    );
    if (intervalViolation) {
      score += 1000;
      violations.push(intervalViolation);
    }
  }

  // ペアの多様性。グループ内の全ペアを確認する
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const pk = pairKey(members[i].id, members[j].id);
      const pairCount = pastPairCounts.get(pk) ?? 0;
      score += pairCount * 10;
    }
  }

  return { score, violations };
}

interface CombinedGroupResult {
  members: Member[];
  violations: ConstraintViolation[];
}

function pickBestCombinedGroup(
  candidates: Member[],
  targetSize: 3 | 4,
  context: GenerationContext,
  monthAssignments: Assignment[],
  pastPairCounts: Map<string, number>,
  dateStr: string,
): CombinedGroupResult | null {
  if (candidates.length < targetSize) return null;

  const allKnownAssignments = [...context.existingAssignments, ...monthAssignments];
  const balance = buildPoolBalanceContext(
    candidates,
    dateStr,
    allKnownAssignments,
    context.assignmentCounts,
    context.scheduleIdToDate,
  );

  const shuffled = shuffle(candidates);
  let bestScore = Infinity;
  let bestGroup: CombinedGroupResult | null = null;

  const evaluate = (group: Member[]) => {
    const { score, violations } = scoreCombinedGroup(
      group,
      context,
      monthAssignments,
      pastPairCounts,
      balance,
      dateStr,
    );
    if (score < bestScore || (score === bestScore && Math.random() < 0.5)) {
      bestScore = score;
      bestGroup = { members: group, violations };
    }
  };

  if (targetSize === 3) {
    for (let i = 0; i < shuffled.length; i++) {
      for (let j = i + 1; j < shuffled.length; j++) {
        for (let k = j + 1; k < shuffled.length; k++) {
          evaluate([shuffled[i], shuffled[j], shuffled[k]]);
        }
      }
    }
  } else {
    for (let i = 0; i < shuffled.length; i++) {
      for (let j = i + 1; j < shuffled.length; j++) {
        for (let k = j + 1; k < shuffled.length; k++) {
          for (let l = k + 1; l < shuffled.length; l++) {
            evaluate([shuffled[i], shuffled[j], shuffled[k], shuffled[l]]);
          }
        }
      }
    }
  }

  return bestGroup;
}

export function generateAssignments(
  schedules: Schedule[],
  allMembers: Member[],
  existingAssignmentsAll: Assignment[],
  assignmentCounts: Map<MemberId, number>,
  allSchedules?: Schedule[],
): GenerationResult {
  const activeMembers = allMembers.filter((m) => m.isActive && !m.excludeFromAutoAssign);
  const allAssignments: Assignment[] = [];
  const allViolations: ConstraintViolation[] = [];

  // スケジュールIDから日付へのマップを作る
  const scheduleIdToDate = new Map<ScheduleId, string>();
  const schedulesToMap = allSchedules ?? schedules;
  for (const s of schedulesToMap) {
    scheduleIdToDate.set(s.id, s.date);
  }
  // 既存の割り当てから過去ペア回数を作る（2人または3人に対応）
  const pastPairCounts = new Map<string, number>();
  for (const a of existingAssignmentsAll) {
    updatePairCounts([...a.memberIds], pastPairCounts);
  }

  // 生成中に更新できるよう回数をコピーする
  const counts = new Map(assignmentCounts);
  for (const m of activeMembers) {
    if (!counts.has(m.id)) counts.set(m.id, 0);
  }

  const activeDates = shuffle(schedules.filter((s) => !s.isExcluded));

  const monthAssignments: Assignment[] = [];

  const context: GenerationContext = {
    schedules,
    members: activeMembers,
    existingAssignments: existingAssignmentsAll,
    assignmentCounts: counts,
    scheduleIdToDate,
  };

  for (const schedule of activeDates) {
    const dateStr = schedule.date;
    const dayAssignments: Assignment[] = [];

    // 当月すでに割り当て済みのメンバー集合（既存割り当て＋今回の生成分）
    const targetMonthIndex = toMonthIndex(dateStr);
    const assignedInSameMonth = new Set<MemberId>();
    if (targetMonthIndex !== null) {
      for (const a of [...existingAssignmentsAll, ...monthAssignments]) {
        const assignedDate = scheduleIdToDate.get(a.scheduleId);
        if (!assignedDate) continue;
        if (toMonthIndex(assignedDate) === targetMonthIndex) {
          for (const mid of a.memberIds) {
            assignedInSameMonth.add(mid);
          }
        }
      }
    }

    // この日付に参加可能なメンバーを取得する
    // イベント日では HELPER メンバーを除外する
    // ヘルパーは月1回までのため、当月すでに割り当て済みの HELPER は除外する
    // EBT日では英語のみメンバーを除外する（EBT日にしか参加できない場合を除く）
    const available = activeMembers
      .filter((m) => m.isAvailableOn(dateStr))
      .filter((m) => !schedule.isEvent || m.memberType !== MemberType.HELPER)
      .filter((m) => m.memberType !== MemberType.HELPER || !assignedInSameMonth.has(m.id))
      .filter((m) => {
        if (!schedule.isEbt) return true;
        if (m.language !== Language.ENGLISH) return true;
        // 例外: EBT以外の有効日がない場合は候補に残す
        if (m.availableDates && m.availableDates.length > 0) {
          const hasNonEbtDate = activeDates.some(
            (s) => s.date !== dateStr && !s.isEbt && m.isAvailableOn(s.date),
          );
          if (!hasNonEbtDate) return true;
        }
        return false;
      });

    if (!schedule.isSplitClass) {
      // === 合同日: 3人または4人×1グループ ===
      // 全メンバーを1つのプールに入れる（UPPER/LOWER の区別なし）
      const targetCount = schedule.leaderCount;
      if (available.length < targetCount) {
        allViolations.push({
          type: ViolationType.UNEQUAL_COUNT,
          severity: Severity.WARNING,
          memberIds: [],
          message: `Not enough members for combined day ${dateStr}: ${available.length} available`,
          messageKey: 'violations.notEnoughMembersCombined',
          messageParams: { date: dateStr, count: String(available.length) },
        });
        continue;
      }

      const groupResult = pickBestCombinedGroup(
        available,
        targetCount,
        context,
        monthAssignments,
        pastPairCounts,
        dateStr,
      );

      if (groupResult) {
        const assignment = Assignment.create(
          schedule.id,
          1,
          groupResult.members.map((m) => m.id),
        );
        dayAssignments.push(assignment);
        monthAssignments.push(assignment);
        allAssignments.push(assignment);
        allViolations.push(...groupResult.violations);

        for (const m of groupResult.members) {
          counts.set(m.id, (counts.get(m.id) ?? 0) + 1);
        }
        updatePairCounts(
          groupResult.members.map((m) => m.id),
          pastPairCounts,
        );
      } else {
        allViolations.push({
          type: ViolationType.UNEQUAL_COUNT,
          severity: Severity.WARNING,
          memberIds: [],
          message: `Could not form group for combined day ${dateStr}`,
          messageKey: 'violations.cannotFormGroup',
          messageParams: { group: '1', date: dateStr },
        });
      }
    } else {
      // === 分級日: 2人×2グループ（既存ロジック）===
      const upperBase = available.filter(
        (m) => m.gradeGroup === GradeGroup.UPPER || m.gradeGroup === GradeGroup.ANY,
      );
      const lowerBase = available.filter(
        (m) => m.gradeGroup === GradeGroup.LOWER || m.gradeGroup === GradeGroup.ANY,
      );

      // 分級日では、バイリンガル（BOTH）メンバーが学年境界をまたげるようにする
      let upperMembers = upperBase;
      let lowerMembers = lowerBase;
      const upperBothCount = upperBase.filter((m) => m.language === Language.BOTH).length;
      const lowerBothCount = lowerBase.filter((m) => m.language === Language.BOTH).length;
      if (lowerBothCount < 1 && upperBothCount >= 2) {
        lowerMembers = [...lowerBase, ...upperBase.filter((m) => m.language === Language.BOTH)];
      }
      if (upperBothCount < 1 && lowerBothCount >= 2) {
        upperMembers = [...upperBase, ...lowerBase.filter((m) => m.language === Language.BOTH)];
      }

      if (upperMembers.length < 2 || lowerMembers.length < 2) {
        allViolations.push({
          type: ViolationType.UNEQUAL_COUNT,
          severity: Severity.WARNING,
          memberIds: [],
          message: `Not enough members for ${dateStr}: ${upperMembers.length} upper, ${lowerMembers.length} lower`,
          messageKey: 'violations.notEnoughMembers',
          messageParams: {
            date: dateStr,
            upper: String(upperMembers.length),
            lower: String(lowerMembers.length),
          },
        });
        if (upperMembers.length < 1 || lowerMembers.length < 1) continue;
      }

      // グループ1（UPPER）: upperPool から2名選ぶ
      const group1Result = pickBestPairSameGrade(
        upperMembers,
        context,
        monthAssignments,
        dayAssignments,
        pastPairCounts,
        dateStr,
        undefined,
        schedule.isSplitClass,
      );

      if (group1Result) {
        const assignment1 = Assignment.create(schedule.id, 1, [
          group1Result.member1.id,
          group1Result.member2.id,
        ]);
        dayAssignments.push(assignment1);
        monthAssignments.push(assignment1);
        allAssignments.push(assignment1);
        allViolations.push(...group1Result.violations);

        counts.set(group1Result.member1.id, (counts.get(group1Result.member1.id) ?? 0) + 1);
        counts.set(group1Result.member2.id, (counts.get(group1Result.member2.id) ?? 0) + 1);

        const pk = pairKey(group1Result.member1.id, group1Result.member2.id);
        pastPairCounts.set(pk, (pastPairCounts.get(pk) ?? 0) + 1);

        // グループ2（LOWER）: グループ1で使ったメンバーを除き、lowerPool から2名選ぶ
        const usedIds = new Set([group1Result.member1.id, group1Result.member2.id]);
        const remainingLower = lowerMembers.filter((m) => !usedIds.has(m.id));

        const group2ClassContext: ClassContext = {
          group1Members: [group1Result.member1, group1Result.member2] as [Member, Member],
        };

        const group2Result = pickBestPairSameGrade(
          remainingLower,
          context,
          monthAssignments,
          dayAssignments,
          pastPairCounts,
          dateStr,
          group2ClassContext,
          schedule.isSplitClass,
        );

        if (group2Result) {
          const assignment2 = Assignment.create(schedule.id, 2, [
            group2Result.member1.id,
            group2Result.member2.id,
          ]);
          dayAssignments.push(assignment2);
          monthAssignments.push(assignment2);
          allAssignments.push(assignment2);
          allViolations.push(...group2Result.violations);

          counts.set(group2Result.member1.id, (counts.get(group2Result.member1.id) ?? 0) + 1);
          counts.set(group2Result.member2.id, (counts.get(group2Result.member2.id) ?? 0) + 1);

          const pk2 = pairKey(group2Result.member1.id, group2Result.member2.id);
          pastPairCounts.set(pk2, (pastPairCounts.get(pk2) ?? 0) + 1);
        } else {
          allViolations.push({
            type: ViolationType.UNEQUAL_COUNT,
            severity: Severity.WARNING,
            memberIds: [],
            message: `Could not form group 2 for ${dateStr}`,
            messageKey: 'violations.cannotFormGroup',
            messageParams: { group: '2', date: dateStr },
          });
        }
      } else {
        allViolations.push({
          type: ViolationType.UNEQUAL_COUNT,
          severity: Severity.WARNING,
          memberIds: [],
          message: `Could not form group 1 for ${dateStr}`,
          messageKey: 'violations.cannotFormGroup',
          messageParams: { group: '1', date: dateStr },
        });
      }
    }
  }

  return { assignments: allAssignments, violations: allViolations };
}

interface PairResult {
  member1: Member;
  member2: Member;
  violations: ConstraintViolation[];
}

function pickBestPairSameGrade(
  candidates: Member[],
  context: GenerationContext,
  monthAssignments: Assignment[],
  dayAssignments: Assignment[],
  pastPairCounts: Map<string, number>,
  dateStr: string,
  classContext?: ClassContext,
  isSplitClassDay?: boolean,
): PairResult | null {
  if (candidates.length < 2) return null;

  const allKnownAssignments = [...context.existingAssignments, ...monthAssignments];
  const balance = buildPoolBalanceContext(
    candidates,
    dateStr,
    allKnownAssignments,
    context.assignmentCounts,
    context.scheduleIdToDate,
  );

  const shuffled = shuffle(candidates);
  let bestScore = Infinity;
  let bestPair: PairResult | null = null;

  for (let i = 0; i < shuffled.length; i++) {
    for (let j = i + 1; j < shuffled.length; j++) {
      const { score, violations } = scorePair(
        shuffled[i],
        shuffled[j],
        context,
        monthAssignments,
        dayAssignments,
        pastPairCounts,
        dateStr,
        balance,
        classContext,
        isSplitClassDay,
      );

      if (score < bestScore || (score === bestScore && Math.random() < 0.5)) {
        bestScore = score;
        bestPair = { member1: shuffled[i], member2: shuffled[j], violations };
      }
    }
  }

  return bestPair;
}
