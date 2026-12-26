import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { LineExportLang, LineExportRange, LineExportResultDto } from '@/types/api';

interface LineExportDialogProps {
  open: boolean;
  year: number;
  month: number;
  onOpenChange: (open: boolean) => void;
}

const FORMAT_OPTIONS: {
  value: LineExportLang;
  id: string;
  labelKey: 'lineFormatBoth' | 'lineFormatJa' | 'lineFormatEn';
}[] = [
  { value: 'both', id: 'btn-line-lang-both', labelKey: 'lineFormatBoth' },
  { value: 'ja', id: 'btn-line-lang-ja', labelKey: 'lineFormatJa' },
  { value: 'en', id: 'btn-line-lang-en', labelKey: 'lineFormatEn' },
];

const RANGE_OPTIONS: {
  value: LineExportRange;
  id: string;
  labelKey: 'lineRange1m' | 'lineRange3m' | 'lineRange6m' | 'lineRangeAllFuture';
}[] = [
  { value: '1m', id: 'btn-line-range-1m', labelKey: 'lineRange1m' },
  { value: '3m', id: 'btn-line-range-3m', labelKey: 'lineRange3m' },
  { value: '6m', id: 'btn-line-range-6m', labelKey: 'lineRange6m' },
  { value: 'all_future', id: 'btn-line-range-all-future', labelKey: 'lineRangeAllFuture' },
];

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export function LineExportDialog({ open, year, month, onOpenChange }: LineExportDialogProps) {
  const { lang, t } = useI18n();
  const [startYear, setStartYear] = useState(year);
  const [startMonth, setStartMonth] = useState(month);
  const [range, setRange] = useState<LineExportRange>('1m');
  const [format, setFormat] = useState<LineExportLang>('both');
  const [meta, setMeta] = useState<Omit<LineExportResultDto, 'text'> | null>(null);
  const [generatedText, setGeneratedText] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Sync defaults whenever dialog opens or stays closed with updated page year/month
  useEffect(() => {
    if (!open) {
      setStartYear(year);
      setStartMonth(month);
      setRange('1m');
      setFormat('both');
      setCopied(false);
      setErrorMessage(null);
      setMeta(null);
    }
  }, [open, year, month]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    setCopied(false);

    void api
      .exportLineText(startYear, startMonth, format, range)
      .then((res) => {
        if (cancelled) return;
        setGeneratedText(res.text);
        setDraft(res.text);
        setMeta({
          startYear: res.startYear,
          startMonth: res.startMonth,
          endYear: res.endYear,
          endMonth: res.endMonth,
          monthCount: res.monthCount,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Unknown error';
        setErrorMessage(message);
        setGeneratedText('');
        setDraft('');
        setMeta(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, startYear, startMonth, format, range]);

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const minY = Math.min(year, startYear, currentYear) - 1;
    const maxY = Math.max(year, startYear, currentYear) + 2;
    const list: number[] = [];
    for (let y = minY; y <= maxY; y++) list.push(y);
    return list;
  }, [year, startYear]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
    } catch {
      // Fallback for non-HTTPS local contexts
      const el = document.getElementById('line-text') as HTMLTextAreaElement | null;
      if (el) {
        el.select();
        document.execCommand('copy');
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const renderRangeSummary = () => {
    if (loading || errorMessage || !meta) return null;
    if (meta.monthCount === 0) {
      return (
        <div
          id="line-range-summary"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800"
        >
          {t('lineRangeEmpty')}
        </div>
      );
    }
    let summaryText: string;
    if (meta.startYear === meta.endYear && meta.startMonth === meta.endMonth) {
      summaryText = t('lineRangeSummarySingle', {
        year: meta.startYear,
        month: meta.startMonth,
      });
    } else if (meta.startYear === meta.endYear) {
      summaryText = t('lineRangeSummarySameYear', {
        year: meta.startYear,
        startMonth: meta.startMonth,
        endMonth: meta.endMonth,
        count: meta.monthCount,
      });
    } else {
      summaryText = t('lineRangeSummaryCrossYear', {
        startYear: meta.startYear,
        startMonth: meta.startMonth,
        endYear: meta.endYear,
        endMonth: meta.endMonth,
        count: meta.monthCount,
      });
    }
    return (
      <div id="line-range-summary" className="text-xs font-medium text-slate-600">
        {summaryText}
      </div>
    );
  };

  const isEdited = draft !== generatedText;

  return (
    <Dialog
      id="line-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={t('exportLineTitle')}
      maxWidthClass="max-w-2xl"
      closeLabel={t('close')}
      footer={
        <>
          <Button id="btn-close-line" variant="outline" onClick={() => onOpenChange(false)}>
            {t('close')}
          </Button>
          <Button
            id="btn-copy-line"
            variant="primary"
            disabled={loading || !draft.trim()}
            onClick={handleCopy}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? t('copied') : t('copy')}</span>
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="flex items-center gap-1.5">
            <label htmlFor="line-start-year" className="text-xs font-medium text-slate-600">
              {t('lineStartMonth')}
            </label>
            <select
              id="line-start-year"
              value={startYear}
              onChange={(e) => setStartYear(Number(e.target.value))}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-blue-400 focus:outline-none"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {lang === 'ja' ? `${y}年` : String(y)}
                </option>
              ))}
            </select>
            <select
              id="line-start-month"
              value={startMonth}
              onChange={(e) => setStartMonth(Number(e.target.value))}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-blue-400 focus:outline-none"
            >
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {lang === 'ja' ? `${m}月` : String(m)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-600">{t('lineRange')}</span>
            <div
              id="line-range-toggle"
              className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-0.5"
              role="group"
              aria-label={t('lineRange')}
            >
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  id={opt.id}
                  type="button"
                  aria-pressed={range === opt.value}
                  onClick={() => setRange(opt.value)}
                  className={cn(
                    'rounded-md px-2 py-1 text-xs font-medium transition-all cursor-pointer',
                    range === opt.value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900',
                  )}
                >
                  {t(opt.labelKey)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            id="line-lang-toggle"
            className="inline-flex rounded-lg bg-slate-100 p-1"
            role="group"
            aria-label={t('language')}
          >
            {FORMAT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                id={opt.id}
                type="button"
                aria-pressed={format === opt.value}
                onClick={() => setFormat(opt.value)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                  format === opt.value
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>

          <Button
            id="btn-reset-line"
            variant="ghost"
            size="xs"
            disabled={loading || !isEdited}
            onClick={() => setDraft(generatedText)}
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t('lineReset')}</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">{t('lineEditHint')}</p>
          {renderRangeSummary()}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {t('lineLoadError', { message: errorMessage })}
          </div>
        )}

        <textarea
          id="line-text"
          rows={18}
          value={draft}
          disabled={loading}
          placeholder={loading ? t('loading') : undefined}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-blue-400 focus:ring-2 focus:ring-blue-100 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
        />
      </div>
    </Dialog>
  );
}
