import type { AssignmentDto } from '@/types/api';

/**
 * 連続する4週間（日曜4回分）の最大日数差。
 * 例: 4/19 と 5/10 は 21日差で、4/19・4/26・5/3・5/10 の連続4週間に収まる。
 * 4/5 と 5/3 は 28日差で連続5週間となるため対象外。
 */
export const FOUR_WEEK_SPAN_DAYS = 21;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface MemberDateFourWeekRepeat {
  /** この日を含む任意の連続4週間（21日以内）における最大担当回数 */
  countIn4Weeks: number;
  /** この日の前後21日以内にある他の担当日（YYYY-MM-DD、昇順） */
  nearbyDates: string[];
}

export interface FourWeekRepeatMemberSummary {
  memberId: string;
  memberName: string;
  /** 表示月の担当を含む連続4週間での最大担当回数 */
  maxCountIn4Weeks: number;
  /** 表示月の担当と連続4週間内に重なる全担当日（YYYY-MM-DD、昇順） */
  dates: string[];
}

export interface FourWeekRepeatAnalysis {
  /** `${memberId}::${date}` をキーとした、表示月内の4週2回以上の該当情報 */
  byMemberDate: Map<string, MemberDateFourWeekRepeat>;
  /** 表示月内に4週2回以上の担当があるメンバーの一覧 */
  summary: FourWeekRepeatMemberSummary[];
}

export function makeMemberDateKey(memberId: string, date: string): string {
  return `${memberId}::${date}`;
}

function parseIsoDayNumber(dateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(utcMs / MS_PER_DAY);
}

/**
 * 表示月の割り当てと前後月の割り当てを合わせて、
 * 月またぎも含む連続4週間（21日以内）に2回以上担当しているメンバー・日付を検出する。
 */
export function analyzeFourWeekRepeats(
  currentMonthAssignments: AssignmentDto[],
  adjacentAssignments: AssignmentDto[] = [],
): FourWeekRepeatAnalysis {
  const allDatesByMember = new Map<string, Set<string>>();
  const currentDatesByMember = new Map<string, Set<string>>();
  const memberNameMap = new Map<string, string>();

  const recordAll = (assignments: AssignmentDto[]) => {
    for (const a of assignments) {
      if (!a.date) continue;
      for (const m of a.members) {
        let dates = allDatesByMember.get(m.id);
        if (!dates) {
          dates = new Set<string>();
          allDatesByMember.set(m.id, dates);
        }
        dates.add(a.date);
        if (!memberNameMap.has(m.id)) {
          memberNameMap.set(m.id, m.name);
        }
      }
    }
  };

  for (const a of currentMonthAssignments) {
    if (!a.date) continue;
    for (const m of a.members) {
      let dates = currentDatesByMember.get(m.id);
      if (!dates) {
        dates = new Set<string>();
        currentDatesByMember.set(m.id, dates);
      }
      dates.add(a.date);
      memberNameMap.set(m.id, m.name);
    }
  }

  recordAll(currentMonthAssignments);
  recordAll(adjacentAssignments);

  const byMemberDate = new Map<string, MemberDateFourWeekRepeat>();
  const summary: FourWeekRepeatMemberSummary[] = [];

  for (const [memberId, currentDates] of currentDatesByMember.entries()) {
    const rawAllDates = allDatesByMember.get(memberId);
    if (!rawAllDates || rawAllDates.size < 2) continue;

    const allDates = Array.from(rawAllDates)
      .map((date) => ({ date, day: parseIsoDayNumber(date) }))
      .filter((entry): entry is { date: string; day: number } => entry.day !== null)
      .sort((a, b) => a.day - b.day);

    if (allDates.length < 2) continue;

    let memberMaxCount = 0;
    const involvedDates = new Set<string>();

    for (const date of currentDates) {
      const idx = allDates.findIndex((entry) => entry.date === date);
      if (idx === -1) continue;

      let countIn4Weeks = 1;
      for (let start = 0; start <= idx; start++) {
        if (allDates[idx].day - allDates[start].day > FOUR_WEEK_SPAN_DAYS) continue;
        let end = idx;
        while (
          end + 1 < allDates.length &&
          allDates[end + 1].day - allDates[start].day <= FOUR_WEEK_SPAN_DAYS
        ) {
          end++;
        }
        const windowCount = end - start + 1;
        if (windowCount > countIn4Weeks) {
          countIn4Weeks = windowCount;
        }
      }

      if (countIn4Weeks >= 2) {
        const currentDay = allDates[idx].day;
        const nearbyDates = allDates
          .filter(
            (entry) =>
              entry.date !== date && Math.abs(entry.day - currentDay) <= FOUR_WEEK_SPAN_DAYS,
          )
          .map((entry) => entry.date);

        byMemberDate.set(makeMemberDateKey(memberId, date), {
          countIn4Weeks,
          nearbyDates,
        });

        if (countIn4Weeks > memberMaxCount) {
          memberMaxCount = countIn4Weeks;
        }
        involvedDates.add(date);
        for (const d of nearbyDates) {
          involvedDates.add(d);
        }
      }
    }

    if (memberMaxCount >= 2) {
      summary.push({
        memberId,
        memberName: memberNameMap.get(memberId) ?? '',
        maxCountIn4Weeks: memberMaxCount,
        dates: Array.from(involvedDates).sort(),
      });
    }
  }

  summary.sort((a, b) => {
    if (b.maxCountIn4Weeks !== a.maxCountIn4Weeks) {
      return b.maxCountIn4Weeks - a.maxCountIn4Weeks;
    }
    const firstDateDiff = (a.dates[0] ?? '').localeCompare(b.dates[0] ?? '');
    if (firstDateDiff !== 0) return firstDateDiff;
    return a.memberName.localeCompare(b.memberName);
  });

  return { byMemberDate, summary };
}
