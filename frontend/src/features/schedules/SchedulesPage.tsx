import { useCallback, useEffect, useState } from 'react';
import {
  CalendarPlus,
  MessageSquareText,
  SlidersHorizontal,
  AlertCircle,
  StickyNote,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { LineExportDialog } from '@/features/assignments/LineExportDialog';
import { ScheduleDetailDialog } from '@/features/schedules/ScheduleDetailDialog';
import { FISCAL_MONTHS, formatSundayLabel, getCalendarYear } from '@/lib/date';
import { cn } from '@/lib/utils';
import type { LeaderCount, ScheduleDto, SplitType } from '@/types/api';

interface SchedulesPageProps {
  fiscalYear: number;
  month: number;
  refreshSignal: number;
}

type ScheduleView = 'month' | 'year';

export function SchedulesPage({ fiscalYear, month, refreshSignal }: SchedulesPageProps) {
  const { lang, t } = useI18n();
  const { toast } = useToast();

  const [view, setView] = useState<ScheduleView>('month');
  const [monthSchedules, setMonthSchedules] = useState<ScheduleDto[]>([]);
  const [yearSchedules, setYearSchedules] = useState<ScheduleDto[]>([]);
  const [yearError, setYearError] = useState<string | null>(null);
  const [generatingYear, setGeneratingYear] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [lineDialogOpen, setLineDialogOpen] = useState(false);

  const calYear = getCalendarYear(fiscalYear, month);

  const loadSchedules = useCallback(async () => {
    if (view === 'year') {
      setYearError(null);
      try {
        const data = await api.listFiscalYearSchedules(fiscalYear);
        setYearSchedules(data);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        setYearError(t('fiscalYearLoadError', { message: msg }));
        setYearSchedules([]);
      }
      return;
    }

    try {
      const data = await api.listSchedules(calYear, month);
      setMonthSchedules(data);
    } catch {
      setMonthSchedules([]);
    }
  }, [view, fiscalYear, calYear, month, t]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules, refreshSignal]);

  const activeList = view === 'year' ? yearSchedules : monthSchedules;
  const editingSchedule = editingScheduleId
    ? (activeList.find((s) => s.id === editingScheduleId) ?? null)
    : null;

  const handleGenerateMonth = async () => {
    try {
      await api.generateMonthlySchedule(calYear, month);
      toast(t('generatedToast'), 'success');
      await loadSchedules();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to generate schedule', 'error');
    }
  };

  const handleGenerateFiscalYear = async () => {
    setGeneratingYear(true);
    try {
      const result = await api.generateFiscalYearSchedule(fiscalYear);
      await loadSchedules();
      toast(
        t('fiscalYearGenerationResult', {
          created: result.createdCount,
          existing: result.existingCount,
        }),
        'success',
      );
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Failed to generate fiscal year schedule',
        'error',
      );
    } finally {
      setGeneratingYear(false);
    }
  };

  const runMutation = async (fn: () => Promise<unknown>, successMessage?: string) => {
    try {
      await fn();
      if (successMessage) toast(successMessage, 'success');
      await loadSchedules();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const getEventDisplayName = (s: ScheduleDto) => {
    const primary = lang === 'ja' ? s.eventNameJa : s.eventNameEn;
    const fallback = lang === 'ja' ? s.eventNameEn : s.eventNameJa;
    return primary || fallback || t('eventDay');
  };

  const getNoteDisplayText = (s: ScheduleDto) => {
    const primary = (lang === 'ja' ? s.noteJa : s.noteEn)?.trim();
    const fallback = (lang === 'ja' ? s.noteEn : s.noteJa)?.trim();
    return primary || fallback || null;
  };

  const renderStatusBadges = (s: ScheduleDto) => (
    <div className="flex flex-wrap gap-1.5">
      {s.isExcluded && <Badge variant="red">{t('excluded')}</Badge>}
      {!s.isExcluded && s.isEvent && <Badge variant="blue">{getEventDisplayName(s)}</Badge>}
      {!s.isExcluded && s.isEbt && <Badge variant="purple">{t('ebtDay')}</Badge>}
      {!s.isExcluded && s.isSplitClass && (
        <>
          <Badge variant="amber">{t('splitClassDay')}</Badge>
          <Badge variant="slate">
            {s.splitType === 'senior_discussion'
              ? t('splitTypeSeniorDiscussion')
              : t('splitTypeStandard')}
          </Badge>
        </>
      )}
      {!s.isExcluded && !s.isSplitClass && (
        <Badge variant="slate">
          {t('combinedClass')}・{s.leaderCount === 4 ? t('leaderCount4') : t('leaderCount3')}
        </Badge>
      )}
    </div>
  );

  return (
    <section id="page-schedules" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="schedules-title" className="text-lg font-bold text-slate-900">
          {t('schedulesTitle')}
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <div id="schedule-view-toggle" className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              id="btn-schedule-view-month"
              type="button"
              onClick={() => setView('month')}
              className={cn(
                'rounded-md px-3 py-1 text-xs font-medium transition-all cursor-pointer',
                view === 'month'
                  ? 'active bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {t('scheduleViewMonth')}
            </button>
            <button
              id="btn-schedule-view-year"
              type="button"
              onClick={() => setView('year')}
              className={cn(
                'rounded-md px-3 py-1 text-xs font-medium transition-all cursor-pointer',
                view === 'year'
                  ? 'active bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {t('scheduleViewYear')}
            </button>
          </div>

          <Button
            id="btn-generate-schedule"
            variant="primary"
            size="sm"
            onClick={handleGenerateMonth}
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            <span>{t('generateSchedule')}</span>
          </Button>
          <Button
            id="btn-generate-fiscal-year-schedule"
            variant="outline"
            size="sm"
            disabled={generatingYear}
            onClick={handleGenerateFiscalYear}
          >
            <span>{t('generateFiscalYearSchedule')}</span>
          </Button>
          <Button
            id="btn-export-line"
            variant="outline"
            size="sm"
            onClick={() => setLineDialogOpen(true)}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            <span>{t('exportLine')}</span>
          </Button>
        </div>
      </div>

      {view === 'month' ? (
        <div id="schedule-list" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {monthSchedules.length === 0 ? (
            <Card className="col-span-full border-dashed p-8 text-center text-sm text-slate-500">
              {t('monthScheduleEmpty')}
            </Card>
          ) : (
            monthSchedules.map((s) => (
              <div
                key={s.id}
                className={cn(
                  'schedule-card flex flex-col justify-between gap-3 rounded-xl border bg-white p-4 shadow-xs transition-colors',
                  s.isExcluded
                    ? 'excluded border-red-200 bg-red-50/70'
                    : s.isEvent
                      ? 'event-day border-slate-200 border-l-4 border-l-blue-500'
                      : s.isEbt
                        ? 'ebt-day border-slate-200 border-l-4 border-l-violet-500'
                        : s.isSplitClass
                          ? 'split-class border-slate-200 border-l-4 border-l-amber-500'
                          : 'border-slate-200',
                )}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-base font-bold text-slate-900">
                      {formatSundayLabel(s.date, lang)}
                    </div>
                    <Button variant="outline" size="xs" onClick={() => setEditingScheduleId(s.id)}>
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>{t('scheduleDetails')}</span>
                    </Button>
                  </div>
                  {renderStatusBadges(s)}
                  {getNoteDisplayText(s) && (
                    <div className="schedule-note flex items-start gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                      <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="whitespace-pre-wrap break-words">
                        {getNoteDisplayText(s)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    disabled={s.isExcluded}
                    onClick={() => void runMutation(() => api.toggleScheduleEvent(s.id))}
                    className={cn(
                      'btn-event rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
                      s.isEvent
                        ? 'active border-blue-200 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {t('event')}
                  </button>
                  <button
                    type="button"
                    disabled={s.isExcluded}
                    onClick={() => void runMutation(() => api.toggleScheduleEbt(s.id))}
                    className={cn(
                      'btn-ebt rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
                      s.isEbt
                        ? 'active border-violet-200 bg-violet-50 text-violet-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {t('ebt')}
                  </button>
                  <button
                    type="button"
                    disabled={s.isExcluded}
                    onClick={() => void runMutation(() => api.toggleScheduleSplitClass(s.id))}
                    className={cn(
                      'btn-split rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
                      s.isSplitClass
                        ? 'active border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {t('splitClass')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void runMutation(() => api.toggleScheduleExclusion(s.id))}
                    className={cn(
                      'rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                      s.isExcluded
                        ? 'border-red-200 bg-red-100 text-red-700 hover:bg-red-200/70'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {s.isExcluded ? t('include') : t('exclude')}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div
          id="schedule-fiscal-year-list"
          className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
        >
          {yearError ? (
            <div className="schedule-empty schedule-error col-span-full flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{yearError}</span>
            </div>
          ) : (
            <>
              {yearSchedules.length === 0 && (
                <div className="schedule-empty fiscal-year-empty-banner col-span-full rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-500">
                  {t('fiscalYearEmpty')}
                </div>
              )}

              {FISCAL_MONTHS.map((m) => {
                const items = yearSchedules.filter((s) => Number(s.date.split('-')[1]) === m);
                const heading = lang === 'ja' ? `${m}月` : `${m}`;
                return (
                  <Card key={m} className="schedule-month-block p-3.5">
                    <h3 className="mb-2.5 text-sm font-bold text-slate-800">{heading}</h3>
                    {items.length === 0 ? (
                      <div className="schedule-empty rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                        {t('fiscalMonthEmpty')}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {items.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setEditingScheduleId(s.id)}
                            className={cn(
                              'schedule-card flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors hover:bg-slate-50 cursor-pointer',
                              s.isExcluded
                                ? 'excluded border-red-200 bg-red-50/70'
                                : s.isEvent
                                  ? 'event-day border-blue-200 bg-blue-50/30'
                                  : s.isEbt
                                    ? 'ebt-day border-violet-200 bg-violet-50/30'
                                    : s.isSplitClass
                                      ? 'split-class border-amber-200 bg-amber-50/30'
                                      : 'border-slate-200 bg-white',
                            )}
                          >
                            <span className="shrink-0 font-semibold text-slate-900">
                              {formatSundayLabel(s.date, lang)}
                            </span>
                            <div className="flex flex-wrap justify-end gap-1">
                              {s.isExcluded && <Badge variant="red">{t('excluded')}</Badge>}
                              {!s.isExcluded && s.isEvent && (
                                <Badge variant="blue">{getEventDisplayName(s)}</Badge>
                              )}
                              {!s.isExcluded && s.isEbt && (
                                <Badge variant="purple">{t('ebt')}</Badge>
                              )}
                              {!s.isExcluded && s.isSplitClass && (
                                <Badge variant="amber">{t('splitClass')}</Badge>
                              )}
                              {!s.isExcluded && !s.isSplitClass && !s.isEvent && !s.isEbt && (
                                <Badge variant="slate">
                                  {s.leaderCount === 4 ? t('leaderCount4') : t('leaderCount3')}
                                </Badge>
                              )}
                              {getNoteDisplayText(s) && (
                                <Badge variant="slate" title={getNoteDisplayText(s) ?? undefined}>
                                  📝 {t('scheduleNoteBadge')}
                                </Badge>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </Card>
                );
              })}
            </>
          )}
        </div>
      )}

      <ScheduleDetailDialog
        schedule={editingSchedule}
        onClose={() => setEditingScheduleId(null)}
        onToggleExclusion={(id) => runMutation(() => api.toggleScheduleExclusion(id))}
        onToggleEvent={(id) => runMutation(() => api.toggleScheduleEvent(id))}
        onToggleEbt={(id) => runMutation(() => api.toggleScheduleEbt(id))}
        onToggleSplitClass={(id) => runMutation(() => api.toggleScheduleSplitClass(id))}
        onSaveEventName={(id, ja, en) =>
          runMutation(() => api.setEventName(id, ja, en), t('savedToast'))
        }
        onSaveNote={(id, ja, en) =>
          runMutation(() => api.setScheduleNote(id, ja, en), t('savedToast'))
        }
        onChangeSplitType={(id, splitType: SplitType) =>
          runMutation(() => api.setSplitType(id, splitType))
        }
        onChangeLeaderCount={(id, count: LeaderCount) =>
          runMutation(() => api.setLeaderCount(id, count))
        }
      />
      <LineExportDialog
        open={lineDialogOpen}
        year={calYear}
        month={month}
        onOpenChange={setLineDialogOpen}
      />
    </section>
  );
}
