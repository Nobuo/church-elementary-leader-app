import { MemberId, ScheduleId } from '@shared/types';
import { Member } from '@domain/entities/member';
import { Schedule } from '@domain/entities/schedule';
import { Assignment } from '@domain/entities/assignment';
import { GradeGroup } from '@domain/value-objects/grade-group';
import { MemberType } from '@domain/value-objects/member-type';
import { Language } from '@domain/value-objects/language';
import {
  ConstraintViolation,
  ViolationType,
  Severity,
} from '@domain/value-objects/constraint-violation';
import {
  checkLanguageBalanceGroup,
  checkLanguageCommunication,
  checkSameGenderGroup,
  checkSpouseSameGroupMulti,
  checkMinInterval,
  checkHelperOnlyGroup,
  checkMinParentsCombined,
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
  peerMinRecentCount: Map<string, number>;
  peerMinFiscalCount: Map<string, number>;
  lastAssignedDate: Map<MemberId, string>;
  adjacentMonthAssigned: Set<MemberId>;
  sameMonthAssigned: Set<MemberId>;
  freshPeersByGroup: Map<string, Member[]>;
}

const STRUCTURAL_HARD_PENALTY = 500000;
const MIN_PARENTS_COMBINED_PENALTY = 250000;
const MONTHLY_DUPLICATE_HARD_PENALTY = 100000;
const LANGUAGE_COMMUNICATION_PENALTY = 50000;
const MIN_INTERVAL_PENALTY = 10000;
const SPOUSE_SAME_GROUP_PENALTY = 1000;
const PEER_RECENT_COUNT_PENALTY_PER_DIFF = 400;
const ADJACENT_MONTH_PENALTY = 180;
const PEER_FISCAL_COUNT_DIFF_CAP = 3;
const PEER_FISCAL_COUNT_PENALTY_PER_DIFF = 35;
const POOL_FISCAL_COUNT_DIFF_CAP = 2;
const POOL_FISCAL_COUNT_PENALTY_PER_DIFF = 15;
const WEEKS_SINCE_LAST_CAP = 26;
const WEEKS_SINCE_LAST_BONUS_PER_WEEK = 3;
const SPOUSE_SAME_DAY_PENALTY = 30;
const AVAILABLE_DATES_PRIORITY_BONUS = 30;
const UNAVAILABLE_WEEKS_PRIORITY_BONUS = 60;
const EXCESS_SPLIT_BOTH_PENALTY = 300;
const REPEAT_PAIR_PENALTY = 10;
const BOTH_CONSERVATION_PENALTY = 3;
const CROSSOVER_PENALTY = 2;
const MAX_GENERATION_ATTEMPTS = 8;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function toMonthIndex(dateStr: string): number | null {
  const parts = dateStr.split('-');
  if (parts.length < 2) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  return year * 12 + (month - 1);
}

