import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

interface LineExportDialogProps {
  open: boolean;
  text: string;
  onOpenChange: (open: boolean) => void;
}

export function LineExportDialog({ open, text, onOpenChange }: LineExportDialogProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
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

  return (
    <Dialog
      id="line-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={t('exportLine')}
      maxWidthClass="max-w-lg"
      closeLabel={t('close')}
      footer={
        <>
          <Button id="btn-close-line" variant="outline" onClick={() => onOpenChange(false)}>
            {t('close')}
          </Button>
          <Button id="btn-copy-line" variant="primary" onClick={handleCopy}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? t('copied') : t('copy')}</span>
          </Button>
        </>
      }
    >
      <textarea
        id="line-text"
        readOnly
        rows={16}
        value={text}
        className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-800 focus:outline-none"
      />
    </Dialog>
  );
}
