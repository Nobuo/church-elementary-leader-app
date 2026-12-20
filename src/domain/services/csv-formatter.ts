import { Member } from '@domain/entities/member';
import { Assignment } from '@domain/entities/assignment';
import { Schedule } from '@domain/entities/schedule';
import { MemberId, ScheduleId } from '@shared/types';

type Lang = 'ja' | 'en';

const headers: Record<Lang, string[]> = {
  ja: [
    '日付',
    'イベント日',
    '分級',
    'グループ番号',
    'メンバー1',
    'メンバー1言語',
    'メンバー2',
    'メンバー2言語',
    'メンバー3',
    'メンバー3言語',
    'メンバー4',
    'メンバー4言語',
  ],
  en: [
    'Date',
    'Event Day',
    'Split Class',
    'Group',
    'Member 1',
    'Member 1 Language',
    'Member 2',
    'Member 2 Language',
    'Member 3',
    'Member 3 Language',
    'Member 4',
    'Member 4 Language',
  ],
};

function escapeCsvField(field: string): string {
  if (field.includes(',') || field.includes('"') || field.includes('\n')) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
}

export function formatCsv(
  assignments: Assignment[],
  schedules: Schedule[],
  members: Map<MemberId, Member>,
  lang: Lang = 'ja',
): string {
  const BOM = '\uFEFF';
  const scheduleMap = new Map<ScheduleId, Schedule>();
  for (const s of schedules) {
    scheduleMap.set(s.id, s);
  }

  const sorted = [...assignments].sort((a, b) => {
    const dateA = scheduleMap.get(a.scheduleId)?.date ?? '';
    const dateB = scheduleMap.get(b.scheduleId)?.date ?? '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return a.groupNumber - b.groupNumber;
  });

  const lines: string[] = [headers[lang].join(',')];

  for (const assignment of sorted) {
    const schedule = scheduleMap.get(assignment.scheduleId);
    const date = schedule?.date ?? '';

    let eventValue = 'FALSE';
    if (schedule?.isEvent) {
      const primaryName = lang === 'ja' ? schedule.eventNameJa : schedule.eventNameEn;
      const fallbackName = lang === 'ja' ? schedule.eventNameEn : schedule.eventNameJa;
      eventValue = primaryName ?? fallbackName ?? 'TRUE';
    }

    const fields: string[] = [
      escapeCsvField(date),
      escapeCsvField(eventValue),
      schedule?.isSplitClass ? 'TRUE' : 'FALSE',
      String(assignment.groupNumber),
    ];

    const maxMembers = schedule?.isSplitClass ? 2 : (schedule?.leaderCount ?? 3);
    for (let i = 0; i < 4; i++) {
      const m = i < assignment.memberIds.length ? members.get(assignment.memberIds[i]) : undefined;
      const isVacant = !m && i < maxMembers;
      fields.push(
        escapeCsvField(m?.name ?? (isVacant ? (lang === 'ja' ? '(未定)' : '(TBD)') : '')),
      );
      fields.push(escapeCsvField(m?.language ?? ''));
    }

    lines.push(fields.join(','));
  }

  return BOM + lines.join('\n');
}
