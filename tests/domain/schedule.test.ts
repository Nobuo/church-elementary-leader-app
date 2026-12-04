import { describe, it, expect } from 'vitest';
import { Schedule, getSundaysInMonth } from '@domain/entities/schedule';

describe('Schedule', () => {
  it('creates a valid schedule for a Sunday', () => {
    const result = Schedule.create('2026-04-05'); // 日曜日
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.date).toBe('2026-04-05');
      expect(result.value.isExcluded).toBe(false);
      expect(result.value.year).toBe(2026); // 年度
    }
  });

  it('rejects non-Sunday dates', () => {
    const result = Schedule.create('2026-04-06'); // 月曜日
    expect(result.ok).toBe(false);
  });

  it('toggles exclusion', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const excluded = result.value.toggleExclusion();
    expect(excluded.isExcluded).toBe(true);
    const included = excluded.toggleExclusion();
    expect(included.isExcluded).toBe(false);
  });

  it('assigns January to previous fiscal year', () => {
    const result = Schedule.create('2027-01-03'); // 2027年1月の日曜日
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.year).toBe(2026); // 2026年度に属する
  });

  it('reconstructs with isEvent true', () => {
    const original = Schedule.create('2026-04-05');
    if (!original.ok) throw new Error('should succeed');
    const reconstructed = Schedule.reconstruct({
      id: original.value.id,
      date: original.value.date,
      isExcluded: false,
      isEvent: true,
      isEbt: false,
      isSplitClass: false,
      splitType: null,
      eventNameJa: null,
      eventNameEn: null,
      year: original.value.year,
    });
    expect(reconstructed.isEvent).toBe(true);
    expect(reconstructed.isExcluded).toBe(false);
  });

  it('creates with isEvent defaulting to false', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.isEvent).toBe(false);
  });

  it('toggles event flag', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const withEvent = result.value.toggleEvent();
    expect(withEvent.isEvent).toBe(true);
    expect(withEvent.id).toBe(result.value.id);
    const withoutEvent = withEvent.toggleEvent();
    expect(withoutEvent.isEvent).toBe(false);
  });

  it('toggleEvent returns a new instance', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const toggled = result.value.toggleEvent();
    expect(toggled).not.toBe(result.value);
  });

  it('creates with isEbt defaulting to false', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.isEbt).toBe(false);
  });

  it('toggles EBT flag', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const withEbt = result.value.toggleEbt();
    expect(withEbt.isEbt).toBe(true);
    expect(withEbt.id).toBe(result.value.id);
    const withoutEbt = withEbt.toggleEbt();
    expect(withoutEbt.isEbt).toBe(false);
  });

  it('toggleEbt returns a new instance', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const toggled = result.value.toggleEbt();
    expect(toggled).not.toBe(result.value);
  });

  it('reconstructs with isEbt true', () => {
    const original = Schedule.create('2026-04-05');
    if (!original.ok) throw new Error('should succeed');
    const reconstructed = Schedule.reconstruct({
      id: original.value.id,
      date: original.value.date,
      isExcluded: false,
      isEvent: false,
      isEbt: true,
      isSplitClass: false,
      splitType: null,
      eventNameJa: null,
      eventNameEn: null,
      year: original.value.year,
    });
    expect(reconstructed.isEbt).toBe(true);
  });

  it('creates with eventNameJa and eventNameEn defaulting to null', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.eventNameJa).toBeNull();
    expect(result.value.eventNameEn).toBeNull();
  });

  it('setEventName sets both names', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const updated = result.value.setEventName('クリスマス会', 'Christmas Party');
    expect(updated.eventNameJa).toBe('クリスマス会');
    expect(updated.eventNameEn).toBe('Christmas Party');
    expect(updated).not.toBe(result.value);
  });

  it('setEventName sets only Japanese name', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const updated = result.value.setEventName('クリスマス会', null);
    expect(updated.eventNameJa).toBe('クリスマス会');
    expect(updated.eventNameEn).toBeNull();
  });

  it('setEventName clears both names with null', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const withName = result.value.setEventName('名前', 'Name');
    const cleared = withName.setEventName(null, null);
    expect(cleared.eventNameJa).toBeNull();
    expect(cleared.eventNameEn).toBeNull();
  });

  it('toggleEvent preserves eventName', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    const withName = result.value.toggleEvent().setEventName('テスト', 'Test');
    const toggledOff = withName.toggleEvent();
    expect(toggledOff.isEvent).toBe(false);
    expect(toggledOff.eventNameJa).toBe('テスト');
    expect(toggledOff.eventNameEn).toBe('Test');
  });

  it('reconstructs with eventName', () => {
    const original = Schedule.create('2026-04-05');
    if (!original.ok) throw new Error('should succeed');
    const reconstructed = Schedule.reconstruct({
      id: original.value.id,
      date: original.value.date,
      isExcluded: false,
      isEvent: true,
      isEbt: false,
      isSplitClass: false,
      splitType: null,
      eventNameJa: 'クリスマス会',
      eventNameEn: 'Christmas Party',
      year: original.value.year,
    });
    expect(reconstructed.eventNameJa).toBe('クリスマス会');
    expect(reconstructed.eventNameEn).toBe('Christmas Party');
  });

  it('creates with leaderCount defaulting to 3 and updates via setLeaderCount', () => {
    const result = Schedule.create('2026-04-05');
    if (!result.ok) throw new Error('should succeed');
    expect(result.value.leaderCount).toBe(3);

    const four = result.value.setLeaderCount(4);
    expect(four.leaderCount).toBe(4);
    expect(four).not.toBe(result.value);

    const three = four.setLeaderCount(3);
    expect(three.leaderCount).toBe(3);
  });
});

describe('getSundaysInMonth', () => {
  it('returns all Sundays in April 2026', () => {
    const sundays = getSundaysInMonth(2026, 4);
    expect(sundays.length).toBeGreaterThan(0);
    for (const s of sundays) {
      const d = new Date(s);
      expect(d.getDay()).toBe(0);
      expect(d.getMonth()).toBe(3); // 4月 = 3
    }
  });

  it('returns correct number of Sundays', () => {
    // 2026年4月の日曜日は 5日、12日、19日、26日
    const sundays = getSundaysInMonth(2026, 4);
    expect(sundays).toEqual(['2026-04-05', '2026-04-12', '2026-04-19', '2026-04-26']);
  });
});
