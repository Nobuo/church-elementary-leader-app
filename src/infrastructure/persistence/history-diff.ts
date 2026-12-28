import type {
  AssignmentRow,
  MemberRow,
  MemberUnavailabilityRow,
  ScheduleRow,
  SnapshotPayload,
} from './history-service.js';

export interface HistoryAssignmentDiff {
  type: 'added' | 'removed' | 'changed';
  date: string;
  groupNumber: number;
  isSplitClass: boolean;
  splitType: string | null;
  beforeMembers: string[];
  afterMembers: string[];
  addedMembers: string[];
  removedMembers: string[];
}

export interface HistoryFieldChange {
  field: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

export interface HistoryScheduleDiff {
  type: 'added' | 'removed' | 'changed';
  date: string;
  changes: HistoryFieldChange[];
}

export interface HistoryMemberDiff {
  type: 'added' | 'removed' | 'changed';
  memberId: string;
  memberName: string;
  changes: HistoryFieldChange[];
}

export interface HistoryUnavailabilityDiff {
  type: 'added' | 'removed' | 'changed';
  memberId: string;
  memberName: string;
  before: { startDate: string; endDate: string; reason: string } | null;
  after: { startDate: string; endDate: string; reason: string } | null;
}

export interface HistoryDiff {
  assignments: HistoryAssignmentDiff[];
  schedules: HistoryScheduleDiff[];
  members: HistoryMemberDiff[];
  unavailabilities: HistoryUnavailabilityDiff[];
  totalChanges: number;
}

function normalizeOptionalText(val: string | null | undefined): string | null {
  if (val === null || val === undefined) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeJsonArray(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed
      .map((item) => String(item))
      .sort()
      .join(', ');
  } catch {
    return raw.trim() || null;
  }
}

function extractMemberIds(row: AssignmentRow): string[] {
  return [row.member_id_1, row.member_id_2, row.member_id_3, row.member_id_4].filter(
    (id): id is string => typeof id === 'string' && id.length > 0,
  );
}

function diffMembers(
  beforeMembers: MemberRow[],
  afterMembers: MemberRow[],
  memberNameById: Map<string, string>,
): HistoryMemberDiff[] {
  const beforeMap = new Map(beforeMembers.map((m) => [m.id, m]));
  const afterMap = new Map(afterMembers.map((m) => [m.id, m]));
  const allIds = new Set([...beforeMap.keys(), ...afterMap.keys()]);

  const resolveSpouse = (spouseId: string | null | undefined): string | null => {
    if (!spouseId) return null;
    return memberNameById.get(spouseId) ?? spouseId;
  };

  const diffs: HistoryMemberDiff[] = [];

  for (const id of allIds) {
    const b = beforeMap.get(id);
    const a = afterMap.get(id);

    if (!b && a) {
      diffs.push({
        type: 'added',
        memberId: id,
        memberName: a.name,
        changes: [],
      });
      continue;
    }

    if (b && !a) {
      diffs.push({
        type: 'removed',
        memberId: id,
        memberName: b.name,
        changes: [],
      });
      continue;
    }

    if (b && a) {
      const changes: HistoryFieldChange[] = [];
      const pushIfDiff = (
        field: string,
        bVal: string | number | boolean | null,
        aVal: string | number | boolean | null,
      ) => {
        if (bVal !== aVal) {
          changes.push({ field, before: bVal, after: aVal });
        }
      };

      pushIfDiff('name', b.name, a.name);
      pushIfDiff('gender', b.gender, a.gender);
      pushIfDiff('language', b.language, a.language);
      pushIfDiff('gradeGroup', b.grade_group, a.grade_group);
      pushIfDiff('memberType', b.member_type, a.member_type);
      pushIfDiff('sameGenderOnly', Boolean(b.same_gender_only), Boolean(a.same_gender_only));
      pushIfDiff('spouse', resolveSpouse(b.spouse_id), resolveSpouse(a.spouse_id));
      pushIfDiff('isActive', Boolean(b.is_active), Boolean(a.is_active));
      pushIfDiff(
        'excludeFromAutoAssign',
        Boolean(b.exclude_from_auto_assign ?? 0),
        Boolean(a.exclude_from_auto_assign ?? 0),
      );
      pushIfDiff(
        'availableDates',
        normalizeJsonArray(b.available_dates),
        normalizeJsonArray(a.available_dates),
      );
      pushIfDiff(
        'unavailableWeeks',
        normalizeJsonArray(b.unavailable_weeks),
        normalizeJsonArray(a.unavailable_weeks),
      );
      pushIfDiff('notes', normalizeOptionalText(b.notes), normalizeOptionalText(a.notes));

      if (changes.length > 0) {
        diffs.push({
          type: 'changed',
          memberId: id,
          memberName: a.name,
          changes,
        });
      }
    }
  }

  diffs.sort((x, y) => x.memberName.localeCompare(y.memberName));
  return diffs;
}

function diffUnavailabilities(
  beforeList: MemberUnavailabilityRow[] | undefined,
  afterList: MemberUnavailabilityRow[] | undefined,
  memberNameById: Map<string, string>,
): HistoryUnavailabilityDiff[] {
  // migration 016 以前のスナップショットは member_unavailabilities を持たないため、
  // 両方に配列がある場合のみ差分を算出して誤検出を防ぐ
  if (!Array.isArray(beforeList) || !Array.isArray(afterList)) {
    return [];
  }

  const beforeMap = new Map(beforeList.map((u) => [u.id, u]));
  const afterMap = new Map(afterList.map((u) => [u.id, u]));
  const allIds = new Set([...beforeMap.keys(), ...afterMap.keys()]);

  const diffs: HistoryUnavailabilityDiff[] = [];

  for (const id of allIds) {
    const b = beforeMap.get(id);
    const a = afterMap.get(id);

    if (!b && a) {
      diffs.push({
        type: 'added',
        memberId: a.member_id,
        memberName: memberNameById.get(a.member_id) ?? a.member_id,
        before: null,
        after: { startDate: a.start_date, endDate: a.end_date, reason: a.reason ?? '' },
      });
    } else if (b && !a) {
      diffs.push({
        type: 'removed',
        memberId: b.member_id,
        memberName: memberNameById.get(b.member_id) ?? b.member_id,
        before: { startDate: b.start_date, endDate: b.end_date, reason: b.reason ?? '' },
        after: null,
      });
    } else if (b && a) {
      if (
        b.start_date !== a.start_date ||
        b.end_date !== a.end_date ||
        (b.reason ?? '') !== (a.reason ?? '')
      ) {
        diffs.push({
          type: 'changed',
          memberId: a.member_id,
          memberName: memberNameById.get(a.member_id) ?? a.member_id,
          before: { startDate: b.start_date, endDate: b.end_date, reason: b.reason ?? '' },
          after: { startDate: a.start_date, endDate: a.end_date, reason: a.reason ?? '' },
        });
      }
    }
  }

  diffs.sort((x, y) => {
    const dateX = x.after?.startDate ?? x.before?.startDate ?? '';
    const dateY = y.after?.startDate ?? y.before?.startDate ?? '';
    return dateX.localeCompare(dateY) || x.memberName.localeCompare(y.memberName);
  });

  return diffs;
}

function diffSchedules(
  beforeSchedules: ScheduleRow[],
  afterSchedules: ScheduleRow[],
): HistoryScheduleDiff[] {
  const beforeByDate = new Map(beforeSchedules.map((s) => [s.date, s]));
  const afterByDate = new Map(afterSchedules.map((s) => [s.date, s]));
  const allDates = new Set([...beforeByDate.keys(), ...afterByDate.keys()]);

  const diffs: HistoryScheduleDiff[] = [];

  for (const date of allDates) {
    const b = beforeByDate.get(date);
    const a = afterByDate.get(date);

    if (!b && a) {
      diffs.push({ type: 'added', date, changes: [] });
      continue;
    }
    if (b && !a) {
      diffs.push({ type: 'removed', date, changes: [] });
      continue;
    }
    if (b && a) {
      const changes: HistoryFieldChange[] = [];
      const pushIfDiff = (
        field: string,
        bVal: string | number | boolean | null,
        aVal: string | number | boolean | null,
      ) => {
        if (bVal !== aVal) {
          changes.push({ field, before: bVal, after: aVal });
        }
      };

      const bSplit = Boolean(b.is_split_class ?? 0);
      const aSplit = Boolean(a.is_split_class ?? 0);

      pushIfDiff('isExcluded', Boolean(b.is_excluded ?? 0), Boolean(a.is_excluded ?? 0));
      pushIfDiff('isEvent', Boolean(b.is_event ?? 0), Boolean(a.is_event ?? 0));
      pushIfDiff('isEbt', Boolean(b.is_ebt ?? 0), Boolean(a.is_ebt ?? 0));
      pushIfDiff('isSplitClass', bSplit, aSplit);
      pushIfDiff(
        'splitType',
        bSplit ? (b.split_type ?? 'standard') : null,
        aSplit ? (a.split_type ?? 'standard') : null,
      );
      pushIfDiff('leaderCount', b.leader_count ?? 3, a.leader_count ?? 3);
      pushIfDiff(
        'eventNameJa',
        normalizeOptionalText(b.event_name_ja),
        normalizeOptionalText(a.event_name_ja),
      );
      pushIfDiff(
        'eventNameEn',
        normalizeOptionalText(b.event_name_en),
        normalizeOptionalText(a.event_name_en),
      );
      pushIfDiff('noteJa', normalizeOptionalText(b.note_ja), normalizeOptionalText(a.note_ja));
      pushIfDiff('noteEn', normalizeOptionalText(b.note_en), normalizeOptionalText(a.note_en));

      if (changes.length > 0) {
        diffs.push({ type: 'changed', date, changes });
      }
    }
  }

  diffs.sort((x, y) => x.date.localeCompare(y.date));
  return diffs;
}

function diffAssignments(
  before: SnapshotPayload,
  after: SnapshotPayload,
  memberNameById: Map<string, string>,
): HistoryAssignmentDiff[] {
  const beforeSchedById = new Map(before.schedules.map((s) => [s.id, s]));
  const afterSchedById = new Map(after.schedules.map((s) => [s.id, s]));
  const scheduleByDate = new Map<string, ScheduleRow>();
  for (const s of before.schedules) scheduleByDate.set(s.date, s);
  for (const s of after.schedules) scheduleByDate.set(s.date, s);

  const indexAssignments = (
    rows: AssignmentRow[],
    primarySchedMap: Map<string, ScheduleRow>,
    fallbackSchedMap: Map<string, ScheduleRow>,
  ): Map<string, { date: string; groupNumber: number; memberIds: string[] }> => {
    const map = new Map<string, { date: string; groupNumber: number; memberIds: string[] }>();
    for (const row of rows) {
      const sched = primarySchedMap.get(row.schedule_id) ?? fallbackSchedMap.get(row.schedule_id);
      const date = sched?.date ?? row.schedule_id;
      const key = `${date}::${row.group_number}`;
      map.set(key, {
        date,
        groupNumber: row.group_number,
        memberIds: extractMemberIds(row),
      });
    }
    return map;
  };

  const beforeMap = indexAssignments(before.assignments, beforeSchedById, afterSchedById);
  const afterMap = indexAssignments(after.assignments, afterSchedById, beforeSchedById);
  const allKeys = new Set([...beforeMap.keys(), ...afterMap.keys()]);

  const toName = (id: string) => memberNameById.get(id) ?? id;
  const diffs: HistoryAssignmentDiff[] = [];

  for (const key of allKeys) {
    const b = beforeMap.get(key);
    const a = afterMap.get(key);
    const date = a?.date ?? b?.date ?? '';
    const groupNumber = a?.groupNumber ?? b?.groupNumber ?? 1;
    const sched = scheduleByDate.get(date);
    const isSplitClass = Boolean(sched?.is_split_class ?? 0);
    const splitType = isSplitClass ? (sched?.split_type ?? 'standard') : null;

    if (!b && a) {
      const afterMembers = a.memberIds.map(toName);
      diffs.push({
        type: 'added',
        date,
        groupNumber,
        isSplitClass,
        splitType,
        beforeMembers: [],
        afterMembers,
        addedMembers: afterMembers,
        removedMembers: [],
      });
      continue;
    }

    if (b && !a) {
      const beforeMembers = b.memberIds.map(toName);
      diffs.push({
        type: 'removed',
        date,
        groupNumber,
        isSplitClass,
        splitType,
        beforeMembers,
        afterMembers: [],
        addedMembers: [],
        removedMembers: beforeMembers,
      });
      continue;
    }

    if (b && a) {
      const beforeSet = new Set(b.memberIds);
      const afterSet = new Set(a.memberIds);
      const removedIds = b.memberIds.filter((id) => !afterSet.has(id));
      const addedIds = a.memberIds.filter((id) => !beforeSet.has(id));

      if (removedIds.length > 0 || addedIds.length > 0) {
        diffs.push({
          type: 'changed',
          date,
          groupNumber,
          isSplitClass,
          splitType,
          beforeMembers: b.memberIds.map(toName),
          afterMembers: a.memberIds.map(toName),
          addedMembers: addedIds.map(toName),
          removedMembers: removedIds.map(toName),
        });
      }
    }
  }

  diffs.sort((x, y) => x.date.localeCompare(y.date) || x.groupNumber - y.groupNumber);
  return diffs;
}

export function computeSnapshotDiff(before: SnapshotPayload, after: SnapshotPayload): HistoryDiff {
  const memberNameById = new Map<string, string>();
  for (const m of before.members) memberNameById.set(m.id, m.name);
  for (const m of after.members) memberNameById.set(m.id, m.name);

  const assignments = diffAssignments(before, after, memberNameById);
  const schedules = diffSchedules(before.schedules, after.schedules);
  const members = diffMembers(before.members, after.members, memberNameById);
  const unavailabilities = diffUnavailabilities(
    before.member_unavailabilities,
    after.member_unavailabilities,
    memberNameById,
  );

  return {
    assignments,
    schedules,
    members,
    unavailabilities,
    totalChanges: assignments.length + schedules.length + members.length + unavailabilities.length,
  };
}
