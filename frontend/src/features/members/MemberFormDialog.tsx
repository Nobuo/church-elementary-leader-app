import { useEffect, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  formatUnavailablePeriodLabel,
  monthToDateRange,
} from '@/features/members/unavailability-format';
import type {
  Gender,
  GradeGroup,
  MemberDto,
  MemberFormInput,
  MemberLanguage,
  MemberType,
  MemberUnavailabilityDto,
} from '@/types/api';

interface MemberFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: MemberDto | null;
  allMembers: MemberDto[];
  onSubmit: (data: MemberFormInput, existingId?: string) => Promise<void>;
}

export function MemberFormDialog({
  open,
  onOpenChange,
  member,
  allMembers,
  onSubmit,
}: MemberFormDialogProps) {
  const { lang, t } = useI18n();

  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [gender, setGender] = useState<Gender>('MALE');
  const [language, setLanguage] = useState<MemberLanguage>('JAPANESE');
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>('LOWER');
  const [memberType, setMemberType] = useState<MemberType>('PARENT_SINGLE');
  const [sameGenderOnly, setSameGenderOnly] = useState(false);
  const [excludeFromAutoAssign, setExcludeFromAutoAssign] = useState(false);
  const [spouseId, setSpouseId] = useState('');
  const [allDates, setAllDates] = useState(true);
  const [dates, setDates] = useState<string[]>([]);
  const [dateInput, setDateInput] = useState('');
  const [unavailablePeriods, setUnavailablePeriods] = useState<MemberUnavailabilityDto[]>([]);
  const [unavailableWeeks, setUnavailableWeeks] = useState<number[]>([]);
  const [unavailMonth, setUnavailMonth] = useState('');
  const [unavailStart, setUnavailStart] = useState('');
  const [unavailEnd, setUnavailEnd] = useState('');
  const [unavailReason, setUnavailReason] = useState('');
  const [unavailError, setUnavailError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(member?.name ?? '');
    setNotes(member?.notes ?? '');
    setGender(member?.gender ?? 'MALE');
    setLanguage(member?.language ?? 'JAPANESE');
    setGradeGroup(member?.gradeGroup ?? 'LOWER');
    setMemberType(member?.memberType ?? 'PARENT_SINGLE');
    setSameGenderOnly(member?.sameGenderOnly ?? false);
    setExcludeFromAutoAssign(member?.excludeFromAutoAssign ?? false);
    setSpouseId(member?.spouseId ?? '');
    if (member?.availableDates && member.availableDates.length > 0) {
      setAllDates(false);
      setDates([...member.availableDates].sort());
    } else {
      setAllDates(true);
      setDates([]);
    }
    setUnavailablePeriods(
      (member?.unavailablePeriods ?? []).map((p) => ({
        id: p.id,
        startDate: p.startDate,
        endDate: p.endDate,
        reason: p.reason,
      })),
    );
    setUnavailableWeeks([...(member?.unavailableWeeks ?? [])].sort((a, b) => a - b));
    setDateInput('');
    setUnavailMonth('');
    setUnavailStart('');
    setUnavailEnd('');
    setUnavailReason('');
    setUnavailError('');
  }, [open, member]);

  const spouseCandidates = allMembers.filter(
    (m) =>
      m.id !== member?.id &&
      m.isActive &&
      m.memberType === 'PARENT_COUPLE' &&
      (!m.spouseId || m.id === member?.spouseId),
  );

  const handleAddDate = () => {
    if (!dateInput || dates.includes(dateInput)) return;
    setDates((prev) => [...prev, dateInput].sort());
    setDateInput('');
  };

  const handleRemoveDate = (target: string) => {
    setDates((prev) => prev.filter((d) => d !== target));
  };

  const handleAddUnavailableMonth = () => {
    setUnavailError('');
    if (!unavailMonth) return;
    const range = monthToDateRange(unavailMonth);
    if (!range) return;
    const next: MemberUnavailabilityDto = {
      startDate: range.startDate,
      endDate: range.endDate,
      reason: unavailReason.trim(),
    };
    setUnavailablePeriods((prev) =>
      [...prev, next].sort((a, b) => a.startDate.localeCompare(b.startDate)),
    );
    setUnavailMonth('');
    setUnavailReason('');
  };

  const handleAddUnavailableRange = () => {
    setUnavailError('');
    if (!unavailStart) return;
    const endDate = unavailEnd || unavailStart;
    if (unavailStart > endDate) {
      setUnavailError(t('unavailableInvalidRange'));
      return;
    }
    const next: MemberUnavailabilityDto = {
      startDate: unavailStart,
      endDate,
      reason: unavailReason.trim(),
    };
    setUnavailablePeriods((prev) =>
      [...prev, next].sort((a, b) => a.startDate.localeCompare(b.startDate)),
    );
    setUnavailStart('');
    setUnavailEnd('');
    setUnavailReason('');
  };

  const handleRemoveUnavailable = (index: number) => {
    setUnavailablePeriods((prev) => prev.filter((_, i) => i !== index));
  };

  const handleToggleUnavailableWeek = (week: number) => {
    setUnavailableWeeks((prev) =>
      prev.includes(week) ? prev.filter((w) => w !== week) : [...prev, week].sort((a, b) => a - b),
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload: MemberFormInput = {
        name: name.trim(),
        notes,
        gender,
        language,
        gradeGroup,
        memberType,
        sameGenderOnly,
        excludeFromAutoAssign,
        spouseId: memberType === 'PARENT_COUPLE' && spouseId ? spouseId : null,
        availableDates: allDates || dates.length === 0 ? null : dates,
        unavailablePeriods,
        unavailableWeeks,
      };
      await onSubmit(payload, member?.id);
    } finally {
      setSubmitting(false);
    }
  };

  const fieldClass =
    'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20';

  return (
    <Dialog
      id="member-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={member ? t('editMember') : t('addMember')}
      titleId="form-title"
      closeLabel={t('close')}
      maxWidthClass="max-w-lg"
    >
      <form id="member-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="form-name" className="mb-1 block text-xs font-semibold text-slate-700">
            {t('name')}
          </label>
          <input
            id="form-name"
            type="text"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="form-gender"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              {t('gender')}
            </label>
            <select
              id="form-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value as Gender)}
              className={fieldClass}
            >
              <option value="MALE">{t('male')}</option>
              <option value="FEMALE">{t('female')}</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="form-language"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              {t('language')}
            </label>
            <select
              id="form-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as MemberLanguage)}
              className={fieldClass}
            >
              <option value="JAPANESE">{t('japanese')}</option>
              <option value="ENGLISH">{t('english')}</option>
              <option value="BOTH">{t('both')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="form-grade" className="mb-1 block text-xs font-semibold text-slate-700">
              {t('gradeGroup')}
            </label>
            <select
              id="form-grade"
              value={gradeGroup}
              onChange={(e) => setGradeGroup(e.target.value as GradeGroup)}
              className={fieldClass}
            >
              <option value="LOWER">{t('lower')}</option>
              <option value="UPPER">{t('upper')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="form-type" className="mb-1 block text-xs font-semibold text-slate-700">
              {t('memberType')}
            </label>
            <select
              id="form-type"
              value={memberType}
              onChange={(e) => {
                const nextType = e.target.value as MemberType;
                setMemberType(nextType);
                if (nextType !== 'PARENT_COUPLE') setSpouseId('');
              }}
              className={fieldClass}
            >
              <option value="PARENT_COUPLE">{t('parentCouple')}</option>
              <option value="PARENT_SINGLE">{t('parentSingle')}</option>
              <option value="HELPER">{t('helper')}</option>
            </select>
          </div>
        </div>

        {memberType === 'PARENT_COUPLE' && (
          <div id="spouse-group">
            <label
              htmlFor="form-spouse"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              {t('spouse')}
            </label>
            <select
              id="form-spouse"
              value={spouseId}
              onChange={(e) => setSpouseId(e.target.value)}
              className={fieldClass}
            >
              <option value="">{t('none')}</option>
              {spouseCandidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
            <input
              id="form-same-gender"
              type="checkbox"
              checked={sameGenderOnly}
              onChange={(e) => setSameGenderOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>{t('sameGenderOnly')}</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
            <input
              id="form-exclude-auto-assign"
              type="checkbox"
              checked={excludeFromAutoAssign}
              onChange={(e) => setExcludeFromAutoAssign(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>{t('excludeFromAutoAssign')}</span>
          </label>
        </div>

        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">{t('availableDates')}</span>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                id="form-all-dates"
                type="checkbox"
                checked={allDates}
                onChange={(e) => setAllDates(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>{t('allDatesAvailable')}</span>
            </label>
          </div>

          {!allDates && (
            <div id="dates-picker" className="space-y-2 pt-1">
              <div className="flex items-center gap-2">
                <input
                  id="form-date-input"
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  className={fieldClass}
                />
                <Button id="btn-add-date" variant="outline" size="sm" onClick={handleAddDate}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('addDate')}</span>
                </Button>
              </div>
              {dates.length > 0 && (
                <ul id="dates-list" className="flex flex-wrap gap-1.5">
                  {dates.map((d) => (
                    <li
                      key={d}
                      data-date={d}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                    >
                      <span>{d}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDate(d)}
                        aria-label={`Remove ${d}`}
                        className="rounded p-0.5 text-slate-400 hover:bg-red-100 hover:text-red-600 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <div>
            <div className="text-xs font-semibold text-slate-700">{t('unavailableWeeks')}</div>
            <p className="text-[11px] text-slate-500">{t('unavailableWeeksHint')}</p>
          </div>
          <div id="unavail-weeks-picker" className="flex flex-wrap gap-2 pt-0.5">
            {([1, 2, 3, 4, 5] as const).map((week) => {
              const checked = unavailableWeeks.includes(week);
              const labelKey = `nthSunday${week}` as const;
              return (
                <label
                  key={week}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer select-none',
                    checked
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  <input
                    id={`form-unavail-week-${week}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleUnavailableWeek(week)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>{t(labelKey)}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200 p-3">
          <div>
            <div className="text-xs font-semibold text-slate-700">{t('unavailablePeriods')}</div>
            <p className="text-[11px] text-slate-500">{t('unavailablePeriodsHint')}</p>
          </div>

          <input
            id="form-unavail-reason"
            type="text"
            maxLength={200}
            value={unavailReason}
            onChange={(e) => setUnavailReason(e.target.value)}
            placeholder={t('unavailableReasonPlaceholder')}
            className={fieldClass}
          />

          <div className="space-y-2">
            <div className="text-[11px] font-medium text-slate-600">
              {t('unavailableMonthLabel')}
            </div>
            <div className="flex items-center gap-2">
              <input
                id="form-unavail-month"
                type="month"
                value={unavailMonth}
                onChange={(e) => setUnavailMonth(e.target.value)}
                className={fieldClass}
              />
              <Button
                id="btn-add-unavail-month"
                variant="outline"
                size="sm"
                onClick={handleAddUnavailableMonth}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addUnavailableMonth')}</span>
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-medium text-slate-600">
              {t('unavailableRangeLabel')}
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <input
                id="form-unavail-start"
                type="date"
                value={unavailStart}
                onChange={(e) => setUnavailStart(e.target.value)}
                className={fieldClass}
              />
              <span className="text-xs text-slate-400">~</span>
              <input
                id="form-unavail-end"
                type="date"
                value={unavailEnd}
                onChange={(e) => setUnavailEnd(e.target.value)}
                className={fieldClass}
              />
              <Button
                id="btn-add-unavail-range"
                variant="outline"
                size="sm"
                onClick={handleAddUnavailableRange}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addUnavailableRange')}</span>
              </Button>
            </div>
          </div>

          {unavailError && <p className="text-xs text-red-600">{unavailError}</p>}

          {unavailablePeriods.length > 0 && (
            <ul id="unavail-list" className="flex flex-wrap gap-1.5 pt-1">
              {unavailablePeriods.map((p, idx) => (
                <li
                  key={p.id ?? `${p.startDate}-${p.endDate}-${idx}`}
                  data-start-date={p.startDate}
                  data-end-date={p.endDate}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900"
                >
                  <span>{formatUnavailablePeriodLabel(p, lang)}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveUnavailable(idx)}
                    aria-label={`Remove ${p.startDate}`}
                    className="rounded p-0.5 text-amber-600 hover:bg-red-100 hover:text-red-600 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <label htmlFor="form-notes" className="mb-1 block text-xs font-semibold text-slate-700">
            {t('notes')}
          </label>
          <textarea
            id="form-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
          <Button id="btn-cancel-member" variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
