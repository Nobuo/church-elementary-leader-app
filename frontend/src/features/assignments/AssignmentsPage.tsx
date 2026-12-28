import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Trash2,
  Download,
  MessageSquareText,
  ArrowLeftRight,
  X,
  Plus,
  AlertTriangle,
  StickyNote,
  Repeat,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import {
  CandidatePickerDialog,
  type CandidatePickerRequest,
} from '@/features/assignments/CandidatePickerDialog';
import { AssignmentCountsCard } from '@/features/assignments/AssignmentCountsCard';
import { LineExportDialog } from '@/features/assignments/LineExportDialog';
import {
  analyzeFourWeekRepeats,
  makeMemberDateKey,
} from '@/features/assignments/four-week-frequency';
import {
  formatAssignmentGroupLabel,
  formatSplitClassBadgeLabel,
} from '@/features/assignments/split-class-labels';
import {
  formatShortDate,
  formatSundayLabel,
  getAdjacentMonth,
  getCalendarYear,
  getTodayIsoDate,
} from '@/lib/date';
import { cn } from '@/lib/utils';
import type {
  AssignmentCountsResult,
  AssignmentDto,
  ConstraintViolation,
  ScheduleDto,
} from '@/types/api';

interface AssignmentsPageProps {
  fiscalYear: number;
  month: number;
  refreshSignal: number;
}

