import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatSundayLabel } from '@/lib/date';
import { formatAssignmentGroupLabel } from '@/features/assignments/split-class-labels';
import type {
  AppLang,
  HistoryAssignmentDiff,
  HistoryDiff,
  HistoryFieldChange,
  HistoryMemberDiff,
  HistoryScheduleDiff,
  HistoryUnavailabilityDiff,
} from '@/types/api';

const INITIAL_VISIBLE_ITEMS = 10;

const FIELD_LABELS: Record<AppLang, Record<string, string>> = {
  ja: {
    isExcluded: '除外日',
    isEvent: 'イベント日',
    isEbt: 'EBT日',
    isSplitClass: '分級',
    splitType: '分級タイプ',
    leaderCount: 'リーダー人数',
    eventNameJa: 'イベント名（日本語）',
    eventNameEn: 'イベント名（英語）',
    noteJa: 'メモ（日本語）',
    noteEn: 'メモ（英語）',
    name: '名前',
    gender: '性別',
    language: '言語',
    gradeGroup: '担当学年',
    memberType: '区分',
    sameGenderOnly: '同性ペアのみ',
    spouse: '配偶者',
    isActive: '状態',
    excludeFromAutoAssign: '自動割当',
    availableDates: '参加可能日',
    unavailableWeeks: '毎月不可週（第N日曜）',
    notes: 'メモ',
  },
  en: {
    isExcluded: 'Excluded',
    isEvent: 'Event day',
    isEbt: 'EBT day',
    isSplitClass: 'Split class',
    splitType: 'Split type',
    leaderCount: 'Leader count',
    eventNameJa: 'Event name (JA)',
    eventNameEn: 'Event name (EN)',
    noteJa: 'Memo (JA)',
    noteEn: 'Memo (EN)',
    name: 'Name',
    gender: 'Gender',
    language: 'Language',
    gradeGroup: 'Grade group',
    memberType: 'Type',
    sameGenderOnly: 'Same-gender only',
    spouse: 'Spouse',
    isActive: 'Status',
    excludeFromAutoAssign: 'Auto-assign',
    availableDates: 'Available dates',
    unavailableWeeks: 'Unavailable weeks (Nth Sun)',
    notes: 'Notes',
  },
};

function formatFieldValue(
  field: string,
  val: string | number | boolean | null,
  lang: AppLang,
  emptyLabel: string,
): string {
  if (val === null || val === '') return emptyLabel;

  if (typeof val === 'boolean') {
    if (field === 'isActive') {
      return lang === 'ja' ? (val ? '有効' : '無効') : val ? 'Active' : 'Inactive';
    }
    if (field === 'excludeFromAutoAssign') {
      return lang === 'ja' ? (val ? '手動のみ' : '対象') : val ? 'Manual only' : 'Included';
    }
    if (field === 'isSplitClass') {
      return lang === 'ja' ? (val ? '分級あり' : '合同') : val ? 'Split' : 'Combined';
    }
    return val ? 'ON' : 'OFF';
  }

  if (field === 'leaderCount') {
    return lang === 'ja' ? `${val}名` : `${val}`;
  }
  if (field === 'splitType') {
    if (val === 'standard') return lang === 'ja' ? '1~3年 / 4~6年' : 'Grades 1-3 / 4-6';
    if (val === 'senior_discussion') return lang === 'ja' ? '1~4年 / 5~6年' : 'Grades 1-4 / 5-6';
  }
  if (field === 'language') {
    const map: Record<string, Record<AppLang, string>> = {
      JAPANESE: { ja: '日本語', en: 'Japanese' },
      ENGLISH: { ja: '英語', en: 'English' },
      BOTH: { ja: '日英両方', en: 'Both' },
    };
    return map[String(val)]?.[lang] ?? String(val);
  }
  if (field === 'gradeGroup') {
    const map: Record<string, Record<AppLang, string>> = {
      UPPER: { ja: '高学年', en: 'Upper' },
      LOWER: { ja: '低学年', en: 'Lower' },
      ANY: { ja: '両方', en: 'Any' },
    };
    return map[String(val)]?.[lang] ?? String(val);
  }
  if (field === 'memberType') {
    const map: Record<string, Record<AppLang, string>> = {
      PARENT_COUPLE: { ja: '親（夫婦）', en: 'Parent (Couple)' },
      PARENT_SINGLE: { ja: '親（単身）', en: 'Parent (Single)' },
      HELPER: { ja: 'ヘルパー', en: 'Helper' },
    };
    return map[String(val)]?.[lang] ?? String(val);
  }
  if (field === 'gender') {
    if (val === 'MALE') return lang === 'ja' ? '男性' : 'Male';
    if (val === 'FEMALE') return lang === 'ja' ? '女性' : 'Female';
  }
  if (field === 'unavailableWeeks') {
    const parts = String(val)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return lang === 'ja'
      ? parts.map((w) => `第${w}日曜`).join('・')
      : parts.map((w) => `Week ${w}`).join(', ');
  }

  return String(val);
}

