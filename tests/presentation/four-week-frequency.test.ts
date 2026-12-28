import { describe, expect, it } from 'vitest';
import {
  analyzeFourWeekRepeats,
  makeMemberDateKey,
} from '../../frontend/src/features/assignments/four-week-frequency';
import { formatShortDate, getAdjacentMonth } from '../../frontend/src/lib/date';
import type { AssignmentDto } from '../../frontend/src/types/api';

function makeAssignment(
  date: string,
  members: { id: string; name: string }[],
  groupNumber = 1,
): AssignmentDto {
  return {
    id: `a-${date}-${groupNumber}`,
    scheduleId: `s-${date}`,
    date,
    groupNumber,
    gradeGroup: 'MIXED',
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      notes: '',
      gradeGroup: 'LOWER',
    })),
    vacantSlots: 0,
  };
}

describe('analyzeFourWeekRepeats', () => {
  it('flags only the later date when assigned twice within the same month (does not show future date on earlier day)', () => {
    const currentMonth = [
      makeAssignment('2026-04-05', [
        { id: 'm1', name: '田中' },
        { id: 'm2', name: '佐藤' },
      ]),
      makeAssignment('2026-04-26', [
        { id: 'm1', name: '田中' },
        { id: 'm3', name: '鈴木' },
      ]),
    ];

    const result = analyzeFourWeekRepeats(currentMonth);

    // 4/5 時点では未来の 4/26 を含めないためバッジなし
    expect(result.byMemberDate.has(makeMemberDateKey('m1', '2026-04-05'))).toBe(false);
    // 4/26 時点では過去4週間（4/5, 4/26）の2回として過去の 4/5 のみ表示
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-04-26'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-04-05'],
    });
    expect(result.byMemberDate.has(makeMemberDateKey('m2', '2026-04-05'))).toBe(false);
    expect(result.byMemberDate.has(makeMemberDateKey('m3', '2026-04-26'))).toBe(false);
    expect(result.summary).toEqual([
      {
        memberId: 'm1',
        memberName: '田中',
        maxCountIn4Weeks: 2,
        dates: ['2026-04-05', '2026-04-26'],
      },
    ]);
  });

  it('flags cross-month repeats from previous month only, and never includes future next-month dates', () => {
    const currentMonth = [
      makeAssignment('2027-01-10', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2027-01-24', [{ id: 'm2', name: '佐藤' }]),
    ];
    const adjacentMonths = [
      makeAssignment('2026-12-20', [{ id: 'm1', name: '田中' }]), // 21 days before 1/10 (past)
      makeAssignment('2027-02-07', [{ id: 'm2', name: '佐藤' }]), // 14 days after 1/24 (future)
      makeAssignment('2027-02-14', [{ id: 'm2', name: '佐藤' }]), // 21 days after 1/24 (future)
    ];

    const result = analyzeFourWeekRepeats(currentMonth, adjacentMonths);

    // 前月（過去）からの21日以内は検出される
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2027-01-10'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-12-20'],
    });
    // 翌月（未来: 2/7, 2/14）はカウントにも日付表示にも含めない
    expect(result.byMemberDate.has(makeMemberDateKey('m2', '2027-01-24'))).toBe(false);
    expect(result.summary).toEqual([
      {
        memberId: 'm1',
        memberName: '田中',
        maxCountIn4Weeks: 2,
        dates: ['2026-12-20', '2027-01-10'],
      },
    ]);
  });

  it('flags repeats across fiscal-year and calendar-year boundaries (past 4 weeks)', () => {
    const aprilCurrent = [makeAssignment('2026-04-12', [{ id: 'm1', name: '田中' }])];
    const marchPrior = [makeAssignment('2026-03-22', [{ id: 'm1', name: '田中' }])];
    const aprilResult = analyzeFourWeekRepeats(aprilCurrent, marchPrior);
    expect(aprilResult.byMemberDate.get(makeMemberDateKey('m1', '2026-04-12'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-03-22'],
    });

    const janCurrent = [makeAssignment('2027-01-10', [{ id: 'm2', name: '佐藤' }])];
    const decPrior = [makeAssignment('2026-12-20', [{ id: 'm2', name: '佐藤' }])];
    const janResult = analyzeFourWeekRepeats(janCurrent, decPrior);
    expect(janResult.byMemberDate.get(makeMemberDateKey('m2', '2027-01-10'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-12-20'],
    });
  });

  it('does NOT flag assignments 28 days apart (5-week span)', () => {
    const currentMonth = [
      makeAssignment('2026-05-03', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2026-05-31', [{ id: 'm1', name: '田中' }]), // 28 days later
    ];
    const priorMonths = [
      makeAssignment('2026-04-05', [{ id: 'm1', name: '田中' }]), // 28 days before 5/3
    ];

    const result = analyzeFourWeekRepeats(currentMonth, priorMonths);

    expect(result.byMemberDate.size).toBe(0);
    expect(result.summary).toEqual([]);
  });

  it('counts 3 assignments inside a single past 21-day window progressively without future dates', () => {
    const currentMonth = [
      makeAssignment('2026-05-03', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2026-05-10', [{ id: 'm1', name: '田中' }]),
    ];
    const priorMonths = [makeAssignment('2026-04-19', [{ id: 'm1', name: '田中' }])];

    const result = analyzeFourWeekRepeats(currentMonth, priorMonths);

    // 5/3 時点では過去4週間は 4/19, 5/3 の2回（未来の 5/10 は含めない）
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-05-03'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-04-19'],
    });
    // 5/10 時点では過去4週間は 4/19, 5/3, 5/10 の3回
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-05-10'))).toEqual({
      countIn4Weeks: 3,
      nearbyDates: ['2026-04-19', '2026-05-03'],
    });
    expect(result.summary[0].maxCountIn4Weeks).toBe(3);
  });

  it('excludes future May date from April 26 badge even when bridging two 21-day pairs', () => {
    const currentMonth = [
      makeAssignment('2026-04-05', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2026-04-26', [{ id: 'm1', name: '田中' }]),
    ];
    const adjacentMonths = [makeAssignment('2026-05-17', [{ id: 'm1', name: '田中' }])];

    const result = analyzeFourWeekRepeats(currentMonth, adjacentMonths);

    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-04-26'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-04-05'],
    });
    expect(result.summary[0].maxCountIn4Weeks).toBe(2);
    expect(result.summary[0].dates).toEqual(['2026-04-05', '2026-04-26']);
  });

  it('ignores repeats that occur solely in adjacent months without touching the displayed month', () => {
    const currentMonth = [makeAssignment('2026-05-24', [{ id: 'm1', name: '田中' }])];
    const adjacentMonths = [
      makeAssignment('2026-04-05', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2026-04-19', [{ id: 'm1', name: '田中' }]), // 35 days before 5/24
    ];

    const result = analyzeFourWeekRepeats(currentMonth, adjacentMonths);

    expect(result.byMemberDate.size).toBe(0);
    expect(result.summary).toEqual([]);
  });

  it('sorts summary by highest count descending, then earliest date', () => {
    const currentMonth = [
      makeAssignment('2026-05-03', [
        { id: 'm1', name: 'Aさん' },
        { id: 'm2', name: 'Bさん' },
      ]),
      makeAssignment('2026-05-10', [{ id: 'm2', name: 'Bさん' }]),
      makeAssignment('2026-05-17', [
        { id: 'm1', name: 'Aさん' },
        { id: 'm2', name: 'Bさん' },
      ]),
    ];

    const result = analyzeFourWeekRepeats(currentMonth);
    expect(result.summary.map((s) => s.memberId)).toEqual(['m2', 'm1']);
    expect(result.summary[0].maxCountIn4Weeks).toBe(3);
    expect(result.summary[1].maxCountIn4Weeks).toBe(2);
  });
});

describe('date helpers for adjacent months and short date formatting', () => {
  it('computes previous and next months across year boundaries', () => {
    expect(getAdjacentMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(getAdjacentMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(getAdjacentMonth(2026, 4, -1)).toEqual({ year: 2026, month: 3 });
    expect(getAdjacentMonth(2026, 4, 1)).toEqual({ year: 2026, month: 5 });
  });

  it('formats YYYY-MM-DD as M/D without leading zeros', () => {
    expect(formatShortDate('2026-04-05')).toBe('4/5');
    expect(formatShortDate('2026-12-20')).toBe('12/20');
  });
});
