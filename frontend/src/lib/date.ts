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

export function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}