function FieldChangeList({ changes }: { changes: HistoryFieldChange[] }) {
  const { lang, t } = useI18n();
  const emptyLabel = t('historyDiffEmptyValue');

  return (
    <ul className="mt-1 space-y-1 pl-2">
      {changes.map((c) => {
        const label = FIELD_LABELS[lang][c.field] ?? c.field;
        const beforeStr = formatFieldValue(c.field, c.before, lang, emptyLabel);
        const afterStr = formatFieldValue(c.field, c.after, lang, emptyLabel);
        return (
          <li key={c.field} className="flex flex-wrap items-center gap-1.5 text-slate-700">
            <span className="font-medium text-slate-600">{label}:</span>
            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through decoration-rose-400">
              {beforeStr}
            </span>
            <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-800">
              {afterStr}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AssignmentDiffRow({ item }: { item: HistoryAssignmentDiff }) {
  const { lang, t } = useI18n();
  const sep = lang === 'ja' ? '・' : ' & ';
  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(item.date)
    ? formatSundayLabel(item.date, lang)
    : item.date;
  const groupLabel = item.isSplitClass
    ? formatAssignmentGroupLabel(
        {
          groupNumber: item.groupNumber,
          gradeGroup: item.groupNumber === 1 ? 'UPPER' : 'LOWER',
          isSplitClass: true,
          splitType: item.splitType,
        },
        t,
      )
    : t('historyDiffCombined');

  return (
    <li className="rounded-md border border-slate-200/80 bg-white px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
        <span>{dateLabel}</span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
          {groupLabel}
        </span>
        {item.type === 'added' && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            {t('historyDiffAdded')}
          </span>
        )}
        {item.type === 'removed' && (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
            {t('historyDiffRemoved')}
          </span>
        )}
      </div>

      {item.type === 'changed' ? (
        <div className="mt-1.5 space-y-1">
          {(item.removedMembers.length > 0 || item.addedMembers.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {item.removedMembers.length > 0 && (
                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through decoration-rose-400">
                  {item.removedMembers.join(sep)}
                </span>
              )}
              <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              {item.addedMembers.length > 0 && (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-800">
                  {item.addedMembers.join(sep)}
                </span>
              )}
            </div>
          )}
          <div className="text-[11px] text-slate-500">
            <span>
              {t('historyDiffBefore')}: {item.beforeMembers.join(sep)}
            </span>
            <span className="mx-1.5">→</span>
            <span>
              {t('historyDiffAfter')}: {item.afterMembers.join(sep)}
            </span>
          </div>
        </div>
      ) : item.type === 'added' ? (
        <div className="mt-1 text-emerald-800">{item.afterMembers.join(sep)}</div>
      ) : (
        <div className="mt-1 text-rose-700 line-through decoration-rose-400">
          {item.beforeMembers.join(sep)}
        </div>
      )}
    </li>
  );
}

function ScheduleDiffRow({ item }: { item: HistoryScheduleDiff }) {
  const { lang, t } = useI18n();
  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(item.date)
    ? formatSundayLabel(item.date, lang)
    : item.date;

  return (
    <li className="rounded-md border border-slate-200/80 bg-white px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
        <span>{dateLabel}</span>
        {item.type === 'added' && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            {t('historyDiffAdded')}
          </span>
        )}
        {item.type === 'removed' && (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
            {t('historyDiffRemoved')}
          </span>
        )}
      </div>
      {item.changes.length > 0 && <FieldChangeList changes={item.changes} />}
    </li>
  );
}

function MemberDiffRow({ item }: { item: HistoryMemberDiff }) {
  const { t } = useI18n();
  return (
    <li className="rounded-md border border-slate-200/80 bg-white px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
        <span>{item.memberName}</span>
        {item.type === 'added' && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            {t('historyDiffAdded')}
          </span>
        )}
        {item.type === 'removed' && (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
            {t('historyDiffRemoved')}
          </span>
        )}
      </div>
      {item.changes.length > 0 && <FieldChangeList changes={item.changes} />}
    </li>
  );
}

function UnavailabilityDiffRow({ item }: { item: HistoryUnavailabilityDiff }) {
  const { t } = useI18n();
  const formatRange = (p: { startDate: string; endDate: string; reason: string }) => {
    const range = p.startDate === p.endDate ? p.startDate : `${p.startDate} 〜 ${p.endDate}`;
    return p.reason ? `${range} (${p.reason})` : range;
  };

  return (
    <li className="rounded-md border border-slate-200/80 bg-white px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
        <span>{item.memberName}</span>
        {item.type === 'added' && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            {t('historyDiffAdded')}
          </span>
        )}
        {item.type === 'removed' && (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
            {t('historyDiffRemoved')}
          </span>
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-700">
        {item.before && (
          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through decoration-rose-400">
            {formatRange(item.before)}
          </span>
        )}
        {item.before && item.after && (
          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
        )}
        {item.after && (
          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-800">
            {formatRange(item.after)}
          </span>
        )}
      </div>
    </li>
  );
}

function DiffSection<T>({
  title,
  items,
  renderItem,
}: {
  title: string;
  items: T[];
  renderItem: (item: T, index: number) => React.ReactNode;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const visibleItems = expanded ? items : items.slice(0, INITIAL_VISIBLE_ITEMS);
  const hiddenCount = items.length - visibleItems.length;

  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold tracking-wide text-slate-500">
        {title} ({items.length})
      </div>
      <ul className="space-y-1.5">{visibleItems.map((item, idx) => renderItem(item, idx))}</ul>
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="text-xs font-medium text-blue-600 hover:underline"
        >
          {t('historyDiffShowMore', { count: hiddenCount })}
        </button>
      )}
    </div>
  );
}

export function HistoryDiffView({ diff }: { diff: HistoryDiff }) {
  const { t } = useI18n();

  if (diff.totalChanges === 0) {
    return <p className="text-slate-500">{t('historyDetailNoChanges')}</p>;
  }

  return (
    <div className="space-y-3">
      <DiffSection
        title={t('historyDiffAssignments')}
        items={diff.assignments}
        renderItem={(item) => (
          <AssignmentDiffRow key={`${item.date}-${item.groupNumber}`} item={item} />
        )}
      />
      <DiffSection
        title={t('historyDiffSchedules')}
        items={diff.schedules}
        renderItem={(item) => <ScheduleDiffRow key={item.date} item={item} />}
      />
      <DiffSection
        title={t('historyDiffMembers')}
        items={diff.members}
        renderItem={(item) => <MemberDiffRow key={item.memberId} item={item} />}
      />
      <DiffSection
        title={t('historyDiffUnavailabilities')}
        items={diff.unavailabilities}
        renderItem={(item, idx) => (
          <UnavailabilityDiffRow key={`${item.memberId}-${idx}`} item={item} />
        )}
      />
    </div>
  );
}
