import {
  Users,
  Calendar,
  ClipboardList,
  History,
  Globe,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import {
  FISCAL_MONTHS,
  canStepFiscalYearMonth,
  formatFiscalCalendarLabel,
  getFiscalYearRange,
  stepFiscalYearMonth,
} from '@/lib/date';
import { cn } from '@/lib/utils';
import type { AppLang } from '@/types/api';

export type PageId = 'members' | 'schedules' | 'assignments';

interface HeaderProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  fiscalYear: number;
  onChangeFiscalYear: (year: number) => void;
  month: number;
  onChangeMonth: (month: number) => void;
  onOpenHistory: () => void;
}

export function Header({
  activePage,
  onSelectPage,
  fiscalYear,
  onChangeFiscalYear,
  month,
  onChangeMonth,
  onOpenHistory,
}: HeaderProps) {
  const { lang, setLang, t } = useI18n();
  const years = getFiscalYearRange();
  const minFiscalYear = years[0];
  const maxFiscalYear = years[years.length - 1];
  const canStepPrev = canStepFiscalYearMonth(fiscalYear, month, -1, minFiscalYear, maxFiscalYear);
  const canStepNext = canStepFiscalYearMonth(fiscalYear, month, 1, minFiscalYear, maxFiscalYear);
  const calendarLabel = formatFiscalCalendarLabel(fiscalYear, month, lang);

  const handleStepMonth = (delta: -1 | 1) => {
    if (!canStepFiscalYearMonth(fiscalYear, month, delta, minFiscalYear, maxFiscalYear)) return;
    const next = stepFiscalYearMonth(fiscalYear, month, delta);
    if (next.fiscalYear !== fiscalYear) {
      onChangeFiscalYear(next.fiscalYear);
    }
    onChangeMonth(next.month);
  };

  const navItems: { id: PageId; label: string; icon: typeof Users }[] = [
    { id: 'members', label: t('navMembers'), icon: Users },
    { id: 'schedules', label: t('navSchedules'), icon: Calendar },
    { id: 'assignments', label: t('navAssignments'), icon: ClipboardList },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
              <Users className="h-4 w-4" />
            </span>
            <h1 id="app-title" className="text-base font-bold tracking-tight text-slate-900">
              {t('appTitle')}
            </h1>
          </div>

          <nav aria-label="Main navigation" className="inline-flex rounded-lg bg-slate-100 p-1">
            {navItems.map(({ id, label, icon: Icon }) => {
              const active = activePage === id;
              return (
                <button
                  key={id}
                  id={`nav-${id}`}
                  type="button"
                  data-page={id}
                  onClick={() => onSelectPage(id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'nav-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-all cursor-pointer',
                    active
                      ? 'active bg-white text-blue-600 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-sm">
              <button
                id="btn-prev-month"
                type="button"
                onClick={() => handleStepMonth(-1)}
                disabled={!canStepPrev}
                aria-label={t('prevMonth')}
                title={t('prevMonth')}
                className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('prevMonthShort')}</span>
              </button>
              <span className="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
              <label className="inline-flex items-center gap-1 px-1.5 text-xs font-medium text-slate-500">
                <span id="label-year">{t('year')}</span>
                <select
                  id="fiscal-year"
                  value={fiscalYear}
                  onChange={(e) => onChangeFiscalYear(Number(e.target.value))}
                  className="bg-transparent py-1 pr-1 text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
              <label className="inline-flex items-center gap-1 px-1.5 text-xs font-medium text-slate-500">
                <span id="label-month">{t('month')}</span>
                <select
                  id="month-select"
                  value={month}
                  onChange={(e) => onChangeMonth(Number(e.target.value))}
                  className="bg-transparent py-1 pr-1 text-sm font-semibold text-slate-900 focus:outline-none cursor-pointer"
                >
                  {FISCAL_MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <span className="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
              <button
                id="btn-next-month"
                type="button"
                onClick={() => handleStepMonth(1)}
                disabled={!canStepNext}
                aria-label={t('nextMonth')}
                title={t('nextMonth')}
                className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
              >
                <span>{t('nextMonthShort')}</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <span
              id="calendar-year-month"
              className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 text-xs font-semibold text-blue-800 tabular-nums whitespace-nowrap"
            >
              {calendarLabel}
            </span>
          </div>

          <Button id="btn-open-history" variant="outline" size="sm" onClick={onOpenHistory}>
            <History className="h-3.5 w-3.5" />
            <span>{t('historyBtn')}</span>
          </Button>

          <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600">
            <Globe className="h-3.5 w-3.5 text-slate-400" />
            <select
              id="lang-select"
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as AppLang)}
              className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none cursor-pointer"
            >
              <option value="ja">日本語</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>
      </div>
    </header>
  );
}
