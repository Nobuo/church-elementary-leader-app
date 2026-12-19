import { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { HistoryEntryDto } from '@/types/api';

interface HistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestored: () => void;
}

export function HistoryDialog({ open, onOpenChange, onRestored }: HistoryDialogProps) {
  const { lang, t, formatHistoryAction } = useI18n();
  const { toast } = useToast();
  const { confirm } = useConfirm();

  const [entries, setEntries] = useState<HistoryEntryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listHistory(50);
      setEntries(data.entries ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadHistory();
    }
  }, [open, loadHistory]);

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const handleRestore = async (entry: HistoryEntryDto) => {
    const actionLabel = formatHistoryAction(entry.action);
    const accepted = await confirm({
      title: t('historyRestore'),
      message: t('historyRestoreConfirm', { id: entry.id, action: actionLabel }),
      confirmLabel: t('historyRestore'),
    });
    if (!accepted) return;

    try {
      const res = await api.restoreHistory(entry.id);
      toast(
        t('historyRestored', { id: res.restoredId, backupId: res.backupId }),
        'success',
      );
      await loadHistory();
      onRestored();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Restore failed', 'error');
    }
  };

  return (
    <Dialog
      id="history-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={t('historyTitle')}
      titleId="history-title"
      description={t('historyDesc')}
      descriptionId="history-desc"
      maxWidthClass="max-w-2xl"
      closeLabel={t('close')}
      footer={
        <Button id="btn-close-history" variant="outline" onClick={() => onOpenChange(false)}>
          {t('close')}
        </Button>
      }
    >
      <div id="history-list" className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {loading ? (
          <p className="p-6 text-center text-sm text-slate-500">{t('loading')}</p>
        ) : error ? (
          <p className="p-6 text-center text-sm text-red-600">{error}</p>
        ) : entries.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">{t('historyEmpty')}</p>
        ) : (
          entries.map((entry) => {
            const actionLabel = formatHistoryAction(entry.action);
            const summaryText =
              lang === 'ja'
                ? `メンバー ${entry.summary.members}名 / 日程 ${entry.summary.schedules}日 / 割当 ${entry.summary.assignments}件`
                : `Members: ${entry.summary.members} / Schedules: ${entry.summary.schedules} / Assignments: ${entry.summary.assignments}`;

            return (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm text-slate-900">
                    <strong className="font-semibold">#{entry.id}</strong>
                    <span>{actionLabel}</span>
                    <Badge variant={entry.source === 'mcp' ? 'purple' : 'blue'}>
                      {entry.source === 'mcp' ? 'iPhone' : 'Web'}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {formatDate(entry.createdAt)} — {summaryText}
                  </div>
                </div>
                <Button variant="outline" size="xs" onClick={() => handleRestore(entry)}>
                  <RotateCcw className="h-3 w-3" />
                  <span>{t('historyRestore')}</span>
                </Button>
              </div>
            );
          })
        )}
      </div>
    </Dialog>
  );
}
