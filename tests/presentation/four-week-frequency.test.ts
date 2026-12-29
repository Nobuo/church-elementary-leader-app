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

describe('analyzeFourWeekRepeats (aligned with 3-week / 21-day minimum interval rule)', () => {
  it('flags only the later date when assigned within 14 days (less than 3 weeks) in the same month', () => {
    const currentMonth = [
      makeAssignment('2026-04-05', [
        { id: 'm1', name: '田中' },
        { id: 'm2', name: '佐藤' },
      ]),
      makeAssignment('2026-04-19', [
        { id: 'm1', name: '田中' },
        { id: 'm3', name: '鈴木' },
      ]),
    ];

    const result = analyzeFourWeekRepeats(currentMonth);

    // 4/5 時点では未来の 4/19 を含めないためバッジなし
    expect(result.byMemberDate.has(makeMemberDateKey('m1', '2026-04-05'))).toBe(false);
    // 4/19 時点では 14日差（3週間未満＝間1週のみ）のため過去の 4/5 を警告表示
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-04-19'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-04-05'],
    });
    expect(result.byMemberDate.has(makeMemberDateKey('m2', '2026-04-05'))).toBe(false);
    expect(result.byMemberDate.has(makeMemberDateKey('m3', '2026-04-19'))).toBe(false);
    expect(result.summary).toEqual([
      {
        memberId: 'm1',
        memberName: '田中',
        maxCountIn4Weeks: 2,
        dates: ['2026-04-05', '2026-04-19'],
      },
    ]);
  });

  it('does NOT flag assignments 21 days (3 weeks / 2 weeks off) apart, e.g. 1/31 -> 2/21', () => {
    const febMonth = [makeAssignment('2027-02-21', [{ id: 'm1', name: '関根 史和' }])];
    const janMonth = [makeAssignment('2027-01-31', [{ id: 'm1', name: '関根 史和' }])]; // 21 days before 2/21

    const result = analyzeFourWeekRepeats(febMonth, janMonth);

    expect(result.byMemberDate.size).toBe(0);
    expect(result.summary).toEqual([]);
  });

  it('flags cross-month repeats under 21 days from previous month only, and never includes future next-month dates', () => {
    const currentMonth = [
      makeAssignment('2027-01-10', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2027-01-24', [{ id: 'm2', name: '佐藤' }]),
    ];
    const adjacentMonths = [
      makeAssignment('2026-12-27', [{ id: 'm1', name: '田中' }]), // 14 days before 1/10 (past, <21 days -> warn)
      makeAssignment('2027-02-07', [{ id: 'm2', name: '佐藤' }]), // 14 days after 1/24 (future -> never shown on 1/24)
    ];

    const result = analyzeFourWeekRepeats(currentMonth, adjacentMonths);

    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2027-01-10'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-12-27'],
    });
    expect(result.byMemberDate.has(makeMemberDateKey('m2', '2027-01-24'))).toBe(false);
    expect(result.summary).toEqual([
      {
        memberId: 'm1',
        memberName: '田中',
        maxCountIn4Weeks: 2,
        dates: ['2026-12-27', '2027-01-10'],
      },
    ]);
  });

  it('flags repeats under 21 days across fiscal-year and calendar-year boundaries', () => {
    const aprilCurrent = [makeAssignment('2026-04-05', [{ id: 'm1', name: '田中' }])];
    const marchPrior = [makeAssignment('2026-03-22', [{ id: 'm1', name: '田中' }])]; // 14 days before
    const aprilResult = analyzeFourWeekRepeats(aprilCurrent, marchPrior);
    expect(aprilResult.byMemberDate.get(makeMemberDateKey('m1', '2026-04-05'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-03-22'],
    });

    const janCurrent = [makeAssignment('2027-01-10', [{ id: 'm2', name: '佐藤' }])];
    const decPrior = [makeAssignment('2026-12-27', [{ id: 'm2', name: '佐藤' }])]; // 14 days before
    const janResult = analyzeFourWeekRepeats(janCurrent, decPrior);
    expect(janResult.byMemberDate.get(makeMemberDateKey('m2', '2027-01-10'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-12-27'],
    });
  });

  it('does NOT flag assignments 21 or 28 days apart', () => {
    const currentMonth = [
      makeAssignment('2026-05-03', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2026-05-24', [{ id: 'm1', name: '田中' }]), // 21 days later (OK)
    ];
    const priorMonths = [
      makeAssignment('2026-04-12', [{ id: 'm1', name: '田中' }]), // 21 days before 5/3 (OK)
    ];

    const result = analyzeFourWeekRepeats(currentMonth, priorMonths);

    expect(result.byMemberDate.size).toBe(0);
    expect(result.summary).toEqual([]);
  });

  it('counts 3 consecutive weekly assignments progressively without future dates', () => {
    const currentMonth = [
      makeAssignment('2026-05-03', [{ id: 'm1', name: '田中' }]),
      makeAssignment('2026-05-10', [{ id: 'm1', name: '田中' }]),
    ];
    const priorMonths = [makeAssignment('2026-04-26', [{ id: 'm1', name: '田中' }])];

    const result = analyzeFourWeekRepeats(currentMonth, priorMonths);

    // 5/3 時点では過去20日以内は 4/26, 5/3 の2回（未来の 5/10 は含めない）
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-05-03'))).toEqual({
      countIn4Weeks: 2,
      nearbyDates: ['2026-04-26'],
    });
    // 5/10 時点では 4/26 (14日前), 5/3 (7日前), 5/10 の3回
    expect(result.byMemberDate.get(makeMemberDateKey('m1', '2026-05-10'))).toEqual({
      countIn4Weeks: 3,
      nearbyDates: ['2026-04-26', '2026-05-03'],
    });
    expect(result.summary[0].maxCountIn4Weeks).toBe(3);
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
