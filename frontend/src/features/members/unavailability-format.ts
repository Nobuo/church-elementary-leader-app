import type { AppLang, MemberUnavailabilityDto } from '@/types/api';

const YEAR_MONTH_PATTERN = /^\d{4}-\d{2}$/;

/**
 * YYYY-MM 形式の月指定を、その月の初日〜末日（YYYY-MM-DD）に変換する。
 */
export function monthToDateRange(yearMonth: string): { startDate: string; endDate: string } | null {
  if (!YEAR_MONTH_PATTERN.test(yearMonth)) return null;
  const [year, month] = yearMonth.split('-').map(Number);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${dd}`,
  };
}

/**
 * 期間がちょうど 1 ヶ月（1日〜末日）と一致する場合に { year, month } を返す。
 */
export function detectFullCalendarMonth(
  startDate: string,
  endDate: string,
): { year: number; month: number } | null {
  if (startDate.length !== 10 || endDate.length !== 10) return null;
  const ym = startDate.slice(0, 7);
  if (endDate.slice(0, 7) !== ym) return null;
  const range = monthToDateRange(ym);
  if (!range) return null;
  if (startDate === range.startDate && endDate === range.endDate) {
    return { year: Number(ym.slice(0, 4)), month: Number(ym.slice(5, 7)) };
  }
  return null;
}

const EN_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatUnavailablePeriodLabel(
  period: Pick<MemberUnavailabilityDto, 'startDate' | 'endDate' | 'reason'>,
  lang: AppLang,
): string {
  const fullMonth = detectFullCalendarMonth(period.startDate, period.endDate);
  let dateLabel: string;
  if (fullMonth) {
    dateLabel =
      lang === 'ja'
        ? `${fullMonth.year}年${fullMonth.month}月`
        : `${EN_MONTH_SHORT[fullMonth.month - 1]} ${fullMonth.year}`;
  } else if (period.startDate === period.endDate) {
    dateLabel = period.startDate;
  } else {
    dateLabel = `${period.startDate} ~ ${period.endDate}`;
  }
  return period.reason ? `${dateLabel} (${period.reason})` : dateLabel;
}

const EN_ORDINALS: Record<number, string> = {
  1: '1st',
  2: '2nd',
  3: '3rd',
  4: '4th',
  5: '5th',
};

export function formatUnavailableWeeksLabel(weeks: readonly number[], lang: AppLang): string {
  const sorted = [...new Set(weeks)]
    .filter((w) => Number.isInteger(w) && w >= 1 && w <= 5)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return '';
  if (lang === 'ja') {
    return `毎月 ${sorted.map((w) => `第${w}`).join('・')}日曜不可`;
  }
  return `Off: ${sorted.map((w) => EN_ORDINALS[w] ?? `${w}th`).join(', ')} Sun`;
}
