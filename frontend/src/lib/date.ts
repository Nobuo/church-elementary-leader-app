import type { AppLang } from '@/types/api';

export const FISCAL_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3] as const;

export function getCurrentFiscalYear(now = new Date()): number {
  return now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
}

export function getCalendarYear(fiscalYear: number, month: number): number {
  return month <= 3 ? fiscalYear + 1 : fiscalYear;
}

export function getFiscalYearRange(now = new Date()): number[] {
  const current = getCurrentFiscalYear(now);
  return [current - 1, current, current + 1];
}

export function formatSundayLabel(dateStr: string, lang: AppLang): string {
  // Parse YYYY-MM-DD safely in local calendar terms
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dayNames =
    lang === 'ja'
      ? ['日', '月', '火', '水', '木', '金', '土']
      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `${m}/${d} (${dayNames[dt.getDay()]})`;
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface FiscalYearMonth {
  fiscalYear: number;
  month: number;
}

export function getAdjacentMonth(
  year: number,
  month: number,
  delta: -1 | 1,
): { year: number; month: number } {
  if (delta === -1) {
    return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  }
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/**
 * 年度（4月〜翌3月）の文脈を保ったまま前月・翌月へ移動する。
 * - 12月 → 翌月: 同じ年度の 1月（カレンダー年は +1）
 * - 3月 → 翌月: 翌年度の 4月
 * - 4月 → 前月: 前年度の 3月
 * - 1月 → 前月: 同じ年度の 12月
 */
export function stepFiscalYearMonth(
  fiscalYear: number,
  month: number,
  delta: -1 | 1,
): FiscalYearMonth {
  if (delta === 1) {
    if (month === 3) return { fiscalYear: fiscalYear + 1, month: 4 };
    if (month === 12) return { fiscalYear, month: 1 };
    return { fiscalYear, month: month + 1 };
  }
  if (month === 4) return { fiscalYear: fiscalYear - 1, month: 3 };
  if (month === 1) return { fiscalYear, month: 12 };
  return { fiscalYear, month: month - 1 };
}

export function canStepFiscalYearMonth(
  fiscalYear: number,
  month: number,
  delta: -1 | 1,
  minFiscalYear: number,
  maxFiscalYear: number,
): boolean {
  const next = stepFiscalYearMonth(fiscalYear, month, delta);
  return next.fiscalYear >= minFiscalYear && next.fiscalYear <= maxFiscalYear;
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

export function formatFiscalCalendarLabel(
  fiscalYear: number,
  month: number,
  lang: AppLang,
): string {
  const calYear = getCalendarYear(fiscalYear, month);
  if (lang === 'ja') {
    return `${fiscalYear}年度・${calYear}年${month}月`;
  }
  const monthLabel = EN_MONTH_SHORT[month - 1] ?? String(month);
  return `FY${fiscalYear} · ${monthLabel} ${calYear}`;
}

export function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}
