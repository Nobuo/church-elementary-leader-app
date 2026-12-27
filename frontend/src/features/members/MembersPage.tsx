import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Plus, Download, Upload, Search, Pencil, UserX, UserCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { MemberFormDialog } from '@/features/members/MemberFormDialog';
import { formatUnavailableWeeksLabel } from '@/features/members/unavailability-format';
import { cn } from '@/lib/utils';
import type { MemberDto, MemberFormInput } from '@/types/api';

interface MembersPageProps {
  refreshSignal: number;
}

type QuickFilter = 'ALL' | 'LOWER' | 'UPPER' | 'BOTH';

export function MembersPage({ refreshSignal }: MembersPageProps) {
  const { lang, t } = useI18n();
  const { toast } = useToast();
  const { confirm } = useConfirm();

  const [members, setMembers] = useState<MemberDto[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ALL');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<MemberDto | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const loadMembers = useCallback(async () => {
    try {
      const data = await api.listMembers(!showInactive);
      setMembers(data);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load members', 'error');
    }
  }, [showInactive, toast]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers, refreshSignal]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.name);
    return map;
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (quickFilter === 'LOWER' && m.gradeGroup !== 'LOWER') return false;
      if (quickFilter === 'UPPER' && m.gradeGroup !== 'UPPER') return false;
      if (quickFilter === 'BOTH' && m.language !== 'BOTH') return false;
      if (q) {
        const hay = `${m.name} ${m.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, searchQuery, quickFilter]);

  const handleSave = async (data: MemberFormInput, existingId?: string) => {
    try {
      if (existingId) {
        await api.updateMember(existingId, data);
      } else {
        await api.createMember(data);
      }
      setDialogOpen(false);
      toast(t('savedToast'), 'success');
      await loadMembers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleDeactivate = async (member: MemberDto) => {
    const accepted = await confirm({
      title: t('deactivate'),
      message: t('deactivateConfirm', { name: member.name }),
      confirmLabel: t('deactivate'),
      destructive: true,
    });
    if (!accepted) return;
    try {
      await api.deactivateMember(member.id);
      toast(t('updatedToast'), 'success');
      await loadMembers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to deactivate', 'error');
    }
  };

  const handleReactivate = async (member: MemberDto) => {
    try {
      await api.reactivateMember(member.id);
      toast(t('updatedToast'), 'success');
      await loadMembers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to reactivate', 'error');
    }
  };

  const handleCsvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = await api.importMembersCsv(text);
      let msg = `${t('importCreated')}: ${result.created}, ${t('importUpdated')}: ${result.updated}`;
      if (result.errors.length > 0) {
        msg += `\n${result.errors.map((err) => `Row ${err.row}: ${err.message}`).join('\n')}`;
        toast(msg, 'error');
      } else {
        toast(msg, 'success');
      }
      await loadMembers();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'CSV import failed', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const genderLabel = (g: MemberDto['gender']) => (g === 'MALE' ? t('male') : t('female'));
  const langLabel = (l: MemberDto['language']) =>
    l === 'JAPANESE' ? t('japanese') : l === 'ENGLISH' ? t('english') : t('both');
  const gradeLabel = (g: MemberDto['gradeGroup']) => (g === 'LOWER' ? t('lower') : t('upper'));
  const typeLabel = (mt: MemberDto['memberType']) =>
    mt === 'PARENT_COUPLE'
      ? t('parentCouple')
      : mt === 'PARENT_SINGLE'
        ? t('parentSingle')
        : t('helper');

  const filterChips: { id: QuickFilter; label: string }[] = [
    { id: 'ALL', label: t('filterAll') },
    { id: 'LOWER', label: t('lower') },
    { id: 'UPPER', label: t('upper') },
    { id: 'BOTH', label: t('both') },
  ];

  return (
    <section id="page-members" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 id="members-title" className="text-lg font-bold text-slate-900">
            {t('membersTitle')}
          </h2>
          <Badge variant="slate">{t('membersCount', { count: members.length })}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            id="btn-export-members-csv"
            variant="outline"
            size="sm"
            onClick={() => window.open(`/api/members/export/csv?lang=${lang}`)}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('exportMembersCsv')}</span>
          </Button>
          <Button
            id="btn-import-members-csv"
            variant="outline"
            size="sm"
            onClick={() => csvInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{t('importMembersCsv')}</span>
          </Button>
          <input
            ref={csvInputRef}
            id="csv-file-input"
            type="file"
            accept=".csv"
            className="hidden"
            onChange={handleCsvFileChange}
          />
          <Button
            id="btn-add-member"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingMember(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            <span>{t('add')}</span>
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchMembersPlaceholder')}
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {filterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setQuickFilter(chip.id)}
                className={cn(
                  'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  quickFilter === chip.id
                    ? 'border-blue-200 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100',
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <label className="ml-auto inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
            <input
              id="show-inactive"
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span id="label-show-inactive">{t('showInactive')}</span>
          </label>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="members-title"
          className="responsive-table-wrapper"
        >
          <table id="members-table" className="stack-on-narrow w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-500">
                <th id="th-name" className="px-4 py-2.5">
                  {t('name')}
                </th>
                <th id="th-attributes" className="px-4 py-2.5">
                  {t('attributes')}
                </th>
                <th id="th-constraints" className="px-4 py-2.5">
                  {t('constraintsAndSpouse')}
                </th>
                <th id="th-available-dates" className="px-4 py-2.5">
                  {t('availableDates')}
                </th>
                <th id="th-status" className="px-4 py-2.5">
                  {t('status')}
                </th>
                <th id="th-actions" className="px-4 py-2.5 text-right">
                  {t('actions')}
                </th>
              </tr>
            </thead>
            <tbody id="members-body" className="divide-y divide-slate-100">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                    {members.length === 0 ? t('membersEmpty') : t('membersFilterEmpty')}
                  </td>
                </tr>
              ) : (
                filteredMembers.map((m) => {
                  const spouseName = m.spouseId ? memberNameById.get(m.spouseId) : null;
                  const datesLabel = m.availableDates
                    ? `${m.availableDates.length}${t('days')}`
                    : t('allDays');

                  return (
                    <tr key={m.id} className="transition-colors hover:bg-slate-50/80">
                      <td data-label={t('name')} className="px-4 py-3 align-middle">
                        <div className="font-semibold text-slate-900">{m.name}</div>
                        {m.notes && (
                          <div className="mt-0.5 max-w-xs whitespace-pre-wrap text-xs text-slate-500">
                            {m.notes}
                          </div>
                        )}
                      </td>

                      <td data-label={t('attributes')} className="px-4 py-3 align-middle">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant={m.gradeGroup === 'UPPER' ? 'blue' : 'slate'}>
                            {gradeLabel(m.gradeGroup)}
                          </Badge>
                          <Badge
                            variant={
                              m.language === 'BOTH'
                                ? 'purple'
                                : m.language === 'ENGLISH'
                                  ? 'blue'
                                  : 'slate'
                            }
                          >
                            {langLabel(m.language)}
                          </Badge>
                          <Badge variant="slate">{genderLabel(m.gender)}</Badge>
                          <Badge variant="slate">{typeLabel(m.memberType)}</Badge>
                        </div>
                      </td>

                      <td data-label={t('constraintsAndSpouse')} className="px-4 py-3 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                          {m.sameGenderOnly && <Badge variant="amber">{t('sameGenderOnly')}</Badge>}
                          {spouseName && (
                            <span>
                              {t('spouse')}:{' '}
                              <strong className="font-medium text-slate-800">{spouseName}</strong>
                            </span>
                          )}
                          {!m.sameGenderOnly && !spouseName && (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </td>

                      <td
                        data-label={t('availableDates')}
                        className="px-4 py-3 align-middle text-xs text-slate-700"
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          {m.availableDates ? (
                            <Badge variant="slate">{datesLabel}</Badge>
                          ) : (
                            <span>{datesLabel}</span>
                          )}
                          {m.unavailableWeeks && m.unavailableWeeks.length > 0 && (
                            <Badge variant="amber">
                              {formatUnavailableWeeksLabel(m.unavailableWeeks, lang)}
                            </Badge>
                          )}
                          {m.unavailablePeriods && m.unavailablePeriods.length > 0 && (
                            <Badge variant="orange">
                              {t('unavailablePeriodsBadge', {
                                count: m.unavailablePeriods.length,
                              })}
                            </Badge>
                          )}
                        </div>
                      </td>

                      <td data-label={t('status')} className="px-4 py-3 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={m.isActive ? 'green' : 'red'}>
                            {m.isActive ? t('active') : t('inactive')}
                          </Badge>
                          {m.excludeFromAutoAssign && (
                            <Badge variant="amber">{t('manualOnly')}</Badge>
                          )}
                        </div>
                      </td>

                      <td data-label={t('actions')} className="px-4 py-3 text-right align-middle">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              setEditingMember(m);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="h-3 w-3" />
                            <span>{t('edit')}</span>
                          </Button>
                          {m.isActive ? (
                            <Button
                              variant="destructiveOutline"
                              size="xs"
                              onClick={() => handleDeactivate(m)}
                            >
                              <UserX className="h-3 w-3" />
                              <span>{t('deactivate')}</span>
                            </Button>
                          ) : (
                            <Button variant="outline" size="xs" onClick={() => handleReactivate(m)}>
                              <UserCheck className="h-3 w-3" />
                              <span>{t('reactivate')}</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <MemberFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        member={editingMember}
        allMembers={members}
        onSubmit={handleSave}
      />
    </section>
  );
}
