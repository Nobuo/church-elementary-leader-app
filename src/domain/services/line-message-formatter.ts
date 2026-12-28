import { Member } from '@domain/entities/member';
import { Assignment } from '@domain/entities/assignment';
import { Schedule, SplitType } from '@domain/entities/schedule';
import { MemberId, ScheduleId } from '@shared/types';

type SingleLang = 'ja' | 'en';
export type LineMessageLang = SingleLang | 'both';
export type LineExportRange = '1m' | '3m' | '6m' | 'all_future';

export const JUNIOR_LEADER_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1nV9ezC2fJtKMiLJG9gDWgyiRJpZkzfBT8TzTFUc7tQY/edit?gid=0#gid=0';

const dayNames: Record<SingleLang, string[]> = {
  ja: ['日', '月', '火', '水', '木', '金', '土'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

const englishMonthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const splitTagLabels: Record<SingleLang, Record<SplitType, string>> = {
  ja: {
    standard: '📚 1~3年と4~6年に分けてクラス',
    senior_discussion: '📚 1~4年のクラスと、5~6年生が心の話を話すクラス',
  },
  en: {
    standard: '📚 Split: Grades 1-3 & Grades 4-6',
    senior_discussion: '📚 Split: Grades 1-4 & Grades 5-6 (discussion)',
  },
};

const ebtTagLabel: Record<SingleLang, string> = {
  ja: ' EBT',
  en: ' EBT',
};

const splitGroupLabels: Record<SingleLang, Record<SplitType, { upper: string; lower: string }>> = {
  ja: {
    standard: { upper: '4~6年', lower: '1~3年' },
    senior_discussion: { upper: '5~6年生', lower: '1~4年' },
  },
  en: {
    standard: { upper: 'Grades 4-6', lower: 'Grades 1-3' },
    senior_discussion: { upper: 'Grades 5-6', lower: 'Grades 1-4' },
  },
};

const footerText: Record<SingleLang, string> = {
  ja: '※ヘルパーの方で難しい日がありましたら教えてください。調整します。親の方はすみません、代わりの方をご自分で見つけていただき、変更したら教えてください。',
  en: '* If any helper has a scheduling conflict, please let us know and we will adjust. For parents, please find a replacement on your own and let us know of any changes.',
};

const juniorLeaderGuide: Record<SingleLang, string> = {
  ja: '以下日直の表です誰でも編集できますので担当した方の日付に入力お願いします',
  en: "Here is the Junior Leader schedule. It's editable for everyone, so please fill in the student's name on the assigned date.",
};

interface YearMonth {
  year: number;
  month: number;
}

interface MonthBucket {
  year: number;
  month: number;
  schedules: Schedule[];
}

function parseLocalDate(dateStr: string): Date {
  const parts = dateStr.split('-').map(Number);
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date(dateStr);
}

function groupSchedulesByMonth(sortedSchedules: Schedule[]): MonthBucket[] {
  const buckets: MonthBucket[] = [];
  for (const schedule of sortedSchedules) {
    const d = parseLocalDate(schedule.date);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const last = buckets[buckets.length - 1];
    if (last && last.year === y && last.month === m) {
      last.schedules.push(schedule);
    } else {
      buckets.push({ year: y, month: m, schedules: [schedule] });
    }
  }
  return buckets;
}

function formatSectionTitle(first: YearMonth, last: YearMonth, lang: SingleLang): string {
  const isSingleMonth = first.year === last.year && first.month === last.month;
  if (lang === 'ja') {
    if (isSingleMonth) {
      return `📅 ${first.year}年${first.month}月 リーダー担当表`;
    }
    if (first.year === last.year) {
      return `📅 ${first.year}年${first.month}月〜${last.month}月 リーダー担当表`;
    }
    return `📅 ${first.year}年${first.month}月〜${last.year}年${last.month}月 リーダー担当表`;
  }

  if (isSingleMonth) {
    return `📅 ${first.year}/${first.month} Leader Schedule`;
  }
  if (first.year === last.year) {
    return `📅 ${first.year}/${first.month}-${last.month} Leader Schedule`;
  }
  return `📅 ${first.year}/${first.month}-${last.year}/${last.month} Leader Schedule`;
}

function formatMonthSubHeader(year: number, month: number, lang: SingleLang): string {
  if (lang === 'ja') {
    return `■ ${year}年${month}月`;
  }
  const monthName = englishMonthNames[month - 1] ?? String(month);
  return `■ ${monthName} ${year}`;
}

function formatJuniorLeaderFooter(lang: LineMessageLang): string {
  if (lang === 'both') {
    return `${juniorLeaderGuide.en}\n${juniorLeaderGuide.ja}\n${JUNIOR_LEADER_SHEET_URL}`;
  }
  return `${juniorLeaderGuide[lang]}\n${JUNIOR_LEADER_SHEET_URL}`;
}

function formatSingleLangBody(
  assignments: Assignment[],
  schedules: Schedule[],
  members: Map<MemberId, Member>,
  fallbackYear: number,
  fallbackMonth: number,
  lang: SingleLang,
): string {
  // スケジュールごとに割り当てをまとめる
  const bySchedule = new Map<ScheduleId, Assignment[]>();
  for (const a of assignments) {
    const existing = bySchedule.get(a.scheduleId) ?? [];
    existing.push(a);
    bySchedule.set(a.scheduleId, existing);
  }

  // スケジュールを日付順に並べる（除外日はスキップ）
  const sortedSchedules = schedules
    .filter((s) => !s.isExcluded && bySchedule.has(s.id))
    .sort((a, b) => a.date.localeCompare(b.date));

  const buckets = groupSchedulesByMonth(sortedSchedules);
  const firstYm: YearMonth =
    buckets.length > 0
      ? { year: buckets[0].year, month: buckets[0].month }
      : { year: fallbackYear, month: fallbackMonth };
  const lastYm: YearMonth =
    buckets.length > 0
      ? { year: buckets[buckets.length - 1].year, month: buckets[buckets.length - 1].month }
      : { year: fallbackYear, month: fallbackMonth };

  const showMonthSubHeaders = buckets.length > 1;
  const lines: string[] = [formatSectionTitle(firstYm, lastYm, lang), ''];

  for (const bucket of buckets) {
    if (showMonthSubHeaders) {
      lines.push(formatMonthSubHeader(bucket.year, bucket.month, lang));
    }

    for (const schedule of bucket.schedules) {
      const d = parseLocalDate(schedule.date);
      const scheduleMonth = d.getMonth() + 1;
      const dayOfMonth = d.getDate();
      const dayName = dayNames[lang][d.getDay()];

      // イベントタグ
      let eventTag = '';
      if (schedule.isEvent) {
        const primaryName = (lang === 'ja' ? schedule.eventNameJa : schedule.eventNameEn)?.trim();
        const fallbackName = (lang === 'ja' ? schedule.eventNameEn : schedule.eventNameJa)?.trim();
        const defaultLabel = lang === 'ja' ? 'イベント日' : 'Event Day';
        eventTag = ` 🎉 ${primaryName || fallbackName || defaultLabel}`;
      }

      const ebtTag = schedule.isEbt ? ebtTagLabel[lang] : '';

      // 分級日タグ
      const splitType = schedule.effectiveSplitType;
      const splitTag = schedule.isSplitClass ? ` ${splitTagLabels[lang][splitType]}` : '';

      const dateLabel =
        lang === 'ja'
          ? `${scheduleMonth}/${dayOfMonth}（${dayName}）${eventTag}${ebtTag}${splitTag}`
          : `${scheduleMonth}/${dayOfMonth} (${dayName})${eventTag}${ebtTag}${splitTag}`;

      lines.push(dateLabel);

      const dayAssignments = bySchedule.get(schedule.id) ?? [];

      if (schedule.isSplitClass) {
        // 分級日: 学年別ラベルを表示し、下学年（グループ2）を先に出す
        const labels = splitGroupLabels[lang][splitType];
        const maxPerGroup = 2;
        const sorted = [...dayAssignments].sort((a, b) => b.groupNumber - a.groupNumber);
        for (const assignment of sorted) {
          const sep = lang === 'ja' ? '・' : ' & ';
          const nameList = assignment.memberIds.map((mid) => members.get(mid)?.name ?? '?');
          const vacant = maxPerGroup - assignment.memberIds.length;
          const tbdLabel = lang === 'ja' ? '(未定)' : '(TBD)';
          for (let i = 0; i < vacant; i++) nameList.push(tbdLabel);
          const label = assignment.groupNumber === 1 ? labels.upper : labels.lower;
          lines.push(`  ${label}: ${nameList.join(sep)}`);
        }
      } else {
        // 合同日: グループラベルなしでメンバー名だけを表示する
        const maxPerGroup = schedule.leaderCount;
        for (const assignment of dayAssignments) {
          const sep = lang === 'ja' ? '・' : ' & ';
          const nameList = assignment.memberIds.map((mid) => members.get(mid)?.name ?? '?');
          const vacant = maxPerGroup - assignment.memberIds.length;
          const tbdLabel = lang === 'ja' ? '(未定)' : '(TBD)';
          for (let i = 0; i < vacant; i++) nameList.push(tbdLabel);
          lines.push(`  ${nameList.join(sep)}`);
        }
      }

      // 日付メモ（イベント名とは別に管理・表示）
      const primaryNote = (lang === 'ja' ? schedule.noteJa : schedule.noteEn)?.trim();
      const fallbackNote = (lang === 'ja' ? schedule.noteEn : schedule.noteJa)?.trim();
      const noteText = primaryNote || fallbackNote;
      if (noteText) {
        const noteLines = noteText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 0);
        if (noteLines.length > 0) {
          const prefix = lang === 'ja' ? '  📝 ' : '  📝 Note: ';
          lines.push(`${prefix}${noteLines[0]}`);
          for (const extra of noteLines.slice(1)) {
            lines.push(`    ${extra}`);
          }
        }
      }

      lines.push('');
    }
  }

  lines.push(footerText[lang]);
  return lines.join('\n').trim();
}

export function formatLineMessage(
  assignments: Assignment[],
  schedules: Schedule[],
  members: Map<MemberId, Member>,
  year: number,
  month: number,
  lang: LineMessageLang = 'ja',
): string {
  const sheetFooter = formatJuniorLeaderFooter(lang);
  if (lang === 'both') {
    const enBody = formatSingleLangBody(assignments, schedules, members, year, month, 'en');
    const jaBody = formatSingleLangBody(assignments, schedules, members, year, month, 'ja');
    return `${enBody}\n\n${jaBody}\n\n${sheetFooter}`;
  }
  const body = formatSingleLangBody(assignments, schedules, members, year, month, lang);
  return `${body}\n\n${sheetFooter}`;
}
