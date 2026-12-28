import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { formatSundayLabel } from '@/lib/date';
import { cn } from '@/lib/utils';
import type { LeaderCount, ScheduleDto, SplitType } from '@/types/api';

interface ScheduleDetailDialogProps {
  schedule: ScheduleDto | null;
  onClose: () => void;
  onToggleExclusion: (id: string) => Promise<void>;
  onToggleEvent: (id: string) => Promise<void>;
  onToggleEbt: (id: string) => Promise<void>;
  onToggleSplitClass: (id: string) => Promise<void>;
  onSaveEventName: (id: string, ja: string, en: string) => Promise<void>;
  onSaveNote: (id: string, ja: string, en: string) => Promise<void>;
  onChangeSplitType: (id: string, splitType: SplitType) => Promise<void>;
  onChangeLeaderCount: (id: string, leaderCount: LeaderCount) => Promise<void>;
}

export function ScheduleDetailDialog({
  schedule,
  onClose,
  onToggleExclusion,
  onToggleEvent,
  onToggleEbt,
  onToggleSplitClass,
  onSaveEventName,
  onSaveNote,
  onChangeSplitType,
  onChangeLeaderCount,
}: ScheduleDetailDialogProps) {
  const { lang, t } = useI18n();
  const [eventNameJa, setEventNameJa] = useState('');
  const [eventNameEn, setEventNameEn] = useState('');
  const [noteJa, setNoteJa] = useState('');
  const [noteEn, setNoteEn] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!schedule) return;
    setEventNameJa(schedule.eventNameJa ?? '');
    setEventNameEn(schedule.eventNameEn ?? '');
    setNoteJa(schedule.noteJa ?? '');
    setNoteEn(schedule.noteEn ?? '');
  }, [schedule]);

  const dateLabel = schedule ? formatSundayLabel(schedule.date, lang) : '';
  const nameDirty =
    schedule !== null &&
    schedule.isEvent &&
    !schedule.isExcluded &&
    (eventNameJa !== (schedule.eventNameJa ?? '') || eventNameEn !== (schedule.eventNameEn ?? ''));
  const noteDirty =
    schedule !== null && (noteJa !== (schedule.noteJa ?? '') || noteEn !== (schedule.noteEn ?? ''));
  const hasChanges = nameDirty || noteDirty;

  const handleSave = async () => {
    if (!schedule || !hasChanges) return;
    setSaving(true);
    try {
      if (nameDirty) {
        await onSaveEventName(schedule.id, eventNameJa, eventNameEn);
      }
      if (noteDirty) {
        await onSaveNote(schedule.id, noteJa, noteEn);
      }
    } finally {
      setSaving(false);
    }
  };

  const fieldClass =
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20';

  return (
    <Dialog
      id="schedule-detail-dialog"
      open={schedule !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('scheduleDetailsTitle', { date: dateLabel })}
      maxWidthClass="max-w-md"
      closeLabel={t('close')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('close')}
          </Button>
          {schedule && hasChanges && (
            <Button
              id="btn-save-schedule-detail"
              variant="primary"
              disabled={saving}
              onClick={handleSave}
            >
              {t('save')}
            </Button>
          )}
        </>
      }
    >
      {schedule && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600">{t('status')}</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onToggleEvent(schedule.id)}
                disabled={schedule.isExcluded}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40',
                  schedule.isEvent
                    ? 'border-blue-300 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {t('event')}
              </button>
              <button
                type="button"
                onClick={() => void onToggleEbt(schedule.id)}
                disabled={schedule.isExcluded}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40',
                  schedule.isEbt
                    ? 'border-violet-300 bg-violet-50 text-violet-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {t('ebt')}
              </button>
              <button
                type="button"
                onClick={() => void onToggleSplitClass(schedule.id)}
                disabled={schedule.isExcluded}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40',
                  schedule.isSplitClass
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {t('splitClass')}
              </button>
              <button
                type="button"
                onClick={() => void onToggleExclusion(schedule.id)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  schedule.isExcluded
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                )}
              >
                {schedule.isExcluded ? t('include') : t('exclude')}
              </button>
            </div>
          </div>

          {!schedule.isExcluded && (
            <>
              {schedule.isSplitClass ? (
                <div>
                  <label
                    htmlFor="detail-split-type"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    {t('splitType')}
                  </label>
                  <select
                    id="detail-split-type"
                    value={schedule.splitType ?? 'standard'}
                    onChange={(e) =>
                      void onChangeSplitType(schedule.id, e.target.value as SplitType)
                    }
                    className={fieldClass}
                  >
                    <option value="standard">{t('splitTypeStandard')}</option>
                    <option value="senior_discussion">{t('splitTypeSeniorDiscussion')}</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="detail-leader-count"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    {t('leaderCount')}
                  </label>
                  <select
                    id="detail-leader-count"
                    value={schedule.leaderCount ?? 3}
                    onChange={(e) =>
                      void onChangeLeaderCount(schedule.id, Number(e.target.value) as LeaderCount)
                    }
                    className={fieldClass}
                  >
                    <option value={3}>{t('leaderCount3')}</option>
                    <option value={4}>{t('leaderCount4')}</option>
                  </select>
                </div>
              )}

              {schedule.isEvent && (
                <div className="space-y-3 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                  <div>
                    <label
                      htmlFor="detail-event-ja"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      {t('eventNameJaLabel')}
                    </label>
                    <input
                      id="detail-event-ja"
                      type="text"
                      maxLength={100}
                      value={eventNameJa}
                      onChange={(e) => setEventNameJa(e.target.value)}
                      placeholder={t('eventNamePlaceholderJa')}
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="detail-event-en"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      {t('eventNameEnLabel')}
                    </label>
                    <input
                      id="detail-event-en"
                      type="text"
                      maxLength={100}
                      value={eventNameEn}
                      onChange={(e) => setEventNameEn(e.target.value)}
                      placeholder={t('eventNamePlaceholderEn')}
                      className={fieldClass}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-xs font-semibold text-slate-700">{t('scheduleNoteSection')}</div>
            <div>
              <label
                htmlFor="detail-note-ja"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                {t('scheduleNoteJaLabel')}
              </label>
              <textarea
                id="detail-note-ja"
                rows={2}
                maxLength={300}
                value={noteJa}
                onChange={(e) => setNoteJa(e.target.value)}
                placeholder={t('scheduleNotePlaceholderJa')}
                className={fieldClass}
              />
            </div>
            <div>
              <label
                htmlFor="detail-note-en"
                className="mb-1 block text-xs font-medium text-slate-600"
              >
                {t('scheduleNoteEnLabel')}
              </label>
              <textarea
                id="detail-note-en"
                rows={2}
                maxLength={300}
                value={noteEn}
                onChange={(e) => setNoteEn(e.target.value)}
                placeholder={t('scheduleNotePlaceholderEn')}
                className={fieldClass}
              />
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
