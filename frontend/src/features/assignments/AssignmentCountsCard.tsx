import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { AssignmentCountsResult } from '@/types/api';

interface AssignmentCountsCardProps {
  data: AssignmentCountsResult | null;
}

export function AssignmentCountsCard({ data }: AssignmentCountsCardProps) {
  const { t } = useI18n();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  if (!data || data.members.length === 0) return null;

  const { summary, members, unassignedWeeks, fiscalYear } = data;
  const diff = summary.max.count - summary.min.count;
  const maxCount = Math.max(...members.map((m) => m.count), 1);
  const hasUnassigned = unassignedWeeks > 0;

  const toggleRow = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Card id="assignment-counts-section" className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="counts-title" className="text-base font-bold text-slate-900">
            {t('assignmentCounts')}（{fiscalYear}
            {t('year')}）
          </h3>
          <p className="text-xs text-slate-500">{t('clickRowForDates')}</p>
        </div>

        <div id="counts-summary" className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
            {t('max')}:{' '}
            <strong className="font-semibold text-slate-900">
              {summary.max.count}
              {t('times')}（{summary.max.memberName}）
            </strong>
          </span>
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
            {t('min')}:{' '}
            <strong className="font-semibold text-slate-900">
              {summary.min.count}
              {t('times')}（{summary.min.memberName}）
            </strong>
          </span>
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
            {t('average')}:{' '}
            <strong className="font-semibold text-slate-900">
              {summary.average}
              {t('times')}
            </strong>
          </span>
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-600">
            {t('difference')}: <strong className="font-semibold text-slate-900">{diff}</strong>
          </span>
        </div>
      </div>

      {hasUnassigned && (
        <p id="counts-info" className="mb-3 text-xs text-slate-500">
          {t('unassignedWeeksInfo', { count: unassignedWeeks })}
        </p>
      )}

      <div id="counts-list" className="divide-y divide-slate-100">
        {members.map((m) => {
          const pct = Math.round((m.count / maxCount) * 100);
          const isTooMany =
            !hasUnassigned && summary.average > 0 && m.count > summary.average * 1.5;
          const isTooFew =
            !hasUnassigned && summary.average > 0 && m.count < summary.average * 0.5 && m.count > 0;
          const expanded = expandedIds.has(m.id);

          const pastDates = m.assignedDates ?? [];
          const upcomingDates = m.upcomingDates ?? [];
          const formatDateEntry = (d: { date: string; groupNumber: number }) => {
            const [, mm, dd] = d.date.split('-');
            const gLabel = d.groupNumber ? `(G${d.groupNumber})` : '';
            return `${Number(mm)}/${Number(dd)}${gLabel}`;
          };

          return (
            <div key={m.id} className="py-1.5" data-count-member-id={m.id}>
              <button
                type="button"
                onClick={() => toggleRow(m.id)}
                aria-expanded={expanded}
                className="flex w-full items-center gap-2.5 rounded-md px-1.5 py-1 text-left text-sm transition-colors hover:bg-slate-50 cursor-pointer"
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <span className="flex w-32 shrink-0 items-center gap-1 truncate font-medium text-slate-800 sm:w-40">
                  <span className="truncate">{m.name}</span>
                  {m.excludeFromAutoAssign && <Badge variant="amber">{t('manualOnly')}</Badge>}
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      isTooMany ? 'bg-red-500' : isTooFew ? 'bg-sky-500' : 'bg-blue-600',
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-12 shrink-0 text-right text-xs font-semibold text-slate-800 tabular-nums">
                  {m.count}
                  {t('times')}
                </span>
                <span className="w-14 shrink-0 text-right">
                  {isTooMany && <Badge variant="red">{t('tooMany')}</Badge>}
                  {isTooFew && <Badge variant="blue">{t('tooFew')}</Badge>}
                </span>
              </button>

              {expanded && (
                <div
                  data-member-dates-panel={m.id}
                  className="mt-1 ml-7 space-y-1.5 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600"
                >
                  {pastDates.length === 0 && upcomingDates.length === 0 ? (
                    <div>
                      <span className="font-medium text-slate-700">
                        {t('assignedDatesLabel')}:{' '}
                      </span>
                      {t('noAssignments')}
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-700">
                          {t('assignedDatesActualLabel')} ({pastDates.length}):
                        </span>
                        {pastDates.length > 0 ? (
                          pastDates.map((d) => (
                            <span
                              key={`past-${d.date}-${d.groupNumber}`}
                              className="inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 tabular-nums"
                            >
                              {formatDateEntry(d)}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400">{t('noAssignments')}</span>
                        )}
                      </div>
                      {upcomingDates.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-blue-700">
                            {t('assignedDatesUpcomingLabel')} ({upcomingDates.length}):
                          </span>
                          {upcomingDates.map((d) => (
                            <span
                              key={`upcoming-${d.date}-${d.groupNumber}`}
                              data-upcoming-date={d.date}
                              className="inline-flex items-center rounded border border-dashed border-blue-300 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800 tabular-nums"
                            >
                              {formatDateEntry(d)}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
