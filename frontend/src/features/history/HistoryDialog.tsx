import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { HistoryDiffView } from '@/features/history/HistoryDiffView';
import type { HistoryDetailDto, HistoryEntryDto } from '@/types/api';

interface HistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestored: () => void;
}

interface DetailState {
  loading: boolean;
  data?: HistoryDetailDto;
  error?: string;
}

export function HistoryDialog({ open, onOpenChange, onRestored }: HistoryDialogProps) {
  const { lang, t, formatHistoryAction } = useI18n();
  const { toast } = useToast();
  const { confirm } = useConfirm();

  const [entries, setEntries] = useState<HistoryEntryDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailsById, setDetailsById] = useState<Record<number, DetailState>>({});

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDetailsById({});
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

  const loadDetail = useCallback(async (id: number) => {
    setDetailsById((prev) => {
      if (prev[id]?.loading || prev[id]?.data) return prev;
      return { ...prev, [id]: { loading: true } };
    });

    try {
      const detail = await api.getHistoryDetail(id);
      setDetailsById((prev) => ({
        ...prev,
        [id]: { loading: false, data: detail },
      }));
    } catch (err) {
      setDetailsById((prev) => ({
        ...prev,
        [id]: {
          loading: false,
          error: err instanceof Error ? err.message : 'Failed to load detail',
        },
      }));
    }
  }, []);

  const handleToggle = (id: number, isOpen: boolean) => {
    if (isOpen && !detailsById[id]?.data && !detailsById[id]?.loading) {
      void loadDetail(id);
    }
  };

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
      toast(t('historyRestored', { id: res.restoredId, backupId: res.backupId }), 'success');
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
      <div
        id="history-list"
        className="divide-y divide-slate-100 rounded-lg border border-slate-200"
      >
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
            const detailState = detailsById[entry.id];

            return (
              <div
                key={entry.id}
                data-history-entry-id={entry.id}
                className="px-4 py-3 hover:bg-slate-50/70"
              >
                <div className="flex items-start justify-between gap-3">
                  <details
                    className="group min-w-0 flex-1"
                    onToggle={(e) => handleToggle(entry.id, e.currentTarget.open)}
                  >
                    <summary className="flex cursor-pointer list-none items-start gap-2 select-none [&::-webkit-details-marker]:hidden">
                      <ChevronRight
                        className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 group-open:rotate-90 motion-safe:transition-transform"
                        aria-hidden="true"
                      />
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
                    </summary>

                    <div
                      data-history-detail={entry.id}
                      className="mt-3 ml-6 rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs"
                    >
                      {detailState?.loading || !detailState ? (
                        <p className="text-slate-500">{t('loading')}</p>
                      ) : detailState.error ? (
                        <p className="text-red-600">{t('historyDetailError')}</p>
                      ) : detailState.data ? (
                        <HistoryDiffView diff={detailState.data.diff} />
                      ) : null}
                    </div>
                  </details>

                  <Button
                    variant="outline"
                    size="xs"
                    className="shrink-0"
                    onClick={() => handleRestore(entry)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t('historyRestore')}</span>
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </Dialog>
  );
}