export function AssignmentsPage({ fiscalYear, month, refreshSignal }: AssignmentsPageProps) {
  const { lang, t, translateViolation } = useI18n();
  const { toast } = useToast();
  const { confirm } = useConfirm();

  const [assignments, setAssignments] = useState<AssignmentDto[]>([]);
  const [adjacentAssignments, setAdjacentAssignments] = useState<AssignmentDto[]>([]);
  const [scheduleMap, setScheduleMap] = useState<Record<string, ScheduleDto>>({});
  const [countsData, setCountsData] = useState<AssignmentCountsResult | null>(null);
  const [violations, setViolations] = useState<ConstraintViolation[]>([]);
  const [focusedRepeatMemberId, setFocusedRepeatMemberId] = useState<string | null>(null);
  const [pickerRequest, setPickerRequest] = useState<CandidatePickerRequest | null>(null);
  const [notePreview, setNotePreview] = useState<{ name: string; notes: string } | null>(null);
  const [lineDialogOpen, setLineDialogOpen] = useState(false);

  const calYear = getCalendarYear(fiscalYear, month);

  const loadData = useCallback(async () => {
    const prev = getAdjacentMonth(calYear, month, -1);
    const next = getAdjacentMonth(calYear, month, 1);
    const isValidApiYear = (y: number) => y >= 2000 && y <= 2100;

    const [countsRes, schedulesRes, assignmentsRes, prevAssignmentsRes, nextAssignmentsRes] =
      await Promise.allSettled([
        api.getAssignmentCounts(fiscalYear),
        api.listSchedules(calYear, month),
        api.listAssignments(calYear, month),
        isValidApiYear(prev.year)
          ? api.listAssignments(prev.year, prev.month)
          : Promise.resolve([]),
        isValidApiYear(next.year)
          ? api.listAssignments(next.year, next.month)
          : Promise.resolve([]),
      ]);

    if (countsRes.status === 'fulfilled') {
      setCountsData(countsRes.value);
    } else {
      setCountsData(null);
    }

    if (schedulesRes.status === 'fulfilled') {
      const map: Record<string, ScheduleDto> = {};
      for (const s of schedulesRes.value) map[s.date] = s;
      setScheduleMap(map);
    } else {
      setScheduleMap({});
    }

    if (assignmentsRes.status === 'fulfilled') {
      setAssignments(assignmentsRes.value);
    } else {
      setAssignments([]);
    }

    const adjacent: AssignmentDto[] = [];
    if (prevAssignmentsRes.status === 'fulfilled') adjacent.push(...prevAssignmentsRes.value);
    if (nextAssignmentsRes.status === 'fulfilled') adjacent.push(...nextAssignmentsRes.value);
    setAdjacentAssignments(adjacent);
  }, [fiscalYear, calYear, month]);

  useEffect(() => {
    setViolations([]);
    setFocusedRepeatMemberId(null);
    void loadData();
  }, [loadData, refreshSignal]);

  const fourWeekRepeats = useMemo(
    () => analyzeFourWeekRepeats(assignments, adjacentAssignments),
    [assignments, adjacentAssignments],
  );

  const activeFocusedMemberId = useMemo(() => {
    if (!focusedRepeatMemberId) return null;
    return fourWeekRepeats.summary.some((item) => item.memberId === focusedRepeatMemberId)
      ? focusedRepeatMemberId
      : null;
  }, [focusedRepeatMemberId, fourWeekRepeats.summary]);

  const memberCountMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of countsData?.members ?? []) {
      map[m.id] = m.count;
    }
    return map;
  }, [countsData]);

  const warningMemberIds = useMemo(() => {
    const ids = new Set<string>();
    for (const v of violations) {
      for (const id of v.memberIds ?? []) ids.add(id);
    }
    return ids;
  }, [violations]);

  const groupedByDate = useMemo(() => {
    const byDate: Record<string, AssignmentDto[]> = {};
    for (const a of assignments) {
      if (!byDate[a.date]) byDate[a.date] = [];
      byDate[a.date].push(a);
    }
    return Object.keys(byDate)
      .sort()
      .map((date) => ({
        date,
        groups: byDate[date].sort((a, b) => a.groupNumber - b.groupNumber),
      }));
  }, [assignments]);

  const canClearMonth = useMemo(() => {
    const now = new Date();
    const isPastOrCurrent =
      calYear < now.getFullYear() || (calYear === now.getFullYear() && month <= now.getMonth() + 1);
    return !isPastOrCurrent && assignments.length > 0;
  }, [calYear, month, assignments.length]);

  const todayStr = getTodayIsoDate();

  const handleGenerate = async () => {
    try {
      const result = await api.generateAssignments(calYear, month);
      if (result.message === 'allWeeksAssigned') {
        toast(t('allWeeksAssigned'), 'default');
        return;
      }
      setViolations(result.violations ?? []);
      toast(t('generatedToast'), 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Generation failed', 'error');
    }
  };

  const handleClearMonth = async () => {
    const accepted = await confirm({
      title: t('clearMonth'),
      message: t('clearMonthConfirm'),
      confirmLabel: t('clearMonth'),
      destructive: true,
    });
    if (!accepted) return;
    try {
      await api.clearMonthAssignments(calYear, month);
      setViolations([]);
      toast(t('clearedToast'), 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Clear failed', 'error');
    }
  };

  const handleClearDay = async (date: string) => {
    const accepted = await confirm({
      title: t('clear'),
      message: t('clearConfirm'),
      confirmLabel: t('clear'),
      destructive: true,
    });
    if (!accepted) return;
    try {
      await api.clearDayAssignments(date);
      toast(t('clearedToast'), 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Clear failed', 'error');
    }
  };

  const handleStartReplace = async (
    date: string,
    group: AssignmentDto,
    memberId: string,
    memberName: string,
    assignedOnDate: string[],
  ) => {
    if (date < todayStr) {
      const ok = await confirm({
        title: t('replace'),
        message: t('pastAssignmentWarning'),
        confirmLabel: t('confirm'),
      });
      if (!ok) return;
    }

    const partnerIds = group.members.filter((m) => m.id !== memberId).map((m) => m.id);
    setPickerRequest({
      mode: 'replace',
      date,
      assignmentId: group.id,
      scheduleId: group.scheduleId,
      groupNumber: group.groupNumber,
      oldMemberId: memberId,
      oldMemberName: memberName,
      excludeIds: assignedOnDate,
      partnerIds,
      role: group.gradeGroup || '',
    });
  };

  const handleStartAssign = (date: string, group: AssignmentDto, assignedOnDate: string[]) => {
    setPickerRequest({
      mode: 'assign',
      date,
      assignmentId: group.id,
      scheduleId: group.scheduleId,
      groupNumber: group.groupNumber,
      excludeIds: assignedOnDate,
      partnerIds: group.members.map((m) => m.id),
      role: group.gradeGroup || '',
    });
  };

  const handleUnassign = async (date: string, assignmentId: string | null, memberId: string) => {
    if (!assignmentId) return;
    if (date < todayStr) {
      const okPast = await confirm({
        title: t('unassign'),
        message: t('pastAssignmentWarning'),
        confirmLabel: t('confirm'),
      });
      if (!okPast) return;
    }
    const ok = await confirm({
      title: t('unassign'),
      message: t('unassignConfirm'),
      confirmLabel: t('unassign'),
      destructive: true,
    });
    if (!ok) return;

    try {
      await api.unassignMember(assignmentId, memberId);
      toast(t('updatedToast'), 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unassign failed', 'error');
    }
  };

  const handleConfirmCandidate = async (req: CandidatePickerRequest, selectedMemberId: string) => {
    try {
      if (req.mode === 'replace') {
        if (!req.assignmentId || !req.oldMemberId) return;
        const result = await api.adjustAssignment(
          req.assignmentId,
          req.oldMemberId,
          selectedMemberId,
        );
        setViolations(result.violations ?? []);
      } else {
        const result = req.assignmentId
          ? await api.assignToVacantSlot(req.assignmentId, selectedMemberId)
          : await api.createAssignmentGroup(req.scheduleId, req.groupNumber, selectedMemberId);
        setViolations(result.violations ?? []);
      }
      setPickerRequest(null);
      toast(t('updatedToast'), 'success');
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Assignment update failed', 'error');
    }
  };

  return (
    <section id="page-assignments" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="assignments-title" className="text-lg font-bold text-slate-900">
          {t('assignmentsTitle')}
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            id="btn-generate-assignments"
            variant="primary"
            size="sm"
            onClick={handleGenerate}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('autoGenerate')}</span>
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
          <Button
            id="btn-export-csv"
            variant="outline"
            size="sm"
            onClick={() =>
              window.open(`/api/assignments/export/csv?year=${calYear}&month=${month}&lang=${lang}`)
            }
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('exportCsv')}</span>
          </Button>
          {canClearMonth && (
            <Button
              id="btn-clear-month"
              variant="destructiveOutline"
              size="sm"
              onClick={handleClearMonth}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('clearMonth')}</span>
            </Button>
          )}
        </div>
      </div>

      {violations.length > 0 && (
        <div
          id="violations-area"
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <div className="mb-1.5 flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span>{t('warnings')}</span>
          </div>
          <ul className="ml-6 list-disc space-y-0.5 text-xs">
            {violations.map((v, idx) => (
              <li key={`${v.type}-${idx}`}>{translateViolation(v)}</li>
            ))}
          </ul>
        </div>
      )}

      {fourWeekRepeats.summary.length > 0 && (
        <div
          id="four-week-repeats-summary"
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950"
        >
          <div className="mb-2 flex items-center gap-2 font-semibold text-amber-900">
            <Repeat className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              {t('fourWeekRepeatSummaryTitle', { count: fourWeekRepeats.summary.length })}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {fourWeekRepeats.summary.map((item) => {
              const isFocused = activeFocusedMemberId === item.memberId;
              const datesLabel = item.dates.map(formatShortDate).join(', ');
              return (
                <button
                  key={item.memberId}
                  type="button"
                  aria-pressed={isFocused}
                  onClick={() =>
                    setFocusedRepeatMemberId((prev) =>
                      prev === item.memberId ? null : item.memberId,
                    )
                  }
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors cursor-pointer',
                    isFocused
                      ? 'border-amber-500 bg-amber-200/90 font-semibold text-amber-950 shadow-xs'
                      : 'border-amber-300 bg-white/90 text-amber-950 hover:border-amber-400 hover:bg-amber-100/70',
                  )}
                >
                  <span className="font-semibold">{item.memberName}</span>
                  <span className="rounded bg-orange-100 px-1 py-0.5 text-[11px] font-bold leading-none text-orange-900 tabular-nums">
                    {t('fourWeekRepeatBadge', { count: item.maxCountIn4Weeks })}
                  </span>
                  <span className="text-amber-800 tabular-nums">({datesLabel})</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div id="assignments-list" className="space-y-3">
        {groupedByDate.length === 0 ? (
          <Card className="border-dashed p-8 text-center text-sm text-slate-500">
            {t('noAssignments')}
          </Card>
        ) : (
          groupedByDate.map(({ date, groups }) => {
            const schedule = scheduleMap[date];
            const isEvent = schedule?.isEvent ?? false;
            const isEbt = schedule?.isEbt ?? false;
            const isSplitClass = schedule?.isSplitClass ?? false;
            const eventLabel = isEvent
              ? (lang === 'ja' ? schedule?.eventNameJa : schedule?.eventNameEn) ||
                (lang === 'ja' ? schedule?.eventNameEn : schedule?.eventNameJa) ||
                t('eventDay')
              : null;
            const noteText =
              (lang === 'ja' ? schedule?.noteJa : schedule?.noteEn)?.trim() ||
              (lang === 'ja' ? schedule?.noteEn : schedule?.noteJa)?.trim() ||
              null;

            const assignedOnDate = Array.from(
              new Set(groups.flatMap((g) => g.members.map((m) => m.id))),
            );
            const canClearDay = date >= todayStr;

            return (
              <Card key={date} className="assignment-day p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      {formatSundayLabel(date, lang)}
                    </h3>
                    {eventLabel && <Badge variant="blue">{eventLabel}</Badge>}
                    {isEbt && <Badge variant="purple">{t('ebtDay')}</Badge>}
                    {isSplitClass && (
                      <Badge variant="amber">
                        {formatSplitClassBadgeLabel(schedule?.splitType, t)}
                      </Badge>
                    )}
                  </div>
                  {canClearDay && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="btn-clear-day text-slate-500 hover:text-red-600"
                      onClick={() => handleClearDay(date)}
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{t('clear')}</span>
                    </Button>
                  )}
                </div>

                {noteText && (
                  <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 whitespace-pre-wrap">
                    📝 {noteText}
                  </div>
                )}

                <div className="divide-y divide-dashed divide-slate-200">
                  {groups.map((g) => {
                    const isMixed = g.gradeGroup === 'MIXED';
                    const groupLabel = formatAssignmentGroupLabel(
                      {
                        groupNumber: g.groupNumber,
                        gradeGroup: g.gradeGroup,
                        isSplitClass,
                        splitType: schedule?.splitType,
                      },
                      t,
                    );
                    const vacantCount = g.vacantSlots || 0;

                    return (
                      <div
                        key={`${g.scheduleId}-${g.groupNumber}`}
                        className="assignment-group flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                      >
                        <div className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-500 sm:w-44">
                          {groupLabel}
                        </div>

                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          {g.members.map((m) => {
                            const count = memberCountMap[m.id];
                            const shortLabel =
                              m.gradeGroup === 'UPPER' ? t('upperShort') : t('lowerShort');
                            const isCrossover =
                              !isMixed &&
                              Boolean(m.gradeGroup) &&
                              Boolean(g.gradeGroup) &&
                              m.gradeGroup !== g.gradeGroup;
                            const hasWarning = warningMemberIds.has(m.id);
                            const repeatInfo = fourWeekRepeats.byMemberDate.get(
                              makeMemberDateKey(m.id, date),
                            );
                            const isFourWeekRepeat = Boolean(repeatInfo);
                            const isFocusedMember = activeFocusedMemberId === m.id;
                            const nearbyDatesLabel = repeatInfo
                              ? repeatInfo.nearbyDates.map(formatShortDate).join(', ')
                              : '';

                            return (
                              <div
                                key={m.id}
                                data-four-week-repeat={isFourWeekRepeat ? 'true' : undefined}
                                className={cn(
                                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm transition-colors',
                                  hasWarning
                                    ? 'border-red-300 bg-red-50'
                                    : isFourWeekRepeat
                                      ? 'border-amber-300 bg-amber-50/90 hover:border-amber-400 hover:bg-amber-50'
                                      : 'border-slate-200 bg-slate-50/70 hover:border-blue-200 hover:bg-white',
                                  isFocusedMember && 'ring-2 ring-amber-500 ring-offset-1',
                                )}
                              >
                                <span
                                  className={cn(
                                    'rounded px-1.5 py-0.5 text-[11px] font-bold leading-none',
                                    isCrossover
                                      ? 'bg-orange-100 text-orange-800'
                                      : m.gradeGroup === 'UPPER'
                                        ? 'bg-blue-100 text-blue-800'
                                        : 'bg-slate-200 text-slate-700',
                                  )}
                                >
                                  {shortLabel}
                                </span>

                                <span
                                  className={cn(
                                    'member-name font-semibold',
                                    hasWarning ? 'text-red-700' : 'text-slate-900',
                                  )}
                                  data-member-id={m.id}
                                >
                                  {m.name}
                                </span>

                                {m.notes && (
                                  <button
                                    type="button"
                                    onClick={() => setNotePreview({ name: m.name, notes: m.notes })}
                                    className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
                                    aria-label={`${m.name} ${t('memberNote')}`}
                                  >
                                    <StickyNote className="h-3 w-3" />
                                    <span>{t('memberNote')}</span>
                                  </button>
                                )}

                                {count != null && (
                                  <span className="text-xs text-slate-500 tabular-nums">
                                    ({count})
                                  </span>
                                )}

                                {repeatInfo && (
                                  <span
                                    className="four-week-repeat-badge inline-flex items-center gap-1 rounded-full border border-orange-300 bg-orange-100 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-orange-900 tabular-nums"
                                    title={t('fourWeekRepeatTooltip', {
                                      count: repeatInfo.countIn4Weeks,
                                      dates: nearbyDatesLabel,
                                    })}
                                    aria-label={t('fourWeekRepeatTooltip', {
                                      count: repeatInfo.countIn4Weeks,
                                      dates: nearbyDatesLabel,
                                    })}
                                  >
                                    <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>
                                      {t('fourWeekRepeatBadge', {
                                        count: repeatInfo.countIn4Weeks,
                                      })}{' '}
                                      ({nearbyDatesLabel})
                                    </span>
                                  </span>
                                )}

                                <div className="ml-0.5 flex items-center gap-0.5 border-l border-slate-200 pl-1">
                                  <button
                                    type="button"
                                    title={t('replace')}
                                    aria-label={`${m.name} ${t('replace')}`}
                                    onClick={() =>
                                      void handleStartReplace(date, g, m.id, m.name, assignedOnDate)
                                    }
                                    className="replace-btn rounded p-1 text-slate-500 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                                  >
                                    <ArrowLeftRight className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title={t('unassign')}
                                    aria-label={`${m.name} ${t('unassign')}`}
                                    onClick={() => void handleUnassign(date, g.id, m.id)}
                                    className="unassign-btn rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          {Array.from({ length: vacantCount }).map((_, vi) => (
                            <button
                              key={`vacant-${vi}`}
                              type="button"
                              data-action="start-assign"
                              onClick={() => handleStartAssign(date, g, assignedOnDate)}
                              className="vacant-slot inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>{t('assign')}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })
        )}
      </div>

      <AssignmentCountsCard data={countsData} />

      <CandidatePickerDialog
        request={pickerRequest}
        onClose={() => setPickerRequest(null)}
        onConfirm={handleConfirmCandidate}
      />

      <LineExportDialog
        open={lineDialogOpen}
        year={calYear}
        month={month}
        onOpenChange={setLineDialogOpen}
      />

      <Dialog
        id="member-note-dialog"
        open={notePreview !== null}
        onOpenChange={(open) => {
          if (!open) setNotePreview(null);
        }}
        title={notePreview ? `${notePreview.name} — ${t('memberNote')}` : ''}
        maxWidthClass="max-w-sm"
        closeLabel={t('close')}
        footer={
          <Button variant="outline" onClick={() => setNotePreview(null)}>
            {t('close')}
          </Button>
        }
      >
        <p className="whitespace-pre-wrap text-sm text-slate-700">{notePreview?.notes}</p>
      </Dialog>
    </section>
  );
}
