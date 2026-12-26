import { useEffect, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { LineExportLang } from '@/types/api';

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

export function LineExportDialog({ open, year, month, onOpenChange }: LineExportDialogProps) {
  const { t } = useI18n();
  const [format, setFormat] = useState<LineExportLang>('both');
  const [generatedText, setGeneratedText] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setFormat('both');
      setErrorMessage(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    setCopied(false);

    void api
      .exportLineText(year, month, format)
      .then((res) => {
        if (cancelled) return;
        setGeneratedText(res.text);
        setDraft(res.text);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Unknown error';
        setErrorMessage(message);
        setGeneratedText('');
        setDraft('');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, year, month, format]);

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

  const isEdited = draft !== generatedText;

  return (
    <Dialog
      id="line-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={t('exportLineTitle', { year, month })}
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

        <p className="text-xs text-slate-500">{t('lineEditHint')}</p>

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
