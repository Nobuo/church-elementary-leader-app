import { describe, it, expect } from 'vitest';
import { computeSnapshotDiff } from '@infrastructure/persistence/history-diff';
import type { SnapshotPayload } from '@infrastructure/persistence/history-service';

function baseSnapshot(): SnapshotPayload {
  return {
    version: 1,
    members: [
      {
        id: 'm1',
        name: '山田太郎',
        gender: 'MALE',
        language: 'BOTH',
        grade_group: 'UPPER',
        member_type: 'PARENT_SINGLE',
        same_gender_only: 0,
        spouse_id: null,
        available_dates: null,
        is_active: 1,
        notes: '',
        exclude_from_auto_assign: 0,
        unavailable_weeks: '[]',
      },
      {
        id: 'm2',
        name: '佐藤花子',
        gender: 'FEMALE',
        language: 'JAPANESE',
        grade_group: 'UPPER',
        member_type: 'HELPER',
        same_gender_only: 0,
        spouse_id: null,
        available_dates: null,
        is_active: 1,
        notes: '',
        exclude_from_auto_assign: 0,
        unavailable_weeks: '[]',
      },
      {
        id: 'm3',
        name: '鈴木一郎',
        gender: 'MALE',
        language: 'JAPANESE',
        grade_group: 'UPPER',
        member_type: 'PARENT_SINGLE',
        same_gender_only: 0,
        spouse_id: null,
        available_dates: null,
        is_active: 1,
        notes: '',
        exclude_from_auto_assign: 0,
        unavailable_weeks: '[]',
      },
    ],
    member_unavailabilities: [],
    schedules: [
      {
        id: 's1',
        date: '2027-02-07',
        is_excluded: 0,
        year: 2026,
        is_event: 0,
        is_split_class: 1,
        split_type: 'standard',
        is_ebt: 0,
        event_name_ja: null,
        event_name_en: null,
        note_ja: null,
        note_en: null,
        leader_count: 3,
      },
    ],
    assignments: [
      {
        id: 'a1',
        schedule_id: 's1',
        group_number: 1,
        member_id_1: 'm1',
        member_id_2: 'm2',
        member_id_3: null,
        member_id_4: null,
      },
    ],
  };
}

describe('computeSnapshotDiff', () => {
  it('detects member replacement in an assignment group even if assignment UUID changes', () => {
    const before = baseSnapshot();
    const after = baseSnapshot();
    after.assignments = [
      {
        id: 'a1-new-uuid',
        schedule_id: 's1',
        group_number: 1,
        member_id_1: 'm1',
        member_id_2: 'm3',
        member_id_3: null,
        member_id_4: null,
      },
    ];

    const diff = computeSnapshotDiff(before, after);
    expect(diff.totalChanges).toBe(1);
    expect(diff.assignments).toHaveLength(1);
    expect(diff.assignments[0]).toEqual({
      type: 'changed',
      date: '2027-02-07',
      groupNumber: 1,
      isSplitClass: true,
      splitType: 'standard',
      beforeMembers: ['山田太郎', '佐藤花子'],
      afterMembers: ['山田太郎', '鈴木一郎'],
      removedMembers: ['佐藤花子'],
      addedMembers: ['鈴木一郎'],
    });
  });

  it('ignores pure slot reordering when the same members stay in the group', () => {
    const before = baseSnapshot();
    const after = baseSnapshot();
    after.assignments[0].member_id_1 = 'm2';
    after.assignments[0].member_id_2 = 'm1';

    const diff = computeSnapshotDiff(before, after);
    expect(diff.totalChanges).toBe(0);
    expect(diff.assignments).toHaveLength(0);
  });

  it('detects schedule note, event name, and flag changes', () => {
    const before = baseSnapshot();
    const after = baseSnapshot();
    after.schedules[0].note_ja = '献血サンデーでサブホール不可';
    after.schedules[0].note_en = 'Sub-hall unavailable';
    after.schedules[0].is_ebt = 1;

    const diff = computeSnapshotDiff(before, after);
    expect(diff.schedules).toHaveLength(1);
    expect(diff.schedules[0].date).toBe('2027-02-07');
    expect(diff.schedules[0].changes).toEqual([
      { field: 'isEbt', before: false, after: true },
      { field: 'noteJa', before: null, after: '献血サンデーでサブホール不可' },
      { field: 'noteEn', before: null, after: 'Sub-hall unavailable' },
    ]);
  });

  it('detects member attribute changes and resolves spouse name', () => {
    const before = baseSnapshot();
    const after = baseSnapshot();
    after.members[1].language = 'BOTH';
    after.members[1].spouse_id = 'm1';
    after.members[1].unavailable_weeks = '[3,4]';

    const diff = computeSnapshotDiff(before, after);
    expect(diff.members).toHaveLength(1);
    expect(diff.members[0]).toEqual({
      type: 'changed',
      memberId: 'm2',
      memberName: '佐藤花子',
      changes: [
        { field: 'language', before: 'JAPANESE', after: 'BOTH' },
        { field: 'spouse', before: null, after: '山田太郎' },
        { field: 'unavailableWeeks', before: null, after: '3, 4' },
      ],
    });
  });

  it('detects unavailability period additions and ignores legacy undefined arrays', () => {
    const legacyBefore = baseSnapshot();
    delete legacyBefore.member_unavailabilities;
    const afterLegacy = baseSnapshot();
    afterLegacy.member_unavailabilities = [
      {
        id: 'u1',
        member_id: 'm1',
        start_date: '2027-01-01',
        end_date: '2027-01-31',
        reason: '帰省',
      },
    ];
    // migration 016 以前の undefined との比較では誤検出しない
    expect(computeSnapshotDiff(legacyBefore, afterLegacy).unavailabilities).toHaveLength(0);

    const before = baseSnapshot();
    const after = baseSnapshot();
    after.member_unavailabilities = [
      {
        id: 'u1',
        member_id: 'm1',
        start_date: '2027-01-01',
        end_date: '2027-01-31',
        reason: '帰省',
      },
    ];
    const diff = computeSnapshotDiff(before, after);
    expect(diff.unavailabilities).toEqual([
      {
        type: 'added',
        memberId: 'm1',
        memberName: '山田太郎',
        before: null,
        after: { startDate: '2027-01-01', endDate: '2027-01-31', reason: '帰省' },
      },
    ]);
  });
});
