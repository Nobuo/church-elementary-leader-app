/**
 * ローカルタイムゾーン基準で YYYY-MM-DD 文字列を返す。
 */
export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * ローカルタイムゾーン基準の今日の日付（YYYY-MM-DD）を返す。
 */
export function getTodayDateString(now: Date = new Date()): string {
  return formatLocalDate(now);
}

/**
 * 指定された年・月の末日（YYYY-MM-DD）を返す。
 */
export function getMonthEndDateString(year: number, month: number): string {
  return formatLocalDate(new Date(year, month, 0));
}
