import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Star, AlertTriangle, StickyNote } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatSundayLabel } from '@/lib/date';
import { cn } from '@/lib/utils';
import { groupAssignmentCandidates } from '@/features/assignments/candidate-groups';
import type { AssignmentCandidateDto } from '@/types/api';

export interface CandidatePickerRequest {
  mode: 'replace' | 'assign';
  date: string;
  assignmentId: string | null;
  scheduleId: string;
  groupNumber: number;
  oldMemberId?: string;
  oldMemberName?: string;
  excludeIds: string[];
  partnerIds: string[];
  role: string;
}

interface CandidatePickerDialogProps {
  request: CandidatePickerRequest | null;
  onClose: () => void;
  onConfirm: (request: CandidatePickerRequest, selectedMemberId: string) => Promise<void>;
}

export function CandidatePickerDialog({
  request,
  onClose,
  onConfirm,
}: CandidatePickerDialogProps) {
  const { lang, t } = useI18n();

  const [candidates, setCandidates] = useState<AssignmentCandidateDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [includeNonRecommended, setIncludeNonRecommended] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadCandidates = useCallback(
    async (req: CandidatePickerRequest, includeNonRec: boolean) => {
      setLoading(true);
      try {
        const list = await api.getCandidates({
          date: req.date,
          excludeIds: req.excludeIds,
          partnerIds: req.partnerIds,
          role: req.role,
          includeNonRecommended: includeNonRec,
        });
        setCandidates(list);
      } catch {
        setCandidates([]);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!request) return;
    setIncludeNonRecommended(false);
    setSearch('');
    setSelectedId('');
    void loadCandidates(request, false);
  }, [request, loadCandidates]);

  const handleToggleAssist = (checked: boolean) => {
    setIncludeNonRecommended(checked);
    if (request) {
      void loadCandidates(request, checked);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((c) => c.name.toLowerCase().includes(q));
  }, [candidates, search]);

  const candidateGroups = useMemo(() => groupAssignmentCandidates(filtered), [filtered]);

  const selectedCandidate = candidates.find((c) => c.id === selectedId) ?? null;

  const title = request
    ? request.mode === 'replace'
      ? t('replaceTitle', {
          date: formatSundayLabel(request.date, lang),
          name: request.oldMemberName ?? '',
        })
      : t('assignTitle', { date: formatSundayLabel(request.date, lang) })
    : '';

  const handleConfirm = async () => {
    if (!request || !selectedId) return;
    setSubmitting(true);
    try {
      await onConfirm(request, selectedId);
    } finally {
      setSubmitting(false);
    }
  };

  const renderGroup = (label: string, items: AssignmentCandidateDto[], showManualTag: boolean) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="text-xs font-semibold tracking-wide text-slate-500">{label}</div>
        <div className="space-y-1.5">
          {items.map((c) => {
            const isSelected = c.id === selectedId;
            return (
              <button
                key={c.id}
                type="button"
                data-candidate-id={c.id}
                onClick={() => setSelectedId(c.id)}
                className={cn(
                  'candidate-option flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-all cursor-pointer',
                  isSelected
                    ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500'
                    : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {c.recommended ? (
                    <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  )}
                  <span className="truncate font-medium text-slate-900">{c.name}</span>
                  {showManualTag && c.excludeFromAutoAssign && (
                    <Badge variant="amber">{t('manualOnly')}</Badge>
                  )}
                  {c.notes && <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                </div>
                <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums">
                  {c.count}
                  {t('times')}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <Dialog
      id="candidate-dialog"
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      maxWidthClass="max-w-md"
      closeLabel={t('close')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            id="btn-confirm-candidate"
            variant="primary"
            disabled={!selectedId || submitting}
            onClick={handleConfirm}
          >
            {t('confirm')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchCandidatesPlaceholder')}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
          <input
            id="candidate-disable-assist"
            type="checkbox"
            checked={includeNonRecommended}
            onChange={(e) => handleToggleAssist(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span>{t('disableInputAssist')}</span>
        </label>

        <div className="max-h-72 space-y-3 overflow-y-auto pr-0.5">
          {loading ? (
            <p className="py-6 text-center text-sm text-slate-500">{t('loading')}</p>
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">{t('noCandidates')}</p>
          ) : (
            candidateGroups.map((group) => {
              const label =
                group.key === 'regular'
                  ? `★ ${t('candidateRecommended')}`
                  : group.key === 'manualOnly'
                    ? t('candidateManualOnly')
                    : `⚠ ${t('candidateNonRecommended')}`;
              return (
                <div key={group.key}>
                  {renderGroup(label, group.candidates, group.key !== 'regular')}
                </div>
              );
            })
          )}
        </div>

        {selectedCandidate?.notes && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <div className="mb-1 font-semibold">{t('memberNote')}</div>
            <div className="whitespace-pre-wrap">{selectedCandidate.notes}</div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