function parseUtcTimestamp(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * 公平ローテーションで比較可能なピアグループキー（学年グループ × 役割[保護者/ヘルパー]）。
 */
function peerGroupKey(member: Member): string {
  const role = member.memberType === MemberType.HELPER ? 'HELPER' : 'PARENT';
  return `${member.gradeGroup}:${role}`;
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
  const lastAssignedDate = new Map<MemberId, string>();
  const adjacentMonthAssigned = new Set<MemberId>();
  const sameMonthAssigned = new Set<MemberId>();

  if (targetMonthIndex !== null) {
    for (const assignment of allAssignments) {
      const assignedDate = scheduleIdToDate.get(assignment.scheduleId);
      if (!assignedDate) continue;
      const assignedMonthIndex = toMonthIndex(assignedDate);
      if (assignedMonthIndex === null) continue;

      const monthDiff = targetMonthIndex - assignedMonthIndex;
      // 対象月より未来の割り当ては過去実績・ローテーション基準に含めない
      if (monthDiff < 0) continue;
      if (monthDiff === 0) {
        for (const mid of assignment.memberIds) {
          sameMonthAssigned.add(mid);
        }
      }
      if (monthDiff === 1) {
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
      // 前回担当日（対象日より前の最新日）
      if (assignedDate < dateStr) {
        for (const mid of assignment.memberIds) {
          const prev = lastAssignedDate.get(mid);
          if (!prev || assignedDate > prev) {
            lastAssignedDate.set(mid, assignedDate);
          }
        }
      }
    }
  }

  // ピアグループごとに「当月未割当の参加可能メンバー」を基準として最小回数・比較対象を算出する
  const allByGroup = new Map<string, Member[]>();
  const freshPeersByGroup = new Map<string, Member[]>();
  for (const m of candidates) {
    const key = peerGroupKey(m);
    const allList = allByGroup.get(key) ?? [];
    allList.push(m);
    allByGroup.set(key, allList);

    if (!sameMonthAssigned.has(m.id)) {
      const freshList = freshPeersByGroup.get(key) ?? [];
      freshList.push(m);
      freshPeersByGroup.set(key, freshList);
    }
  }

  const peerMinRecentCount = new Map<string, number>();
  const peerMinFiscalCount = new Map<string, number>();
  for (const [key, allList] of allByGroup.entries()) {
    const freshList = freshPeersByGroup.get(key);
    const basis = freshList && freshList.length > 0 ? freshList : allList;
    peerMinRecentCount.set(key, Math.min(...basis.map((m) => recentCounts.get(m.id) ?? 0)));
    peerMinFiscalCount.set(key, Math.min(...basis.map((m) => fiscalCounts.get(m.id) ?? 0)));
  }

  const freshAll = candidates.filter((m) => !sameMonthAssigned.has(m.id));
  const poolBasis = freshAll.length > 0 ? freshAll : candidates;
  const poolMinRecentCount =
    poolBasis.length > 0 ? Math.min(...poolBasis.map((m) => recentCounts.get(m.id) ?? 0)) : 0;
  const poolMinFiscalCount =
    poolBasis.length > 0 ? Math.min(...poolBasis.map((m) => fiscalCounts.get(m.id) ?? 0)) : 0;

  return {
    recentCounts,
    poolMinRecentCount,
    poolMinFiscalCount,
    peerMinRecentCount,
    peerMinFiscalCount,
    lastAssignedDate,
    adjacentMonthAssigned,
    sameMonthAssigned,
    freshPeersByGroup,
  };
}

function weeksSinceLastBonus(member: Member, dateStr: string, balance: PoolBalanceContext): number {
  const lastDate = balance.lastAssignedDate.get(member.id);
  if (!lastDate) {
    return WEEKS_SINCE_LAST_CAP * WEEKS_SINCE_LAST_BONUS_PER_WEEK;
  }
  const days = Math.max(
    0,
    Math.floor((parseUtcTimestamp(dateStr) - parseUtcTimestamp(lastDate)) / MS_PER_DAY),
  );
  const weeks = Math.min(WEEKS_SINCE_LAST_CAP, Math.floor(days / 7));
  return weeks * WEEKS_SINCE_LAST_BONUS_PER_WEEK;
}

function scoreMemberRotationAndFairness(
  member: Member,
  dateStr: string,
  counts: Map<MemberId, number>,
  balance: PoolBalanceContext,
): { score: number; violation: ConstraintViolation | null } {
  let score = 0;
  let violation: ConstraintViolation | null = null;

  // ハード制約: 同一人物の月内2回担当を禁止（やむを得ず緩和時は明示警告）
  if (balance.sameMonthAssigned.has(member.id)) {
    score += MONTHLY_DUPLICATE_HARD_PENALTY;
    violation = {
      type: ViolationType.MONTHLY_DUPLICATE,
      severity: Severity.WARNING,
      memberIds: [member.id],
      message: `${member.name} is already assigned this month`,
      messageKey: 'violations.monthlyDuplicateNamed',
      messageParams: { name: member.name },
    };
  }

  // 公平ローテーション（同一学年グループ・同一役割のピア基準）
  const key = peerGroupKey(member);
  const recentCount = balance.recentCounts.get(member.id) ?? 0;
  const minRecent = balance.peerMinRecentCount.get(key) ?? 0;
  const recentDiff = Math.max(0, recentCount - minRecent);
  score += recentDiff * PEER_RECENT_COUNT_PENALTY_PER_DIFF;

  // 連続月回避
  if (balance.adjacentMonthAssigned.has(member.id)) {
    score += ADJACENT_MONTH_PENALTY;
  }

  // 年度累計のピア内バランス + プール全体バランス（主ペナルティは上限キャップ付きで途中参加者の連続割当を防ぎつつ、
  // 上限超過分にも小さい漸増ペナルティを置いて高回数メンバー間の偏りを抑える）
  const fiscalCount = counts.get(member.id) ?? 0;
  const minFiscal = balance.peerMinFiscalCount.get(key) ?? 0;
  const fiscalDiff = Math.max(0, fiscalCount - minFiscal);
  score +=
    Math.min(fiscalDiff, PEER_FISCAL_COUNT_DIFF_CAP) * PEER_FISCAL_COUNT_PENALTY_PER_DIFF +
    Math.max(0, fiscalDiff - PEER_FISCAL_COUNT_DIFF_CAP) * 4;

  const poolFiscalDiff = Math.max(0, fiscalCount - balance.poolMinFiscalCount);
  score +=
    Math.min(poolFiscalDiff, POOL_FISCAL_COUNT_DIFF_CAP) * POOL_FISCAL_COUNT_PENALTY_PER_DIFF +
    Math.max(0, poolFiscalDiff - POOL_FISCAL_COUNT_DIFF_CAP) * 2;

  // 前回担当からの間隔が長い人を優先
  score -= weeksSinceLastBonus(member, dateStr, balance);

  // 参加可能日制限・毎月固定不可週があるメンバーは参加できる日に優先して起用する
  if (member.availableDates && member.availableDates.length > 0) {
    score -= AVAILABLE_DATES_PRIORITY_BONUS;
  }
  if (member.unavailableWeeks.length > 0) {
    score -= UNAVAILABLE_WEEKS_PRIORITY_BONUS;
  }

  return { score, violation };
}

/**
 * 制約競合により同ピア内で一周飛ばし（直近窓でまだ少ない待機ピアがいるのに先に次巡へ入った）
 * が発生した場合に、どの制約が緩和されたか分かる警告を生成する。
 */
function detectRotationSkipViolations(
  assignedMembers: Member[],
  allDayAssignedIds: Set<MemberId>,
  dateStr: string,
  allPriorAssignments: Assignment[],
  scheduleIdToDate: Map<ScheduleId, string>,
  balance: PoolBalanceContext,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];
  for (const m of assignedMembers) {
    if (balance.sameMonthAssigned.has(m.id)) continue;
    const key = peerGroupKey(m);
    const mRecent = balance.recentCounts.get(m.id) ?? 0;
    if (mRecent === 0) continue;

    const freshPeers = balance.freshPeersByGroup.get(key) ?? [];
    const skipped = freshPeers.filter(
      (peer) =>
        peer.id !== m.id &&
        !allDayAssignedIds.has(peer.id) &&
        (balance.recentCounts.get(peer.id) ?? 0) < mRecent &&
        !checkMinInterval(peer.id, dateStr, allPriorAssignments, scheduleIdToDate),
    );
    if (skipped.length > 0) {
      const skippedNames = skipped.map((p) => p.name).join(', ');
      violations.push({
        type: ViolationType.ROTATION_SKIP,
        severity: Severity.WARNING,
        memberIds: [m.id, ...skipped.map((p) => p.id)],
        message: `${m.name} was assigned ahead of rotation (skipped ${skippedNames} due to constraint conflict)`,
        messageKey: 'violations.rotationSkip',
        messageParams: { name: m.name, skipped: skippedNames },
      });
    }
  }
  return violations;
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

function scheduleConstraintPriority(schedule: Schedule): number {
  if (schedule.isSplitClass) {
    if (schedule.isEvent && schedule.isEbt) return 0;
    if (schedule.isEvent) return 1;
    if (schedule.isEbt) return 2;
    return 3;
  }
  if (schedule.isEvent && schedule.isEbt) return 4;
  if (schedule.isEvent || schedule.isEbt) return 5;
  return 6;
}

/**
 * 月単位では時系列順を維持しつつ、同一月内では制約の厳しい日（イベント・EBT・分級）から
 * 先に割り当てる。同優先度内はシャッフルして実行ごとのバリエーションを保つ。
 */
function orderSchedulesForGeneration(schedules: Schedule[]): Schedule[] {
  const active = schedules.filter((s) => !s.isExcluded);
  const byMonth = new Map<string, Schedule[]>();
  for (const s of active) {
    const ym = s.date.slice(0, 7);
    const list = byMonth.get(ym) ?? [];
    list.push(s);
    byMonth.set(ym, list);
  }

  const ordered: Schedule[] = [];
  for (const ym of [...byMonth.keys()].sort()) {
    const monthList = byMonth.get(ym)!;
    const byPriority = new Map<number, Schedule[]>();
    for (const s of monthList) {
      const p = scheduleConstraintPriority(s);
      const list = byPriority.get(p) ?? [];
      list.push(s);
      byPriority.set(p, list);
    }
    for (const p of [...byPriority.keys()].sort((a, b) => a - b)) {
      ordered.push(...shuffle(byPriority.get(p)!));
    }
  }
  return ordered;
}

interface ClassContext {
  group1Members: [Member, Member];
  conserveBilingualsForMonth?: boolean;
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
  expectedGrade?: GradeGroup,
): { score: number; violations: ConstraintViolation[] } {
  let score = 0;
  const violations: ConstraintViolation[] = [];

  // ハード制約: 言語バランス。各グループは日本語と英語の両方をカバーする必要がある
  const langViolation = checkLanguageBalanceGroup([member1, member2]);
  if (langViolation) {
    score += STRUCTURAL_HARD_PENALTY;
    violations.push(langViolation);
  }

  // 言語疎通制約: 英語のみと日本語のみの組み合わせには日英両対応が必要
  const commViolation = checkLanguageCommunication([member1, member2]);
  if (commViolation) {
    score += LANGUAGE_COMMUNICATION_PENALTY;
    violations.push(commViolation);
  }

  // ハード制約: クラス別言語カバー（分級日のみ）
  if (classContext) {
    const allFour = [...classContext.group1Members, member1, member2];
    const bothCount = allFour.filter((m) => m.language === Language.BOTH).length;
    if (bothCount < 2) {
      score += STRUCTURAL_HARD_PENALTY;
      violations.push({
        type: ViolationType.CLASS_LANGUAGE_COVERAGE,
        severity: Severity.WARNING,
        memberIds: allFour.map((m) => m.id),
        message: `Not enough bilingual leaders for split-class day (required: 2, actual: ${bothCount})`,
        messageKey: 'violations.classLanguageCoverage',
        messageParams: { count: String(bothCount) },
      });
    } else if (bothCount > 2 && classContext.conserveBilingualsForMonth) {
      // 同月内に未割当の分級日がまだある場合のみ、余分なBOTH消費を控える
      score += (bothCount - 2) * EXCESS_SPLIT_BOTH_PENALTY;
    }
  }

  // BOTH温存 / 分級日の最適化
  if (!isSplitClassDay) {
    for (const m of [member1, member2]) {
      if (m.language === Language.BOTH) {
        score += BOTH_CONSERVATION_PENALTY;
      }
    }
  } else if (!classContext) {
    const bothInPair = [member1, member2].filter((m) => m.language === Language.BOTH).length;
    if (bothInPair === 0) score += 5;
    if (bothInPair === 2) score += 3;
  }

  // ハード制約: 同性制約（多数派ルール）
  const genderViolation = checkSameGenderGroup([member1, member2]);
  if (genderViolation) {
    score += STRUCTURAL_HARD_PENALTY;
    violations.push(genderViolation);
  }

  // ハード制約: ヘルパーのみの組は不可（各グループに保護者が最低1名必要）
  const helperOnlyViolation = checkHelperOnlyGroup([member1, member2]);
  if (helperOnlyViolation) {
    score += STRUCTURAL_HARD_PENALTY;
    violations.push(helperOnlyViolation);
  }

  // ハード制約（月内重複禁止）＋ 公平ローテーション ＋ 間隔優先
  for (const m of [member1, member2]) {
    const rot = scoreMemberRotationAndFairness(m, dateStr, context.assignmentCounts, balance);
    score += rot.score;
    if (rot.violation) violations.push(rot.violation);

    if (expectedGrade && m.gradeGroup !== GradeGroup.ANY && m.gradeGroup !== expectedGrade) {
      score += CROSSOVER_PENALTY;
    }
  }

  // 配偶者回避（同グループ）。PARENT_COUPLE のみ対象
  const spouseViolation = checkSpouseSameGroupMulti([member1, member2]);
  if (spouseViolation) {
    score += SPOUSE_SAME_GROUP_PENALTY;
    violations.push(spouseViolation);
  }

  // 同じ日の別グループに配偶者がいる場合。PARENT_COUPLE のみ対象
  for (const dayAssignment of dayAssignments) {
    for (const m of [member1, member2]) {
      if (m.memberType !== MemberType.PARENT_COUPLE) continue;
      if (m.spouseId && dayAssignment.containsMember(m.spouseId)) {
        score += SPOUSE_SAME_DAY_PENALTY;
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
      score += MIN_INTERVAL_PENALTY;
      violations.push(intervalViolation);
    }
  }

  // ペアの多様性（過去の同ペア1回につきペナルティ10）
  const pk = pairKey(member1.id, member2.id);
  const pairCount = pastPairCounts.get(pk) ?? 0;
  score += pairCount * REPEAT_PAIR_PENALTY;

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
  const langViolation = checkLanguageBalanceGroup(members);
  if (langViolation) {
    score += STRUCTURAL_HARD_PENALTY;
    violations.push(langViolation);
  }

  // 言語疎通制約: 英語のみと日本語のみの組み合わせには日英両対応が間に入る必要がある
  const commViolation = checkLanguageCommunication(members);
  if (commViolation) {
    score += LANGUAGE_COMMUNICATION_PENALTY;
    violations.push(commViolation);
  }

  // ハード制約: 同性制約（多数派ルール）
  const genderViolation = checkSameGenderGroup(members);
  if (genderViolation) {
    score += STRUCTURAL_HARD_PENALTY;
    violations.push(genderViolation);
  }

  // ハード制約: ヘルパーのみの組は不可（各グループに保護者が最低1名必要）
  const helperOnlyViolation = checkHelperOnlyGroup(members);
  if (helperOnlyViolation) {
    score += STRUCTURAL_HARD_PENALTY;
    violations.push(helperOnlyViolation);
  }

  // ハード制約: 合同日（3名以上）は保護者2名以上必要（保護者0名の HELPER_ONLY_GROUP より優先して回避）
  const minParentsViolation = checkMinParentsCombined(members);
  if (minParentsViolation) {
    score += MIN_PARENTS_COMBINED_PENALTY;
    violations.push(minParentsViolation);
  }

  // BOTH温存: BOTH メンバー1名につき +3
  for (const m of members) {
    if (m.language === Language.BOTH) {
      score += BOTH_CONSERVATION_PENALTY;
    }
  }

  // ハード制約（月内重複禁止）＋ 公平ローテーション ＋ 間隔優先
  for (const m of members) {
    const rot = scoreMemberRotationAndFairness(m, dateStr, context.assignmentCounts, balance);
    score += rot.score;
    if (rot.violation) violations.push(rot.violation);
  }

  // 配偶者回避。グループ内の全ペアを確認する
  const spouseViolation = checkSpouseSameGroupMulti(members);
  if (spouseViolation) {
    score += SPOUSE_SAME_GROUP_PENALTY;
    violations.push(spouseViolation);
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
      score += MIN_INTERVAL_PENALTY;
      violations.push(intervalViolation);
    }
  }

  // ペアの多様性。グループ内の全ペアを確認する
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const pk = pairKey(members[i].id, members[j].id);
      const pairCount = pastPairCounts.get(pk) ?? 0;
      score += pairCount * REPEAT_PAIR_PENALTY;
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
): { result: CombinedGroupResult; balance: PoolBalanceContext } | null {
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

  return bestGroup ? { result: bestGroup, balance } : null;
}

interface PairCandidate {
  member1: Member;
  member2: Member;
  score: number;
  violations: ConstraintViolation[];
}

interface SplitDaySelection {
  group1: [Member, Member];
  group2: [Member, Member] | null;
  violations: ConstraintViolation[];
  balance: PoolBalanceContext;
}

/**
 * 分級日のグループ1（高学年）とグループ2（低学年）を同時評価して最適解を選ぶ。
 * グループ1を先に貪欲決定するとバイリンガル配分や月内重複回避で次善手になりやすいため、
 * 上位候補のグループ1それぞれに対して最良のグループ2を組み合わせて総スコア最小を選ぶ。
 */
function pickBestSplitDayPairs(
  scheduleId: ScheduleId,
  upperMembers: Member[],
  lowerMembers: Member[],
  allDayAvailable: Member[],
  context: GenerationContext,
  monthAssignments: Assignment[],
  pastPairCounts: Map<string, number>,
  dateStr: string,
  conserveBilingualsForMonth: boolean,
): SplitDaySelection | null {
  if (upperMembers.length < 2) return null;

  const allKnownAssignments = [...context.existingAssignments, ...monthAssignments];
  const balance = buildPoolBalanceContext(
    allDayAvailable,
    dateStr,
    allKnownAssignments,
    context.assignmentCounts,
    context.scheduleIdToDate,
  );

  const shuffledUpper = shuffle(upperMembers);
  const g1Candidates: PairCandidate[] = [];
  for (let i = 0; i < shuffledUpper.length; i++) {
    for (let j = i + 1; j < shuffledUpper.length; j++) {
      const m1 = shuffledUpper[i];
      const m2 = shuffledUpper[j];
      const { score, violations } = scorePair(
        m1,
        m2,
        context,
        monthAssignments,
        [],
        pastPairCounts,
        dateStr,
        balance,
        undefined,
        true,
        GradeGroup.UPPER,
      );
      g1Candidates.push({ member1: m1, member2: m2, score, violations });
    }
  }

  if (g1Candidates.length === 0) return null;

  g1Candidates.sort((a, b) => a.score - b.score);

  // 上位30組に加え、G1にBOTHが2名入る候補（G2にBOTHが居ない日に有効）も最大10組含める
  const selectedG1: PairCandidate[] = g1Candidates.slice(0, 30);
  const seenG1Keys = new Set(selectedG1.map((c) => pairKey(c.member1.id, c.member2.id)));
  let extraTwoBoth = 0;
  for (const c of g1Candidates) {
    if (extraTwoBoth >= 10) break;
    if (
      c.member1.language === Language.BOTH &&
      c.member2.language === Language.BOTH &&
      !seenG1Keys.has(pairKey(c.member1.id, c.member2.id))
    ) {
      selectedG1.push(c);
      seenG1Keys.add(pairKey(c.member1.id, c.member2.id));
      extraTwoBoth++;
    }
  }

  const shuffledLower = shuffle(lowerMembers);
  let bestTotalScore = Infinity;
  let bestSelection: SplitDaySelection | null = null;

  for (const g1 of selectedG1) {
    const usedIds = new Set<MemberId>([g1.member1.id, g1.member2.id]);
    const remainingLower = shuffledLower.filter((m) => !usedIds.has(m.id));

    if (remainingLower.length < 2) {
      if (bestSelection === null) {
        bestSelection = {
          group1: [g1.member1, g1.member2],
          group2: null,
          violations: g1.violations,
          balance,
        };
      }
      continue;
    }

    const g1Assignment = Assignment.create(scheduleId, 1, [g1.member1.id, g1.member2.id]);
    const classContext: ClassContext = {
      group1Members: [g1.member1, g1.member2],
      conserveBilingualsForMonth,
    };

    for (let i = 0; i < remainingLower.length; i++) {
      for (let j = i + 1; j < remainingLower.length; j++) {
        const l1 = remainingLower[i];
        const l2 = remainingLower[j];
        const g2Eval = scorePair(
          l1,
          l2,
          context,
          monthAssignments,
          [g1Assignment],
          pastPairCounts,
          dateStr,
          balance,
          classContext,
          true,
          GradeGroup.LOWER,
        );
        const totalScore = g1.score + g2Eval.score;
        if (totalScore < bestTotalScore || (totalScore === bestTotalScore && Math.random() < 0.5)) {
          bestTotalScore = totalScore;
          bestSelection = {
            group1: [g1.member1, g1.member2],
            group2: [l1, l2],
            violations: [...g1.violations, ...g2Eval.violations],
            balance,
          };
        }
      }
    }
  }

  return bestSelection;
}

function scoreViolationBatch(violations: ConstraintViolation[]): number {
  let total = 0;
  for (const v of violations) {
    switch (v.type) {
      case ViolationType.LANGUAGE_COVERAGE:
      case ViolationType.CLASS_LANGUAGE_COVERAGE:
      case ViolationType.SAME_GENDER:
      case ViolationType.HELPER_ONLY_GROUP:
        total += 10000;
        break;
      case ViolationType.MIN_PARENTS_COMBINED:
        total += 5000;
        break;
      case ViolationType.MONTHLY_DUPLICATE:
        total += 1000;
        break;
      case ViolationType.LANGUAGE_COMMUNICATION:
        total += 500;
        break;
      case ViolationType.MIN_INTERVAL:
        total += 200;
        break;
      case ViolationType.SPOUSE_SAME_GROUP:
        total += 100;
        break;
      case ViolationType.ROTATION_SKIP:
        total += 20;
        break;
      default:
        total += 10;
        break;
    }
  }
  return total;
}

export function generateAssignments(
  schedules: Schedule[],
  allMembers: Member[],
  existingAssignmentsAll: Assignment[],
  assignmentCounts: Map<MemberId, number>,
  allSchedules?: Schedule[],
): GenerationResult {
  let bestResult: GenerationResult | null = null;
  let bestViolationScore = Infinity;

  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
    const result = generateAssignmentsOnce(
      schedules,
      allMembers,
      existingAssignmentsAll,
      assignmentCounts,
      allSchedules,
    );
    const vScore = scoreViolationBatch(result.violations);
    if (vScore === 0) {
      return result;
    }
    if (vScore < bestViolationScore) {
      bestViolationScore = vScore;
      bestResult = result;
    }
  }

  return bestResult ?? { assignments: [], violations: [] };
}

function generateAssignmentsOnce(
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
  // 既存の割り当てから過去ペア回数を作る（2人・3人・4人に対応）
  const pastPairCounts = new Map<string, number>();
  for (const a of existingAssignmentsAll) {
    updatePairCounts([...a.memberIds], pastPairCounts);
  }

  // 生成中に更新できるよう回数をコピーする
  const counts = new Map(assignmentCounts);
  for (const m of activeMembers) {
    if (!counts.has(m.id)) counts.set(m.id, 0);
  }

  const activeDates = orderSchedulesForGeneration(schedules);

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

      const picked = pickBestCombinedGroup(
        available,
        targetCount,
        context,
        monthAssignments,
        pastPairCounts,
        dateStr,
      );

      if (picked) {
        const { result: groupResult, balance } = picked;
        const assignment = Assignment.create(
          schedule.id,
          1,
          groupResult.members.map((m) => m.id),
        );
        monthAssignments.push(assignment);
        allAssignments.push(assignment);
        allViolations.push(...groupResult.violations);

        const dayAssignedIds = new Set(groupResult.members.map((m) => m.id));
        const priorAssignments = [...existingAssignmentsAll, ...monthAssignments.slice(0, -1)];
        allViolations.push(
          ...detectRotationSkipViolations(
            groupResult.members,
            dayAssignedIds,
            dateStr,
            priorAssignments,
            scheduleIdToDate,
            balance,
          ),
        );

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
      // === 分級日: 2人×2グループ ===
      const upperBase = available.filter(
        (m) => m.gradeGroup === GradeGroup.UPPER || m.gradeGroup === GradeGroup.ANY,
      );
      const lowerBase = available.filter(
        (m) => m.gradeGroup === GradeGroup.LOWER || m.gradeGroup === GradeGroup.ANY,
      );

      // 分級日では、当月未割当のバイリンガル（BOTH）が不足する学年側へもう片方のBOTHがまたげるようにする
      let upperMembers = upperBase;
      let lowerMembers = lowerBase;
      const freshUpperBothCount = upperBase.filter(
        (m) => m.language === Language.BOTH && !assignedInSameMonth.has(m.id),
      ).length;
      const freshLowerBothCount = lowerBase.filter(
        (m) => m.language === Language.BOTH && !assignedInSameMonth.has(m.id),
      ).length;
      if (freshLowerBothCount < 1 && freshUpperBothCount >= 2) {
        lowerMembers = [...lowerBase, ...upperBase.filter((m) => m.language === Language.BOTH)];
      }
      if (freshUpperBothCount < 1 && freshLowerBothCount >= 2) {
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

      const assignedScheduleIdsNow = new Set<ScheduleId>([
        ...existingAssignmentsAll.map((a) => a.scheduleId),
        ...monthAssignments.map((a) => a.scheduleId),
        schedule.id,
      ]);
      const hasRemainingDaysNeedingBilinguals = activeDates.some(
        (s) => !assignedScheduleIdsNow.has(s.id) && toMonthIndex(s.date) === targetMonthIndex,
      );

      const selection = pickBestSplitDayPairs(
        schedule.id,
        upperMembers,
        lowerMembers,
        available,
        context,
        monthAssignments,
        pastPairCounts,
        dateStr,
        hasRemainingDaysNeedingBilinguals,
      );

      if (selection) {
        const assignment1 = Assignment.create(schedule.id, 1, [
          selection.group1[0].id,
          selection.group1[1].id,
        ]);
        monthAssignments.push(assignment1);
        allAssignments.push(assignment1);
        allViolations.push(...selection.violations);

        counts.set(selection.group1[0].id, (counts.get(selection.group1[0].id) ?? 0) + 1);
        counts.set(selection.group1[1].id, (counts.get(selection.group1[1].id) ?? 0) + 1);
        updatePairCounts([selection.group1[0].id, selection.group1[1].id], pastPairCounts);

        const dayMembers: Member[] = [...selection.group1];
        if (selection.group2) {
          const assignment2 = Assignment.create(schedule.id, 2, [
            selection.group2[0].id,
            selection.group2[1].id,
          ]);
          monthAssignments.push(assignment2);
          allAssignments.push(assignment2);

          counts.set(selection.group2[0].id, (counts.get(selection.group2[0].id) ?? 0) + 1);
          counts.set(selection.group2[1].id, (counts.get(selection.group2[1].id) ?? 0) + 1);
          updatePairCounts([selection.group2[0].id, selection.group2[1].id], pastPairCounts);
          dayMembers.push(...selection.group2);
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

        const dayAssignedIds = new Set(dayMembers.map((m) => m.id));
        const priorAssignments = [
          ...existingAssignmentsAll,
          ...monthAssignments.slice(0, selection.group2 ? -2 : -1),
        ];
        allViolations.push(
          ...detectRotationSkipViolations(
            dayMembers,
            dayAssignedIds,
            dateStr,
            priorAssignments,
            scheduleIdToDate,
            selection.balance,
          ),
        );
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
